import { describe, expect, it } from 'vitest';
import type { FetchFn } from '../src/context.js';
import { runAgent } from '../src/modules/ai/agent.js';
import { GeminiProvider } from '../src/modules/ai/providers/gemini.js';
import { OpenAICompatibleProvider } from '../src/modules/ai/providers/openai.js';
import type { LLMProvider } from '../src/modules/ai/providers/types.js';
import type { AiTool } from '../src/modules/ai/tools.js';

/** fetch que nunca responde, só termina quando o sinal aborta (como um provedor travado). */
const hangingFetch: FetchFn = ((_url: unknown, init?: RequestInit) =>
  new Promise((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(init.signal!.reason));
  })) as FetchFn;

const req = { system: 's', messages: [{ role: 'user' as const, content: 'oi' }], tools: [], temperature: 0 };

describe('IA: limite de tempo do provedor', () => {
  it('Gemini travado vira 504 AI_PROVIDER_TIMEOUT com mensagem legível', async () => {
    const p = new GeminiProvider({ apiKey: 'k', model: 'm', timeoutMs: 50 }, hangingFetch);
    await expect(p.chat(req)).rejects.toMatchObject({ statusCode: 504, code: 'AI_PROVIDER_TIMEOUT' });
    await expect(p.chat(req)).rejects.toThrow(/o Gemini não respondeu/);
  });

  it('provedor compatível com OpenAI travado também vira 504', async () => {
    const p = new OpenAICompatibleProvider({ apiKey: null, model: 'm', timeoutMs: 50 }, hangingFetch);
    await expect(p.chat(req)).rejects.toMatchObject({ statusCode: 504, code: 'AI_PROVIDER_TIMEOUT' });
  });

  it('falha de rede continua 502 AI_PROVIDER_UNREACHABLE', async () => {
    const failing = (async () => {
      throw new TypeError('fetch failed');
    }) as unknown as FetchFn;
    const p = new GeminiProvider({ apiKey: 'k', model: 'm' }, failing);
    await expect(p.chat(req)).rejects.toMatchObject({ statusCode: 502, code: 'AI_PROVIDER_UNREACHABLE' });
  });
});

describe('IA: orçamento de tempo do agente', () => {
  it('não inicia outra chamada ao modelo depois do orçamento e devolve o que já fez', async () => {
    let calls = 0;
    const provider: LLMProvider = {
      id: 'fake',
      async chat() {
        calls++;
        return { text: '', toolCalls: [{ id: `c${calls}`, name: 'noop', args: {} }] };
      },
    };
    const tool = { def: { name: 'noop', description: 'n', parameters: { type: 'object' } }, mutates: false, run: async () => ({ ok: true }) } as unknown as AiTool;
    const r = await runAgent({ provider, system: 's', history: [], userMessage: 'oi', tools: [tool], userId: 'u', temperature: 0, timeBudgetMs: 0 });
    expect(calls).toBe(1);
    expect(r.truncated).toBe(true);
    expect(r.steps).toBe(1);
  });
});
