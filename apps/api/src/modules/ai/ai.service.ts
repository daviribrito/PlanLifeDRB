import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { AppContext } from '../../context.js';
import { nowIso } from '../../context.js';
import { parseJson } from '../../db/database.js';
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
    defaultModel: 'gemini-flash-latest',
    suggestedModels: ['gemini-flash-latest', 'gemini-pro-latest', 'gemini-2.5-flash', 'gemini-2.5-pro'],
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

  getSettings(userId: string) {
    const r = this.row(userId);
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

  saveSettings(userId: string, input: unknown) {
    const d = parse(settingsSchema, input);
    const cur = this.row(userId);
    const providerChanged = cur && cur.provider !== d.provider;
    const meta = AI_PROVIDERS.find((p) => p.id === d.provider)!;
    const apiKeyEnc =
      d.apiKey === undefined ? (providerChanged ? null : (cur?.api_key_enc ?? null)) : d.apiKey === null ? null : encrypt(d.apiKey, this.keyKey, `ai:${userId}`);
    this.ctx.db.run(
      `INSERT INTO ai_settings (user_id, provider, model, api_key_enc, base_url, temperature, updated_at)
       VALUES (@userId, @provider, @model, @key, @baseUrl, @temperature, @now)
       ON CONFLICT (user_id) DO UPDATE SET provider=excluded.provider, model=excluded.model, api_key_enc=excluded.api_key_enc,
         base_url=excluded.base_url, temperature=excluded.temperature, updated_at=excluded.updated_at`,
      {
        userId,
        provider: d.provider,
        model: d.model ?? (providerChanged || !cur ? meta.defaultModel : cur.model),
        key: apiKeyEnc,
        baseUrl: d.baseUrl !== undefined ? d.baseUrl : providerChanged ? null : (cur?.base_url ?? null),
        temperature: d.temperature ?? cur?.temperature ?? 0.4,
        now: nowIso(this.ctx),
      },
    );
    return this.getSettings(userId);
  }

  async testConnection(userId: string) {
    const provider = this.provider(userId);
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
    const provider = this.provider(userId);
    const settings = this.row(userId)!;
    const convId = conversationId ?? this.createConversation(userId, message);
    if (conversationId) this.conversationRow(userId, conversationId);

    const services = this.services();
    const result = await runAgent({
      provider,
      system: buildSystemPrompt(services, userId),
      history: this.history(convId),
      userMessage: message,
      tools: buildTools(services),
      userId,
      temperature: settings.temperature,
    });

    const now = nowIso(this.ctx);
    this.ctx.db.transaction(() => {
      this.ctx.db.run('INSERT INTO ai_messages (id, conversation_id, role, content, actions, created_at) VALUES (?, ?, ?, ?, NULL, ?)', [randomUUID(), convId, 'user', message, now]);
      this.ctx.db.run('INSERT INTO ai_messages (id, conversation_id, role, content, actions, created_at) VALUES (?, ?, ?, ?, ?, ?)', [
        randomUUID(),
        convId,
        'assistant',
        result.reply,
        JSON.stringify(result.actions),
        now,
      ]);
      this.ctx.db.run('UPDATE ai_conversations SET updated_at = ? WHERE id = ?', [now, convId]);
    });

    return {
      conversationId: convId,
      reply: result.reply,
      actions: result.actions,
      changedData: result.actions.some((a) => a.ok && a.mutates),
      truncated: result.truncated,
    };
  }

  listConversations(userId: string) {
    return this.ctx.db
      .all<{ id: string; title: string; created_at: string; updated_at: string; messages: number }>(
        `SELECT c.*, (SELECT COUNT(*) FROM ai_messages m WHERE m.conversation_id = c.id) AS messages
         FROM ai_conversations c WHERE c.user_id = ? ORDER BY c.updated_at DESC`,
        [userId],
      )
      .map((c) => ({ id: c.id, title: c.title, createdAt: c.created_at, updatedAt: c.updated_at, messages: c.messages }));
  }

  getConversation(userId: string, id: string) {
    const c = this.conversationRow(userId, id);
    const messages = this.ctx.db
      .all<{ id: string; role: 'user' | 'assistant'; content: string; actions: string | null; created_at: string }>(
        'SELECT * FROM ai_messages WHERE conversation_id = ? ORDER BY created_at, rowid',
        [id],
      )
      .map((m) => ({ id: m.id, role: m.role, content: m.content, actions: parseJson<AgentAction[]>(m.actions, []), createdAt: m.created_at }));
    return { id: c.id, title: c.title, createdAt: c.created_at, updatedAt: c.updated_at, messages };
  }

  deleteConversation(userId: string, id: string) {
    this.conversationRow(userId, id);
    this.ctx.db.run('DELETE FROM ai_conversations WHERE id = ?', [id]);
  }

  // ------------------------------------------------------------ internos

  private provider(userId: string): LLMProvider {
    const r = this.row(userId);
    if (!r) throw new AppError(412, 'AI_NOT_CONFIGURED', 'Configure a IA em Configurações → IA (provedor e chave de API).');
    const apiKey = r.api_key_enc ? this.decryptKey(userId, r.api_key_enc) : null;
    if (AI_PROVIDERS.find((p) => p.id === r.provider)!.requiresApiKey && !apiKey) {
      throw new AppError(412, 'AI_NOT_CONFIGURED', 'Informe a chave de API do provedor nas configurações de IA.');
    }
    return this.providerFactory({ provider: r.provider, model: r.model, apiKey, baseUrl: r.base_url });
  }

  /** Histórico em texto (ações viram um resumo curto para o modelo lembrar o que já fez). */
  private history(convId: string): ChatMessage[] {
    const rows = this.ctx.db.all<{ role: 'user' | 'assistant'; content: string; actions: string | null }>(
      `SELECT role, content, actions FROM (
         SELECT role, content, actions, created_at, rowid AS rid FROM ai_messages WHERE conversation_id = ?
         ORDER BY created_at DESC, rowid DESC LIMIT ?) ORDER BY created_at, rid`,
      [convId, HISTORY_LIMIT],
    );
    return rows.map((r) => {
      if (r.role === 'user') return { role: 'user', content: r.content };
      const actions = parseJson<AgentAction[]>(r.actions, []).filter((a) => a.ok && a.mutates);
      const summary = actions.length ? `\n\n[Ações executadas: ${actions.map((a) => `${a.tool} → ${JSON.stringify(a.result).slice(0, 300)}`).join('; ')}]` : '';
      return { role: 'assistant', content: r.content + summary };
    });
  }

  private createConversation(userId: string, firstMessage: string): string {
    const id = randomUUID();
    const now = nowIso(this.ctx);
    const title = firstMessage.replace(/\s+/g, ' ').slice(0, 60) + (firstMessage.length > 60 ? '…' : '');
    this.ctx.db.run('INSERT INTO ai_conversations (id, user_id, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', [id, userId, title, now, now]);
    return id;
  }

  private conversationRow(userId: string, id: string) {
    const c = this.ctx.db.get<{ id: string; title: string; created_at: string; updated_at: string }>(
      'SELECT * FROM ai_conversations WHERE id = ? AND user_id = ?',
      [id, userId],
    );
    if (!c) throw notFound('Conversa');
    return c;
  }

  private row(userId: string): SettingsRow | undefined {
    return this.ctx.db.get<SettingsRow>('SELECT * FROM ai_settings WHERE user_id = ?', [userId]);
  }

  private decryptKey(userId: string, enc: string): string {
    try {
      return decrypt(enc, this.keyKey, `ai:${userId}`);
    } catch {
      throw badRequest('Não foi possível ler a chave de API salva (APP_SECRET mudou?). Cadastre a chave novamente.');
    }
  }
}
