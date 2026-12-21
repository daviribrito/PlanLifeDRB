import Anthropic from '@anthropic-ai/sdk';
import type { FetchFn } from '../../../context.js';
import { AppError } from '../../../lib/errors.js';
import { PROVIDER_TIMEOUT_MS } from './http.js';
import type { ChatMessage, ChatRequest, ChatResponse, LLMProvider, ToolCall } from './types.js';

type Block = Anthropic.Beta.Messages.BetaContentBlock;
type BlockParam = Anthropic.Beta.Messages.BetaContentBlockParam;
type MessageParam = Anthropic.Beta.Messages.BetaMessageParam;

/**
 * Modelos que aceitam o desvio automático do lado do servidor (`fallbacks: "default"`): se o modelo
 * recusar o pedido por política, a própria API refaz com outro modelo na mesma chamada.
 */
const FALLBACK_MODELS = new Set(['claude-opus-5-5', 'claude-opus-5', 'claude-sonnet-5-5', 'claude-fable-5-2', 'claude-fable-5-1']);

/**
 * Anthropic (Claude) pelo SDK oficial, com tool use.
 * - Sem `temperature`: os modelos atuais (Opus 5.5, Sonnet 5.5) recusam o parâmetro.
 * - Pensamento adaptativo (padrão dos modelos atuais) e esforço `medium`.
 * - Os blocos da resposta (inclusive os de pensamento) voltam intactos no próximo passo do laço.
 */
export class AnthropicProvider implements LLMProvider {
  readonly id = 'anthropic';
  private readonly client: Anthropic;

  constructor(
    private readonly opts: { apiKey: string; model: string; baseUrl?: string | null; timeoutMs?: number },
    fetchFn: FetchFn,
  ) {
    this.client = new Anthropic({
      apiKey: opts.apiKey,
      ...(opts.baseUrl ? { baseURL: opts.baseUrl } : {}),
      fetch: fetchFn as unknown as typeof fetch,
      timeout: opts.timeoutMs ?? PROVIDER_TIMEOUT_MS,
      maxRetries: 0, // o laço do agente tem orçamento de tempo próprio
    });
  }

  async chat(req: ChatRequest): Promise<ChatResponse> {
    const withFallback = FALLBACK_MODELS.has(this.opts.model);
    let res: Anthropic.Beta.Messages.BetaMessage;
    try {
      res = await this.client.beta.messages.create({
        model: this.opts.model,
        max_tokens: 16000,
        system: req.system,
        messages: toMessages(req.messages),
        ...(req.tools.length
          ? {
              tools: req.tools.map((t) => ({
                name: t.name,
                description: t.description,
                input_schema: t.parameters as Anthropic.Beta.Messages.BetaTool.InputSchema,
              })),
              tool_choice: { type: 'auto' as const },
            }
          : {}),
        output_config: { effort: 'medium' },
        ...(withFallback ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
      });
    } catch (err) {
      throw toAppError(err, this.opts.timeoutMs ?? PROVIDER_TIMEOUT_MS);
    }
    if (res.stop_reason === 'refusal') {
      throw new AppError(422, 'AI_BLOCKED', 'O Claude recusou este pedido. Reformule ou tente com outra IA.');
    }
    const text = res.content
      .filter((b): b is Anthropic.Beta.Messages.BetaTextBlock => b.type === 'text')
      .map((b) => b.text)
      .join('')
      .trim();
    const toolCalls: ToolCall[] = res.content
      .filter((b): b is Anthropic.Beta.Messages.BetaToolUseBlock => b.type === 'tool_use')
      .map((b) => ({ id: b.id, name: b.name, args: (b.input ?? {}) as Record<string, unknown> }));
    return { text, toolCalls, providerData: { content: res.content } };
  }
}

function toAppError(err: unknown, timeoutMs: number): AppError {
  if (err instanceof Anthropic.APIConnectionTimeoutError) {
    return new AppError(504, 'AI_PROVIDER_TIMEOUT', `o Claude não respondeu em ${Math.round(timeoutMs / 1000)} s. Tente de novo ou escolha um modelo mais rápido.`);
  }
  if (err instanceof Anthropic.APIConnectionError) {
    return new AppError(502, 'AI_PROVIDER_UNREACHABLE', `Não foi possível contatar o Claude: ${err.message}`);
  }
  if (err instanceof Anthropic.APIError) {
    const body = err.error as { error?: { message?: string } } | undefined;
    return new AppError(502, 'AI_PROVIDER_ERROR', `Claude (${err.status ?? '?'}): ${body?.error?.message ?? err.message}`);
  }
  return new AppError(502, 'AI_PROVIDER_ERROR', `Claude: ${(err as Error).message}`);
}

/** Converte o histórico neutro para o formato do Messages API (resultados de ferramentas num só turno). */
function toMessages(messages: ChatMessage[]): MessageParam[] {
  const out: MessageParam[] = [];
  for (const m of messages) {
    if (m.role === 'user') {
      out.push({ role: 'user', content: m.content });
    } else if (m.role === 'assistant') {
      const raw = (m.providerData as { content?: Block[] } | undefined)?.content;
      if (raw?.length) {
        out.push({ role: 'assistant', content: raw as unknown as BlockParam[] }); // preserva os blocos de pensamento
      } else {
        const content: BlockParam[] = [];
        if (m.content) content.push({ type: 'text', text: m.content });
        for (const c of m.toolCalls ?? []) content.push({ type: 'tool_use', id: c.id, name: c.name, input: c.args });
        if (content.length) out.push({ role: 'assistant', content });
      }
    } else {
      out.push({
        role: 'user',
        content: m.results.map((r) => ({ type: 'tool_result' as const, tool_use_id: r.callId, content: JSON.stringify(r.result ?? null) })),
      });
    }
  }
  return out;
}
