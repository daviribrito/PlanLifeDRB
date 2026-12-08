import { randomUUID } from 'node:crypto';
import type { FetchFn } from '../../../context.js';
import { AppError } from '../../../lib/errors.js';
import type { ChatMessage, ChatRequest, ChatResponse, LLMProvider, ToolCall } from './types.js';

interface GeminiPart {
  text?: string;
  thought?: boolean;
  thoughtSignature?: string;
  functionCall?: { id?: string; name: string; args?: Record<string, unknown> };
  functionResponse?: { id?: string; name: string; response: Record<string, unknown> };
}

interface GeminiContent {
  role: 'user' | 'model';
  parts: GeminiPart[];
}

export const GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';
const LOCAL_ID = 'local_';

/** Google Gemini via REST (generateContent) com function calling. */
export class GeminiProvider implements LLMProvider {
  readonly id = 'gemini';

  constructor(
    private readonly opts: { apiKey: string; model: string; baseUrl?: string | null },
    private readonly fetchFn: FetchFn,
  ) {}

  async chat(req: ChatRequest): Promise<ChatResponse> {
    const body = {
      systemInstruction: { parts: [{ text: req.system }] },
      contents: toContents(req.messages),
      tools: req.tools.length ? [{ functionDeclarations: req.tools }] : undefined,
      toolConfig: req.tools.length ? { functionCallingConfig: { mode: 'AUTO' } } : undefined,
      generationConfig: { temperature: req.temperature },
    };
    const url = `${(this.opts.baseUrl || GEMINI_BASE_URL).replace(/\/$/, '')}/models/${encodeURIComponent(this.opts.model)}:generateContent`;
    let res: Response;
    try {
      res = await this.fetchFn(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': this.opts.apiKey },
        body: JSON.stringify(body),
      });
    } catch (err) {
      throw new AppError(502, 'AI_PROVIDER_UNREACHABLE', `Não foi possível contatar o Gemini: ${(err as Error).message}`);
    }
    const json = (await res.json().catch(() => ({}))) as {
      candidates?: { content?: GeminiContent; finishReason?: string }[];
      promptFeedback?: { blockReason?: string };
      error?: { message?: string };
    };
    if (!res.ok) {
      throw new AppError(502, 'AI_PROVIDER_ERROR', `Gemini (${res.status}): ${json.error?.message ?? 'erro desconhecido'}`);
    }
    if (json.promptFeedback?.blockReason) {
      throw new AppError(422, 'AI_BLOCKED', `Pedido bloqueado pelo Gemini: ${json.promptFeedback.blockReason}`);
    }
    const parts = json.candidates?.[0]?.content?.parts ?? [];
    const text = parts
      .filter((p) => p.text && !p.thought)
      .map((p) => p.text)
      .join('')
      .trim();
    const toolCalls: ToolCall[] = parts
      .filter((p) => p.functionCall)
      .map((p) => ({ id: p.functionCall!.id ?? `${LOCAL_ID}${randomUUID()}`, name: p.functionCall!.name, args: p.functionCall!.args ?? {} }));
    return { text, toolCalls, providerData: { parts } };
  }
}

function toContents(messages: ChatMessage[]): GeminiContent[] {
  const out: GeminiContent[] = [];
  for (const m of messages) {
    if (m.role === 'user') {
      out.push({ role: 'user', parts: [{ text: m.content }] });
    } else if (m.role === 'assistant') {
      const raw = (m.providerData as { parts?: GeminiPart[] } | undefined)?.parts;
      if (raw?.length) {
        out.push({ role: 'model', parts: raw }); // preserva thoughtSignature
      } else {
        const parts: GeminiPart[] = [];
        if (m.content) parts.push({ text: m.content });
        for (const c of m.toolCalls ?? []) parts.push({ functionCall: { name: c.name, args: c.args } });
        if (parts.length) out.push({ role: 'model', parts });
      }
    } else {
      out.push({
        role: 'user',
        parts: m.results.map((r) => ({
          functionResponse: {
            // o id só é devolvido quando veio do próprio Gemini
            ...(r.callId.startsWith(LOCAL_ID) ? {} : { id: r.callId }),
            name: r.name,
            response: { result: r.result },
          },
        })),
      });
    }
  }
  return out;
}
