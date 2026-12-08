import type { FetchFn } from '../../../context.js';
import { AppError } from '../../../lib/errors.js';
import type { ChatMessage, ChatRequest, ChatResponse, LLMProvider } from './types.js';

export const OPENAI_BASE_URL = 'https://api.openai.com/v1';

interface OAIMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: { id: string; type: 'function'; function: { name: string; arguments: string } }[];
  tool_call_id?: string;
}

/**
 * Qualquer API compatível com Chat Completions da OpenAI:
 * OpenAI, OpenRouter, Groq, DeepSeek, Together, Ollama (http://localhost:11434/v1), LM Studio…
 */
export class OpenAICompatibleProvider implements LLMProvider {
  readonly id = 'openai';

  constructor(
    private readonly opts: { apiKey: string | null; model: string; baseUrl?: string | null },
    private readonly fetchFn: FetchFn,
  ) {}

  async chat(req: ChatRequest): Promise<ChatResponse> {
    const body = {
      model: this.opts.model,
      temperature: req.temperature,
      messages: [{ role: 'system', content: req.system }, ...toMessages(req.messages)],
      tools: req.tools.length ? req.tools.map((t) => ({ type: 'function', function: t })) : undefined,
    };
    const url = `${(this.opts.baseUrl || OPENAI_BASE_URL).replace(/\/$/, '')}/chat/completions`;
    let res: Response;
    try {
      res = await this.fetchFn(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(this.opts.apiKey ? { authorization: `Bearer ${this.opts.apiKey}` } : {}),
        },
        body: JSON.stringify(body),
      });
    } catch (err) {
      throw new AppError(502, 'AI_PROVIDER_UNREACHABLE', `Não foi possível contatar o provedor: ${(err as Error).message}`);
    }
    const json = (await res.json().catch(() => ({}))) as {
      choices?: { message?: OAIMessage }[];
      error?: { message?: string };
    };
    if (!res.ok) throw new AppError(502, 'AI_PROVIDER_ERROR', `Provedor (${res.status}): ${json.error?.message ?? 'erro desconhecido'}`);
    const msg = json.choices?.[0]?.message;
    return {
      text: (msg?.content ?? '').trim(),
      toolCalls: (msg?.tool_calls ?? []).map((c) => ({ id: c.id, name: c.function.name, args: safeJson(c.function.arguments) })),
    };
  }
}

function toMessages(messages: ChatMessage[]): OAIMessage[] {
  const out: OAIMessage[] = [];
  for (const m of messages) {
    if (m.role === 'user') out.push({ role: 'user', content: m.content });
    else if (m.role === 'assistant') {
      out.push({
        role: 'assistant',
        content: m.content || null,
        tool_calls: m.toolCalls?.length
          ? m.toolCalls.map((c) => ({ id: c.id, type: 'function' as const, function: { name: c.name, arguments: JSON.stringify(c.args) } }))
          : undefined,
      });
    } else {
      for (const r of m.results) out.push({ role: 'tool', tool_call_id: r.callId, content: JSON.stringify(r.result) });
    }
  }
  return out;
}

function safeJson(s: string): Record<string, unknown> {
  try {
    const v = JSON.parse(s);
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}
