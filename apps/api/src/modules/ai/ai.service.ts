import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { AppContext } from '../../context.js';
import { nowIso } from '../../context.js';
import { decrypt, encrypt, subKey } from '../../lib/crypto.js';
import { AppError, badRequest, notFound, parse } from '../../lib/errors.js';
import type { Services } from '../../services.js';
import { type AgentAction, runAgent } from './agent.js';
import { AnthropicProvider } from './providers/anthropic.js';
import { GeminiProvider } from './providers/gemini.js';
import { OpenAICompatibleProvider } from './providers/openai.js';
import type { ChatMessage, LLMProvider } from './providers/types.js';
import { buildSystemPrompt, buildTools } from './tools.js';
import { aiMention, type AiMention, choiceOnly, classify, type NamedChoice, type ProviderId, type Tier } from './router.js';
import {
  GRADE_SYSTEM,
  QUIZ_SYSTEM,
  type QuizResultItem,
  gradePrompt,
  gradeRequestSchema,
  parseGrading,
  parseQuiz,
  quizPrompt,
  quizRequestSchema,
  scoreQuiz,
  sessionTopic,
} from './study-quiz.js';

export const AI_PROVIDERS = [
  {
    id: 'gemini',
    name: 'Google Gemini',
    // gemini-flash-latest passou a travar (>25 s) e a família 2.5 não aceita contas novas; 3.5-flash-lite verificado em 2026-12-09.
    defaultModel: 'gemini-3.5-flash-lite',
    suggestedModels: ['gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-flash-latest'],
    requiresApiKey: true,
    keyUrl: 'https://aistudio.google.com/apikey',
    label: 'Gemini',
    free: true,
  },
  {
    id: 'openai',
    name: 'OpenAI ou compatível (OpenRouter, Groq, Ollama…)',
    defaultModel: 'gpt-4.1-mini',
    suggestedModels: ['gpt-4.1-mini', 'gpt-4.1'],
    requiresApiKey: false,
    keyUrl: 'https://platform.openai.com/api-keys',
    label: 'OpenAI',
    free: false,
  },
  {
    id: 'anthropic',
    name: 'Anthropic Claude',
    defaultModel: 'claude-opus-5-5',
    suggestedModels: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'],
    requiresApiKey: true,
    keyUrl: 'https://console.anthropic.com/settings/keys',
    label: 'Claude',
    free: false,
  },
] as const;

const PROVIDER_IDS = ['gemini', 'openai', 'anthropic'] as const;
const meta = (id: ProviderId) => AI_PROVIDERS.find((p) => p.id === id)!;

export const settingsSchema = z.object({
  /** Conexão a criar/alterar (a chave e o modelo são por provedor). Ausente = só preferências. */
  provider: z.enum(PROVIDER_IDS).optional(),
  model: z.string().trim().min(1).max(100).optional(),
  /** string = define, null = remove, ausente = mantém */
  apiKey: z.string().trim().min(8).max(500).nullable().optional(),
  baseUrl: z.string().url().max(300).nullable().optional(),
  temperature: z.number().min(0).max(2).optional(),
  /** 'auto' = escolhe a IA pelo tipo de pedido; um provedor = usa sempre esse. */
  routing: z.enum(['auto', ...PROVIDER_IDS]).optional(),
  simpleProvider: z.enum(PROVIDER_IDS).optional(),
  complexProvider: z.enum(PROVIDER_IDS).optional(),
});

export const chatSchema = z.object({
  message: z.string().trim().min(1).max(60_000),
  conversationId: z.string().uuid().optional(),
  /** IA escolhida na conversa (seletor do painel ou "usa o Claude"); ausente/'auto' = automático. */
  provider: z.enum(['auto', ...PROVIDER_IDS]).optional(),
  model: z.string().trim().min(1).max(100).optional(),
  /** A mensagem veio de voz (só registro; a resposta é a mesma). */
  voice: z.boolean().optional(),
});

export const testSchema = z.object({ provider: z.enum(PROVIDER_IDS).optional() }).optional();

interface SettingsRow {
  provider: ProviderId;
  model: string;
  api_key_enc: string | null;
  base_url: string | null;
  temperature: number;
  routing: 'auto' | ProviderId;
  simple_provider: ProviderId;
  complex_provider: ProviderId;
  updated_at: string;
}

interface ConnectionRow {
  provider: ProviderId;
  model: string;
  api_key_enc: string | null;
  base_url: string | null;
  updated_at: string;
}

/** Qual IA respondeu e por quê (mostrado na conversa). */
export interface ModelInfo {
  provider: ProviderId;
  providerName: string;
  model: string;
  /** true = escolhida automaticamente pelo tipo de pedido */
  auto: boolean;
  tier: Tier | null;
  reason: string;
  /** Frase pronta para a conversa (e para a voz). */
  note: string;
}

interface Choice {
  provider: ProviderId;
  model?: string;
  auto: boolean;
  tier: Tier | null;
  reason: string;
}

/** Quantas mensagens anteriores entram como contexto. */
const HISTORY_LIMIT = 20;

/**
 * Prazo do pedido inteiro (todas as IAs juntas): depois dele não começa outra chamada a modelo nenhum.
 * Com o limite de 25 s por chamada (providers/http.ts), a resposta sai antes dos 60 s da função na Vercel,
 * mesmo quando a primeira IA demora e falha e a reserva entra.
 */
export const REQUEST_BUDGET_MS = 30_000;

/**
 * Todas as IAs falharam: mostra o erro da primeira (a que o pedido escolheu), que é o que a pessoa precisa
 * resolver, e cita o da reserva. Antes aparecia só o da última, por exemplo "Claude sem crédito" quando quem
 * tinha falhado era o Gemini.
 */
export function allFailed(first: AppError | undefined, last: unknown): unknown {
  if (!first || first === last) return last;
  const reserve = last instanceof Error ? last.message.slice(0, 160) : String(last);
  return new AppError(first.statusCode, first.code, `${first.message} A reserva também falhou: ${reserve}`);
}

/** Marca (em route_reason) da resposta que perguntou por qual IA fazer o pedido; a próxima escolha o executa. */
export const AI_CHOICE_PENDING = 'ai_choice_pending';

/** Respostas prontas para a pergunta "por qual IA?" (botões do painel; também valem digitadas ou faladas). */
const CHOICE_ANSWER: Record<ProviderId, string> = { gemini: 'pelo Gemini', anthropic: 'pelo Claude', openai: 'pela OpenAI' };

export type ProviderFactory = (s: { provider: ProviderId; model: string; apiKey: string | null; baseUrl: string | null; timeoutMs?: number }) => LLMProvider;

/**
 * Perguntas de estudo: uma chamada só, sem ferramentas, mas com texto longo (15 perguntas com gabarito).
 * Ganha mais tempo que o chat por chamada e fica dentro do maxDuration de 60 s da função na Vercel.
 */
const QUIZ_BUDGET_MS = 55_000;
const QUIZ_CALL_MAX_MS = 50_000;
/** Só tenta a IA reserva se ainda sobrar este tempo. */
const QUIZ_MIN_RETRY_MS = 15_000;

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
        ? new GeminiProvider({ apiKey: s.apiKey ?? '', model: s.model, baseUrl: s.baseUrl, timeoutMs: s.timeoutMs }, ctx.fetch)
        : s.provider === 'anthropic'
          ? new AnthropicProvider({ apiKey: s.apiKey ?? '', model: s.model, baseUrl: s.baseUrl, timeoutMs: s.timeoutMs }, ctx.fetch)
          : new OpenAICompatibleProvider({ apiKey: s.apiKey, model: s.model, baseUrl: s.baseUrl, timeoutMs: s.timeoutMs }, ctx.fetch);
  }

  /** Permite injetar um provedor falso em testes. */
  setProviderFactory(f: ProviderFactory) {
    this.providerFactory = f;
  }

  providers() {
    return AI_PROVIDERS;
  }

  // ------------------------------------------------------------ configurações

  /**
   * Preferências + IAs conectadas. Os campos provider/model/baseUrl/hasApiKey/apiKeyPreview descrevem
   * a conexão principal (a última salva), como antes do ADR 0011.
   */
  async getSettings(userId: string) {
    const r = await this.row(userId);
    const conns = await this.connectionRows(userId);
    const connections = conns.map((c) => this.connectionView(userId, c));
    const primary = connections.find((c) => c.provider === r?.provider) ?? null;
    return {
      configured: connections.some((c) => c.configured),
      provider: primary?.provider ?? null,
      model: primary?.model ?? null,
      baseUrl: primary?.baseUrl ?? null,
      temperature: r ? Number(r.temperature) : 0.4,
      hasApiKey: primary?.hasApiKey ?? false,
      apiKeyPreview: primary?.apiKeyPreview ?? null, // a chave nunca volta inteira
      routing: r?.routing ?? 'auto',
      simpleProvider: r?.simple_provider ?? 'gemini',
      complexProvider: r?.complex_provider ?? 'anthropic',
      connections,
      updatedAt: r?.updated_at ?? null,
    };
  }

  async saveSettings(userId: string, input: unknown) {
    const d = parse(settingsSchema, input);
    const cur = await this.row(userId);
    const now = nowIso(this.ctx);

    if (d.provider) {
      const c = await this.connectionRow(userId, d.provider);
      const m = meta(d.provider);
      const apiKeyEnc = d.apiKey === undefined ? (c?.api_key_enc ?? null) : d.apiKey === null ? null : encrypt(d.apiKey, this.keyKey, `ai:${userId}`);
      await this.ctx.adb.asService((db) =>
        db.run(
          `INSERT INTO planlifedrb.ai_connections (user_id, provider, model, api_key_enc, base_url, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (user_id, provider) DO UPDATE SET model=excluded.model, api_key_enc=excluded.api_key_enc,
             base_url=excluded.base_url, updated_at=excluded.updated_at`,
          [userId, d.provider, d.model ?? c?.model ?? m.defaultModel, apiKeyEnc, d.baseUrl !== undefined ? d.baseUrl : (c?.base_url ?? null), now],
        ),
      );
    }

    const provider = d.provider ?? cur?.provider ?? d.simpleProvider ?? 'gemini';
    // Padrão: Gemini (gratuito) nos pedidos simples e Claude nos complexos. Se a IA do tipo não estiver
    // conectada, o chat usa outra e avisa (attempts).
    const simple = d.simpleProvider ?? cur?.simple_provider ?? 'gemini';
    const complex = d.complexProvider ?? cur?.complex_provider ?? 'anthropic';
    const primaryModel = (await this.connectionRow(userId, provider))?.model ?? meta(provider).defaultModel;
    await this.ctx.adb.asService((db) =>
      db.run(
        `INSERT INTO planlifedrb.ai_settings (user_id, provider, model, api_key_enc, base_url, temperature, routing, simple_provider, complex_provider, updated_at)
         VALUES ($1, $2, $3, NULL, NULL, $4, $5, $6, $7, $8)
         ON CONFLICT (user_id) DO UPDATE SET provider=excluded.provider, model=excluded.model, api_key_enc=NULL, base_url=NULL, temperature=excluded.temperature,
           routing=excluded.routing, simple_provider=excluded.simple_provider, complex_provider=excluded.complex_provider, updated_at=excluded.updated_at`,
        [
          userId,
          provider,
          primaryModel,
          d.temperature ?? (cur ? Number(cur.temperature) : 0.4),
          d.routing ?? cur?.routing ?? 'auto',
          simple,
          complex,
          now,
        ],
      ),
    );
    return this.getSettings(userId);
  }

  /** Desconecta uma IA (apaga modelo e chave dela). */
  async deleteConnection(userId: string, provider: string) {
    const id = parse(z.enum(PROVIDER_IDS), provider);
    await this.ctx.adb.asService((db) => db.run('DELETE FROM planlifedrb.ai_connections WHERE user_id = $1 AND provider = $2', [userId, id]));
    return this.getSettings(userId);
  }

  async testConnection(userId: string, input?: unknown) {
    const which = parse(testSchema, input ?? undefined)?.provider ?? (await this.row(userId))?.provider;
    if (!which) throw new AppError(412, 'AI_NOT_CONFIGURED', 'Configure a IA em Ajustes → Assistente de IA (provedor e chave de API).');
    const provider = await this.provider(userId, which);
    const started = Date.now();
    const res = await provider.chat({
      system: 'Você é um teste de conexão.',
      messages: [{ role: 'user', content: 'Responda apenas: OK' }],
      tools: [],
      temperature: 0,
    });
    return { ok: true, provider: which, reply: res.text.slice(0, 200), latencyMs: Date.now() - started };
  }

  // ------------------------------------------------------------ chat

  async chat(userId: string, input: unknown) {
    const { message, conversationId, provider: picked, model: pickedModel } = parse(chatSchema, input);
    const settings = await this.row(userId);
    const conns = new Map((await this.connectionRows(userId)).filter((c) => this.isConfigured(userId, c)).map((c) => [c.provider, c]));
    if (conns.size === 0) throw new AppError(412, 'AI_NOT_CONFIGURED', 'Configure a IA em Ajustes → Assistente de IA (provedor e chave de API).');
    const convId = conversationId ?? (await this.createConversation(userId, message));
    if (conversationId) await this.conversationRow(userId, conversationId);

    // Só a escolha ("usa o Claude", "pelo Gemini", "no automático"), sem pedido junto.
    const named = choiceOnly(message);
    if (named) {
      // Resposta à pergunta "por qual IA?": executa o pedido que ficou esperando, com a IA escolhida.
      const pending = conversationId ? await this.pendingAiQuestion(convId) : null;
      if (pending) {
        const choice: Choice =
          named.provider === 'auto'
            ? this.choose(pending, settings, undefined, undefined)
            : { provider: named.provider, model: named.model, auto: false, tier: null, reason: 'você escolheu esta IA para este pedido' };
        return this.run(userId, convId, { agentMessage: pending, savedMessage: message, choice, conns, settings, dropFromHistory: 2, picked: undefined });
      }
      const reply = this.switchReply(named, conns);
      const pin = named.provider !== 'auto' && conns.has(named.provider) ? { provider: named.provider, model: named.model ?? conns.get(named.provider)!.model } : null;
      await this.saveMessages(userId, convId, message, reply, [], null);
      return { conversationId: convId, reply, actions: [], changedData: false, truncated: false, model: null, pin, pinChanged: true, aiChoice: null };
    }

    // A frase cita uma IA no meio de um pedido ("queria saber no Google como…", "usa o Claude e marca…"): não troca
    // sozinho; pergunta por qual IA fazer. Se a conversa já está fixada nessa mesma IA, não há o que perguntar.
    const mention = aiMention(message);
    if (mention && !(picked && picked !== 'auto' && picked === mention.provider)) {
      const { reply, options } = this.askWhichAi(mention, conns);
      await this.saveMessages(userId, convId, message, reply, [], null, AI_CHOICE_PENDING);
      return { conversationId: convId, reply, actions: [], changedData: false, truncated: false, model: null, pin: null, pinChanged: false, aiChoice: { options } };
    }

    const choice = this.choose(message, settings, picked, pickedModel);
    return this.run(userId, convId, { agentMessage: message, savedMessage: message, choice, conns, settings, dropFromHistory: 0, picked });
  }

  /** Roda o agente com a IA escolhida (e as reservas, no automático) e grava a troca de mensagens. */
  private async run(
    userId: string,
    convId: string,
    o: {
      agentMessage: string;
      savedMessage: string;
      choice: Choice;
      conns: Map<ProviderId, ConnectionRow>;
      settings: SettingsRow | undefined;
      /** Mensagens do fim do histórico a tirar (a pergunta pendente e o pedido, que vai de novo como mensagem). */
      dropFromHistory: number;
      picked: string | undefined;
    },
  ) {
    const { choice, conns, settings, picked } = o;
    const attempts = this.attempts(choice, conns);
    const services = this.services();
    const system = await buildSystemPrompt(services, userId);
    const fullHistory = await this.history(convId);
    const history = o.dropFromHistory ? fullHistory.slice(0, Math.max(0, fullHistory.length - o.dropFromHistory)) : fullHistory;
    const tools = buildTools(services);

    let firstError: AppError | undefined;
    let lastError: unknown;
    let failedNote = '';
    const started = Date.now();
    for (const [i, a] of attempts.entries()) {
      const left = REQUEST_BUDGET_MS - (Date.now() - started);
      // A reserva só começa se ainda houver tempo no prazo do pedido; senão a função estouraria os 60 s da Vercel.
      if (i > 0 && left <= 0) {
        throw new AppError(504, 'AI_PROVIDER_TIMEOUT', `${(lastError as Error).message} Não deu tempo de tentar outra IA; tente de novo.`);
      }
      const c = conns.get(a.provider)!;
      const model = a.model ?? c.model;
      try {
        const result = await runAgent({
          timeBudgetMs: Math.max(0, left),
          provider: this.providerFactory({ provider: a.provider, model, apiKey: this.keyOf(userId, c), baseUrl: c.base_url }),
          system,
          history,
          userMessage: o.agentMessage,
          tools,
          userId,
          temperature: settings ? Number(settings.temperature) : 0.4,
        });
        const info = this.modelInfo(choice, a.provider, model, failedNote || a.note);
        await this.saveMessages(userId, convId, o.savedMessage, result.reply, result.actions, info);
        return {
          conversationId: convId,
          reply: result.reply,
          actions: result.actions,
          changedData: result.actions.some((x) => x.ok && x.mutates),
          truncated: result.truncated,
          model: info,
          ...this.pinAfter(a.provider, model, picked),
          aiChoice: null,
        };
      } catch (err) {
        lastError = err;
        // Só tenta outra IA quando esta falhou antes de executar qualquer ação (runAgent garante) e o erro é dela.
        if (!(err instanceof AppError) || !/^AI_PROVIDER_/.test(err.code)) throw err;
        firstError ??= err;
        failedNote = `O ${meta(a.provider).label} falhou (${err.message.slice(0, 120)}), então usei outra IA.`;
      }
    }
    throw allFailed(firstError, lastError);
  }

  /** Pergunta por qual IA fazer o pedido que citou uma IA. As opções são as IAs conectadas e o automático. */
  private askWhichAi(mention: AiMention, conns: Map<ProviderId, ConnectionRow>) {
    const ids = PROVIDER_IDS.filter((id) => conns.has(id));
    const options = [...ids.map((id) => ({ label: meta(id).label, answer: CHOICE_ANSWER[id] })), { label: 'Automático', answer: 'no automático' }];
    const list = [...ids.map((id) => CHOICE_ANSWER[id]), 'no automático'];
    const spoken = list.length > 1 ? `${list.slice(0, -1).join(', ')} ou ${list[list.length - 1]}` : list[0]!;
    const missing = conns.has(mention.provider) ? '' : ` O ${meta(mention.provider).label} não está conectado.`;
    return { reply: `Você citou ${mention.word} no pedido. Quer que eu faça isso ${spoken}?${missing}`, options };
  }

  /** O pedido que espera a resposta "por qual IA?": a última mensagem do assistente é a pergunta e a anterior, o pedido. */
  private async pendingAiQuestion(convId: string): Promise<string | null> {
    const rows = await this.ctx.adb.asService((db) =>
      db.all<{ role: 'user' | 'assistant'; content: string; route_reason: string | null }>(
        'SELECT role, content, route_reason FROM planlifedrb.ai_messages WHERE conversation_id = $1 ORDER BY created_at DESC, id DESC LIMIT 2',
        [convId],
      ),
    );
    const [last, before] = rows;
    if (last?.role !== 'assistant' || last.route_reason !== AI_CHOICE_PENDING || before?.role !== 'user') return null;
    return before.content;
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
      db.all<{
        id: string;
        role: 'user' | 'assistant';
        content: string;
        actions: AgentAction[] | null;
        provider: ProviderId | null;
        model: string | null;
        route_reason: string | null;
        created_at: string;
      }>('SELECT * FROM planlifedrb.ai_messages WHERE conversation_id = $1 ORDER BY created_at, id', [id]),
    );
    return {
      id: c.id,
      title: c.title,
      createdAt: c.created_at,
      updatedAt: c.updated_at,
      messages: messages.map((m) => ({
        id: m.id,
        role: m.role,
        content: m.content,
        actions: (m.actions ?? []) as AgentAction[],
        model: m.provider && m.model ? { provider: m.provider, providerName: meta(m.provider).label, model: m.model, note: m.route_reason ?? '' } : null,
        createdAt: m.created_at,
      })),
    };
  }

  async deleteConversation(userId: string, id: string) {
    await this.conversationRow(userId, id);
    await this.ctx.adb.asService((db) => db.run('DELETE FROM planlifedrb.ai_conversations WHERE id = $1', [id]));
  }

  // ------------------------------------------------------------ perguntas de estudo

  /**
   * Gera perguntas fáceis, médias e difíceis sobre o tema de uma sessão do plano de estudos.
   * Nada é gravado: o app guarda o quiz no aparelho e manda as perguntas de volta para corrigir.
   */
  async studyQuiz(userId: string, input: unknown) {
    const d = parse(quizRequestSchema, input);
    const session = await this.studySession(userId, d.eventId, d.date);
    const { value: questions, model } = await this.oneShot(
      userId,
      d.provider,
      QUIZ_SYSTEM,
      quizPrompt({ topic: session.topic, plan: session.plan, notes: session.notes, perLevel: d.perLevel }),
      (text) => parseQuiz(text, d.perLevel),
    );
    return { eventId: d.eventId, date: d.date, topic: session.topic, plan: session.plan, questions, model };
  }

  /** Corrige as respostas: veredito por pergunta pela IA, nota e aprovação calculadas aqui (scoreQuiz). */
  async gradeStudyQuiz(userId: string, input: unknown) {
    const d = parse(gradeRequestSchema, input);
    await this.studySession(userId, d.eventId, d.date);
    const answered = d.questions.filter((q) => q.answer.trim() !== '');
    let graded: QuizResultItem[] = [];
    let summary = '';
    let model: Awaited<ReturnType<AiService['oneShot']>>['model'] | null = null;
    if (answered.length > 0) {
      const items = answered.map((q) => ({ id: q.id, level: q.level, question: q.question, answerKey: q.answerKey, answer: q.answer.trim() }));
      const out = await this.oneShot(userId, d.provider, GRADE_SYSTEM, gradePrompt(d.topic, items), (text) => parseGrading(text, items));
      graded = out.value.results;
      summary = out.value.summary;
      model = out.model;
    }
    const byId = new Map(graded.map((r) => [r.id, r]));
    const results: QuizResultItem[] = d.questions.map(
      (q) => byId.get(q.id) ?? { id: q.id, level: q.level, verdict: 'errada', feedback: 'Sem resposta.' },
    );
    if (!summary && answered.length === 0) summary = 'Nenhuma resposta enviada. Revise o tema e responda as perguntas.';
    return { eventId: d.eventId, date: d.date, results, summary, ...scoreQuiz(results), model };
  }

  /** A sessão precisa ser de estudo (tipo Estudo ou parte de um plano de estudos) e existir nessa data. */
  private async studySession(userId: string, eventId: string, date: string) {
    const routine = this.services().routine;
    const occ = (await routine.range(userId, { from: date, to: date })).find((o) => o.eventId === eventId);
    if (!occ) throw notFound('Sessão');
    const plan = occ.planId ? await routine.getPlan(userId, occ.planId).catch(() => null) : null;
    if (occ.kind !== 'study' && plan?.kind !== 'study') {
      throw badRequest('As perguntas da IA são para sessões de estudo (tipo Estudo ou de um plano de estudos).');
    }
    return { occurrence: occ, topic: sessionTopic(occ.title), plan: plan?.title ?? null, notes: occ.description };
  }

  /**
   * Uma chamada à IA sem ferramentas, lida por `read`. Usa a IA escolhida para pedidos complexos (ou a
   * fixa / a pedida) e, se ela falhar ou responder fora do formato, tenta outra conectada se houver tempo.
   */
  private async oneShot<T>(userId: string, picked: string | undefined, system: string, prompt: string, read: (text: string) => T) {
    const settings = await this.row(userId);
    const conns = new Map((await this.connectionRows(userId)).filter((c) => this.isConfigured(userId, c)).map((c) => [c.provider, c]));
    if (conns.size === 0) throw new AppError(412, 'AI_NOT_CONFIGURED', 'Configure a IA em Ajustes → Assistente de IA (provedor e chave de API).');
    const choice: Choice =
      picked && picked !== 'auto'
        ? { provider: picked as ProviderId, auto: false, tier: null, reason: 'você escolheu esta IA' }
        : settings && settings.routing !== 'auto'
          ? { provider: settings.routing, auto: false, tier: null, reason: 'é a IA fixa nos seus Ajustes' }
          : { provider: settings?.complex_provider ?? 'anthropic', auto: true, tier: 'complexo', reason: 'criar e corrigir perguntas é um pedido complexo' };
    const deadline = Date.now() + QUIZ_BUDGET_MS;
    let firstError: unknown;
    let failedNote = '';
    for (const [i, a] of this.attempts({ ...choice, auto: true }, conns).entries()) {
      const left = deadline - Date.now();
      if (i > 0 && left < QUIZ_MIN_RETRY_MS) break;
      const c = conns.get(a.provider)!;
      const model = a.model ?? c.model;
      try {
        const provider = this.providerFactory({ provider: a.provider, model, apiKey: this.keyOf(userId, c), baseUrl: c.base_url, timeoutMs: Math.min(QUIZ_CALL_MAX_MS, left) });
        const res = await provider.chat({ system, messages: [{ role: 'user', content: prompt }], tools: [], temperature: 0.4 });
        const value = read(res.text);
        const name = meta(a.provider).label;
        const note = `${failedNote || a.note ? `${failedNote || a.note} ` : ''}Feito pelo ${name} (${model}).`;
        return { value, model: { provider: a.provider, providerName: name, model, note } };
      } catch (err) {
        if (!(err instanceof AppError) || !/^AI_PROVIDER_/.test(err.code)) throw err;
        firstError ??= err;
        failedNote = `O ${meta(a.provider).label} falhou (${err.message.slice(0, 120)}), então usei outra IA.`;
      }
    }
    throw firstError ?? new AppError(502, 'AI_PROVIDER_ERROR', 'A IA não respondeu. Tente de novo.');
  }

  // ------------------------------------------------------------ escolha da IA (ADR 0011)

  /** Ordem de prioridade: seletor da conversa → IA fixa em Ajustes → tipo do pedido. Nome de IA no meio do pedido vira pergunta (askWhichAi). */
  private choose(message: string, s: SettingsRow | undefined, picked: string | undefined, pickedModel: string | undefined): Choice {
    if (picked && picked !== 'auto') return { provider: picked as ProviderId, model: pickedModel, auto: false, tier: null, reason: 'você escolheu esta IA para a conversa' };
    if (s && s.routing !== 'auto') return { provider: s.routing, auto: false, tier: null, reason: 'é a IA fixa nos seus Ajustes' };
    const c = classify(message);
    const provider = c.tier === 'simples' ? (s?.simple_provider ?? 'gemini') : (s?.complex_provider ?? 'anthropic');
    return { provider, auto: true, tier: c.tier, reason: c.reason };
  }

  /** IA escolhida primeiro; no automático, as outras conectadas entram como reserva. */
  private attempts(choice: Choice, conns: Map<ProviderId, ConnectionRow>): { provider: ProviderId; model?: string; note: string }[] {
    const out: { provider: ProviderId; model?: string; note: string }[] = [];
    if (conns.has(choice.provider)) out.push({ provider: choice.provider, model: choice.model, note: '' });
    const missing = conns.has(choice.provider) ? '' : `O ${meta(choice.provider).label} não está conectado, então usei outra IA. Conecte em Ajustes → Assistente de IA.`;
    if (choice.auto || !conns.has(choice.provider)) {
      // reserva: primeiro a IA do outro tipo de pedido, depois qualquer conectada
      for (const id of [...conns.keys()].sort((a, b) => (a === 'anthropic' ? -1 : 0) - (b === 'anthropic' ? -1 : 0))) {
        if (!out.some((x) => x.provider === id)) out.push({ provider: id, note: missing });
      }
    }
    return out;
  }

  /**
   * IA fixada na conversa depois da resposta. Só fixa a IA que de fato respondeu, com o modelo dela: se a IA
   * fixada falhou e outra respondeu, não fixa a fixada com o modelo da outra.
   */
  private pinAfter(answered: ProviderId, model: string, picked: string | undefined) {
    const pin = picked && picked !== 'auto' && picked === answered ? { provider: answered, model } : null;
    return { pin, pinChanged: false };
  }

  private modelInfo(choice: Choice, provider: ProviderId, model: string, extra: string): ModelInfo {
    const name = meta(provider).label;
    const other = provider === 'anthropic' ? 'o Gemini' : 'o Claude';
    let note: string;
    if (extra) note = `${extra} Respondi com o ${name} (${model}).`;
    else if (choice.auto) note = `Usei o ${name} (${model}) porque ${choice.reason}. Se quiser, peça “usa ${other}” que eu troco.`;
    else note = `Usei o ${name} (${model}) porque ${choice.reason}.`;
    return { provider, providerName: name, model, auto: choice.auto && !extra, tier: choice.tier, reason: choice.reason, note };
  }

  private switchReply(named: NamedChoice, conns: Map<ProviderId, ConnectionRow>): string {
    if (named.provider === 'auto') return 'Combinado: volto a escolher a IA sozinho, o Gemini para pedidos simples e o Claude para os mais complexos.';
    const name = meta(named.provider).label;
    const c = conns.get(named.provider);
    if (!c) return `O ${name} ainda não está conectado. Cole a chave dele em Ajustes → Assistente de IA e me peça de novo.`;
    return `Combinado: nesta conversa vou usar o ${name} (${named.model ?? c.model}) até você pedir outra IA ou o modo automático.`;
  }

  // ------------------------------------------------------------ internos

  private async provider(userId: string, id: ProviderId): Promise<LLMProvider> {
    const c = await this.connectionRow(userId, id);
    if (!c || !this.isConfigured(userId, c)) {
      throw new AppError(412, 'AI_NOT_CONFIGURED', `Informe a chave de API do ${meta(id).label} em Ajustes → Assistente de IA.`);
    }
    return this.providerFactory({ provider: id, model: c.model, apiKey: this.keyOf(userId, c), baseUrl: c.base_url });
  }

  private keyOf(userId: string, c: ConnectionRow): string | null {
    return c.api_key_enc ? this.decryptKey(userId, c.api_key_enc) : null;
  }

  private isConfigured(_userId: string, c: ConnectionRow): boolean {
    return !meta(c.provider).requiresApiKey || !!c.api_key_enc;
  }

  private connectionView(userId: string, c: ConnectionRow) {
    const key = c.api_key_enc ? this.decryptKey(userId, c.api_key_enc) : null;
    const m = meta(c.provider);
    return {
      provider: c.provider,
      name: m.label,
      model: c.model,
      baseUrl: c.base_url,
      free: m.free,
      configured: !m.requiresApiKey || !!key,
      hasApiKey: !!key,
      apiKeyPreview: key ? `••••${key.slice(-4)}` : null,
      updatedAt: c.updated_at,
    };
  }

  private async saveMessages(userId: string, convId: string, message: string, reply: string, actions: AgentAction[], info: ModelInfo | null, marker?: string) {
    const now = nowIso(this.ctx);
    await this.ctx.adb.asService((db) =>
      db.run('INSERT INTO planlifedrb.ai_messages (id, conversation_id, user_id, role, content, actions) VALUES ($1, $2, $3, $4, $5, NULL)', [randomUUID(), convId, userId, 'user', message]),
    );
    await this.ctx.adb.asService((db) =>
      db.run(
        'INSERT INTO planlifedrb.ai_messages (id, conversation_id, user_id, role, content, actions, provider, model, route_reason) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)',
        [randomUUID(), convId, userId, 'assistant', reply, JSON.stringify(actions), info?.provider ?? null, info?.model ?? null, info?.note ?? marker ?? null],
      ),
    );
    await this.ctx.adb.asService((db) => db.run('UPDATE planlifedrb.ai_conversations SET updated_at = $1 WHERE id = $2', [now, convId]));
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

  private async connectionRows(userId: string): Promise<ConnectionRow[]> {
    return this.ctx.adb.asService((db) =>
      db.all<ConnectionRow>('SELECT * FROM planlifedrb.ai_connections WHERE user_id = $1 ORDER BY updated_at DESC, provider', [userId]),
    );
  }

  private async connectionRow(userId: string, provider: ProviderId): Promise<ConnectionRow | undefined> {
    return this.ctx.adb.asService((db) =>
      db.get<ConnectionRow>('SELECT * FROM planlifedrb.ai_connections WHERE user_id = $1 AND provider = $2', [userId, provider]),
    );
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
