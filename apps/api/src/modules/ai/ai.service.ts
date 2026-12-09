import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { AppContext } from '../../context.js';
import { nowIso } from '../../context.js';
import { decrypt, encrypt, subKey } from '../../lib/crypto.js';
import { AppError, badRequest, notFound, parse } from '../../lib/errors.js';
import type { Services } from '../../services.js';
import { type AgentAction, runAgent } from './agent.js';
import { GeminiProvider } from './providers/gemini.js';
import { OpenAICompatibleProvider } from './providers/openai.js';
import type { ChatMessage, LLMProvider } from './providers/types.js';
import { buildSystemPrompt, buildTools } from './tools.js';

export const AI_PROVIDERS = [
  {
    id: 'gemini',
    name: 'Google Gemini',
    // gemini-flash-latest passou a travar (>25 s) e a família 2.5 não aceita contas novas; 3.5-flash-lite verificado em 2026-12-09.
    defaultModel: 'gemini-3.5-flash-lite',
    suggestedModels: ['gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-flash-latest'],
    requiresApiKey: true,
    keyUrl: 'https://aistudio.google.com/apikey',
  },
  {
    id: 'openai',
    name: 'OpenAI ou compatível (OpenRouter, Groq, Ollama…)',
    defaultModel: 'gpt-4.1-mini',
    suggestedModels: ['gpt-4.1-mini', 'gpt-4.1'],
    requiresApiKey: false,
    keyUrl: 'https://platform.openai.com/api-keys',
  },
] as const;

type ProviderId = (typeof AI_PROVIDERS)[number]['id'];

export const settingsSchema = z.object({
  provider: z.enum(['gemini', 'openai']),
  model: z.string().trim().min(1).max(100).optional(),
  /** string = define, null = remove, ausente = mantém */
  apiKey: z.string().trim().min(8).max(500).nullable().optional(),
  baseUrl: z.string().url().max(300).nullable().optional(),
  temperature: z.number().min(0).max(2).optional(),
});

export const chatSchema = z.object({
  message: z.string().trim().min(1).max(60_000),
  conversationId: z.string().uuid().optional(),
});

interface SettingsRow {
  provider: ProviderId;
  model: string;
  api_key_enc: string | null;
  base_url: string | null;
  temperature: number;
  updated_at: string;
}

/** Quantas mensagens anteriores entram como contexto. */
const HISTORY_LIMIT = 20;

export type ProviderFactory = (s: { provider: ProviderId; model: string; apiKey: string | null; baseUrl: string | null }) => LLMProvider;

export class AiService {
  private readonly keyKey: Buffer;
  private providerFactory: ProviderFactory;

  constructor(
    private readonly ctx: AppContext,
    private readonly services: () => Services,
  ) {
    this.keyKey = subKey(ctx.config.appSecret, 'ai-api-keys');
    this.providerFactory = (s) =>
      s.provider === 'gemini'
        ? new GeminiProvider({ apiKey: s.apiKey ?? '', model: s.model, baseUrl: s.baseUrl }, ctx.fetch)
        : new OpenAICompatibleProvider({ apiKey: s.apiKey, model: s.model, baseUrl: s.baseUrl }, ctx.fetch);
  }

  /** Permite injetar um provedor falso em testes. */
  setProviderFactory(f: ProviderFactory) {
    this.providerFactory = f;
  }

  providers() {
    return AI_PROVIDERS;
  }

  // ------------------------------------------------------------ configurações

  async getSettings(userId: string) {
    const r = await this.row(userId);
    if (!r) return { configured: false, provider: null, model: null, baseUrl: null, temperature: 0.4, hasApiKey: false, apiKeyPreview: null, updatedAt: null };
    const key = r.api_key_enc ? this.decryptKey(userId, r.api_key_enc) : null;
    const needsKey = AI_PROVIDERS.find((p) => p.id === r.provider)!.requiresApiKey;
    return {
      configured: !needsKey || !!key,
      provider: r.provider,
      model: r.model,
      baseUrl: r.base_url,
      temperature: r.temperature,
      hasApiKey: !!key,
      apiKeyPreview: key ? `••••${key.slice(-4)}` : null, // a chave nunca volta inteira
      updatedAt: r.updated_at,
    };
  }

  async saveSettings(userId: string, input: unknown) {
    const d = parse(settingsSchema, input);
    const cur = await this.row(userId);
    const providerChanged = cur && cur.provider !== d.provider;
    const meta = AI_PROVIDERS.find((p) => p.id === d.provider)!;
    const apiKeyEnc =
      d.apiKey === undefined ? (providerChanged ? null : (cur?.api_key_enc ?? null)) : d.apiKey === null ? null : encrypt(d.apiKey, this.keyKey, `ai:${userId}`);
    await this.ctx.adb.asService((db) =>
      db.run(
        `INSERT INTO planlifedrb.ai_settings (user_id, provider, model, api_key_enc, base_url, temperature, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (user_id) DO UPDATE SET provider=excluded.provider, model=excluded.model, api_key_enc=excluded.api_key_enc,
           base_url=excluded.base_url, temperature=excluded.temperature, updated_at=excluded.updated_at`,
        [
          userId,
          d.provider,
          d.model ?? (providerChanged || !cur ? meta.defaultModel : cur.model),
          apiKeyEnc,
          d.baseUrl !== undefined ? d.baseUrl : providerChanged ? null : (cur?.base_url ?? null),
          d.temperature ?? cur?.temperature ?? 0.4,
          nowIso(this.ctx),
        ],
      ),
    );
    return this.getSettings(userId);
  }

  async testConnection(userId: string) {
    const provider = await this.provider(userId);
    const started = Date.now();
    const res = await provider.chat({
      system: 'Você é um teste de conexão.',
      messages: [{ role: 'user', content: 'Responda apenas: OK' }],
      tools: [],
      temperature: 0,
    });
    return { ok: true, reply: res.text.slice(0, 200), latencyMs: Date.now() - started };
  }

  // ------------------------------------------------------------ chat

  async chat(userId: string, input: unknown) {
    const { message, conversationId } = parse(chatSchema, input);
    const provider = await this.provider(userId);
    const settings = (await this.row(userId))!;
    const convId = conversationId ?? await this.createConversation(userId, message);
    if (conversationId) await this.conversationRow(userId, conversationId);

    const services = this.services();
    const result = await runAgent({
      provider,
      system: await buildSystemPrompt(services, userId),
      history: await this.history(convId),
      userMessage: message,
      tools: buildTools(services),
      userId,
      temperature: settings.temperature,
    });

    const now = nowIso(this.ctx);
    await this.ctx.adb.asService((db) =>
      db.run('INSERT INTO planlifedrb.ai_messages (id, conversation_id, user_id, role, content, actions) VALUES ($1, $2, $3, $4, $5, NULL)', [randomUUID(), convId, userId, 'user', message]),
    );
    await this.ctx.adb.asService((db) =>
      db.run('INSERT INTO planlifedrb.ai_messages (id, conversation_id, user_id, role, content, actions) VALUES ($1, $2, $3, $4, $5, $6)', [
        randomUUID(),
        convId,
        userId,
        'assistant',
        result.reply,
        JSON.stringify(result.actions),
      ]),
    );
    await this.ctx.adb.asService((db) =>
      db.run('UPDATE planlifedrb.ai_conversations SET updated_at = $1 WHERE id = $2', [now, convId]),
    );

    return {
      conversationId: convId,
      reply: result.reply,
      actions: result.actions,
      changedData: result.actions.some((a) => a.ok && a.mutates),
      truncated: result.truncated,
    };
  }

  async listConversations(userId: string) {
    const rows = await this.ctx.adb.asService((db) =>
      db.all<{ id: string; title: string; created_at: string; updated_at: string; messages: number }>(
        `SELECT c.*, (SELECT COUNT(*)::int FROM planlifedrb.ai_messages m WHERE m.conversation_id = c.id) AS messages
         FROM planlifedrb.ai_conversations c WHERE c.user_id = $1 ORDER BY c.updated_at DESC`,
        [userId],
      ),
    );
    return rows.map((c) => ({ id: c.id, title: c.title, createdAt: c.created_at, updatedAt: c.updated_at, messages: c.messages }));
  }

  async getConversation(userId: string, id: string) {
    const c = await this.conversationRow(userId, id);
    const messages = await this.ctx.adb.asService((db) =>
      db.all<{ id: string; role: 'user' | 'assistant'; content: string; actions: AgentAction[] | null; created_at: string }>(
        'SELECT * FROM planlifedrb.ai_messages WHERE conversation_id = $1 ORDER BY created_at, id',
        [id],
      ),
    );
    return {
      id: c.id,
      title: c.title,
      createdAt: c.created_at,
      updatedAt: c.updated_at,
      messages: messages.map((m) => ({ id: m.id, role: m.role, content: m.content, actions: (m.actions ?? []) as AgentAction[], createdAt: m.created_at })),
    };
  }

  async deleteConversation(userId: string, id: string) {
    await this.conversationRow(userId, id);
    await this.ctx.adb.asService((db) => db.run('DELETE FROM planlifedrb.ai_conversations WHERE id = $1', [id]));
  }

  // ------------------------------------------------------------ internos

  private async provider(userId: string): Promise<LLMProvider> {
    const r = await this.row(userId);
    if (!r) throw new AppError(412, 'AI_NOT_CONFIGURED', 'Configure a IA em Configurações → IA (provedor e chave de API).');
    const apiKey = r.api_key_enc ? this.decryptKey(userId, r.api_key_enc) : null;
    if (AI_PROVIDERS.find((p) => p.id === r.provider)!.requiresApiKey && !apiKey) {
      throw new AppError(412, 'AI_NOT_CONFIGURED', 'Informe a chave de API do provedor nas configurações de IA.');
    }
    return this.providerFactory({ provider: r.provider, model: r.model, apiKey, baseUrl: r.base_url });
  }

  /** Histórico em texto (ações viram um resumo curto para o modelo lembrar o que já fez). */
  private async history(convId: string): Promise<ChatMessage[]> {
    const rows = await this.ctx.adb.asService((db) =>
      db.all<{ role: 'user' | 'assistant'; content: string; actions: AgentAction[] | null }>(
        `SELECT role, content, actions FROM (
           SELECT role, content, actions, created_at, id AS rid FROM planlifedrb.ai_messages WHERE conversation_id = $1
           ORDER BY created_at DESC, id DESC LIMIT $2) sub ORDER BY created_at, rid`,
        [convId, HISTORY_LIMIT],
      ),
    );
    return rows.map((r) => {
      if (r.role === 'user') return { role: 'user', content: r.content };
      const actions = ((r.actions ?? []) as AgentAction[]).filter((a) => a.ok && a.mutates);
      const summary = actions.length ? `\n\n[Ações executadas: ${actions.map((a) => `${a.tool} → ${JSON.stringify(a.result).slice(0, 300)}`).join('; ')}]` : '';
      return { role: 'assistant', content: r.content + summary };
    });
  }

  private async createConversation(userId: string, firstMessage: string): Promise<string> {
    const id = randomUUID();
    const now = nowIso(this.ctx);
    const title = firstMessage.replace(/\s+/g, ' ').slice(0, 60) + (firstMessage.length > 60 ? '…' : '');
    await this.ctx.adb.asService((db) =>
      db.run('INSERT INTO planlifedrb.ai_conversations (id, user_id, title, created_at, updated_at) VALUES ($1, $2, $3, $4, $4)', [id, userId, title, now]),
    );
    return id;
  }

  private async conversationRow(userId: string, id: string) {
    const c = await this.ctx.adb.asService((db) =>
      db.get<{ id: string; title: string; created_at: string; updated_at: string }>(
        'SELECT * FROM planlifedrb.ai_conversations WHERE id = $1 AND user_id = $2',
        [id, userId],
      ),
    );
    if (!c) throw notFound('Conversa');
    return c;
  }

  private async row(userId: string): Promise<SettingsRow | undefined> {
    return this.ctx.adb.asService((db) =>
      db.get<SettingsRow>('SELECT * FROM planlifedrb.ai_settings WHERE user_id = $1', [userId]),
    );
  }

  private decryptKey(userId: string, enc: string): string {
    try {
      return decrypt(enc, this.keyKey, `ai:${userId}`);
    } catch {
      throw badRequest('Não foi possível ler a chave de API salva (APP_SECRET mudou?). Cadastre a chave novamente.');
    }
  }
}
