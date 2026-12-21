import { afterEach, describe, expect, it } from 'vitest';
import type { FetchFn } from '../src/context.js';
import { buildTools } from '../src/modules/ai/tools.js';
import { createTestApp, type TestApp } from './helpers.js';

let t: TestApp;
afterEach(async () => t?.close());

interface Call {
  url: string;
  headers: Record<string, string>;
  body: any;
}

/** fetch falso que devolve respostas em sequência e registra as requisições. */
function scriptedFetch(responses: { status?: number; body: unknown }[]) {
  const calls: Call[] = [];
  const fn: FetchFn = async (input, init) => {
    calls.push({
      url: String(input),
      headers: (init?.headers ?? {}) as Record<string, string>,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    });
    const next = responses.shift();
    if (!next) throw new Error('Sem mais respostas roteirizadas');
    return new Response(JSON.stringify(next.body), { status: next.status ?? 200, headers: { 'content-type': 'application/json' } });
  };
  return { fn, calls };
}

const geminiText = (text: string) => ({ candidates: [{ content: { role: 'model', parts: [{ text }] } }] });
const geminiCall = (name: string, args: object, id?: string) => ({
  candidates: [{ content: { role: 'model', parts: [{ functionCall: { name, args, ...(id ? { id } : {}) }, thoughtSignature: 'sig-abc' }] } }],
});

async function configureGemini() {
  const res = await t.req({ method: 'PUT', url: '/api/ai/settings', payload: { provider: 'gemini', apiKey: 'AIzaSy-test-key-1234' } });
  expect(res.statusCode, res.body).toBe(200);
}

describe('IA: configurações', () => {
  it('salva chave cifrada por provedor, mascara na leitura e mantém cada conexão', async () => {
    t = await createTestApp();
    expect((await t.req({ method: 'GET', url: '/api/ai/settings' })).json()).toMatchObject({ configured: false });
    expect((await t.req({ method: 'GET', url: '/api/ai/providers' })).json().map((p: { id: string }) => p.id)).toEqual(['gemini', 'openai', 'anthropic']);

    await configureGemini();
    const s = (await t.req({ method: 'GET', url: '/api/ai/settings' })).json();
    expect(s).toMatchObject({ configured: true, provider: 'gemini', model: 'gemini-3.5-flash-lite', hasApiKey: true, apiKeyPreview: '••••1234' });
    expect(JSON.stringify(s)).not.toContain('AIzaSy');
    const raw = (await t.ctx.adb.asService((db) => db.get<{ api_key_enc: string }>("SELECT api_key_enc FROM planlifedrb.ai_connections WHERE user_id = $1 AND provider = 'gemini'", [t.userId])))!;
    expect(raw.api_key_enc).not.toContain('AIzaSy');

    // atualizar só o modelo mantém a chave
    const m = (await t.req({ method: 'PUT', url: '/api/ai/settings', payload: { provider: 'gemini', model: 'gemini-pro-latest' } })).json();
    expect(m).toMatchObject({ model: 'gemini-pro-latest', hasApiKey: true });

    const o = (await t.req({ method: 'PUT', url: '/api/ai/settings', payload: { provider: 'openai', baseUrl: 'http://localhost:11434/v1', model: 'llama3.1' } })).json();
    expect(o).toMatchObject({ provider: 'openai', hasApiKey: false, configured: true, baseUrl: 'http://localhost:11434/v1' });
    // a chave do Gemini continua lá: cada IA tem a sua conexão
    expect(o.connections.map((c: { provider: string; hasApiKey: boolean }) => [c.provider, c.hasApiKey]).sort()).toEqual([
      ['gemini', true],
      ['openai', false],
    ]);
  });

  it('chat sem configuração retorna 412', async () => {
    t = await createTestApp();
    const res = await t.req({ method: 'POST', url: '/api/ai/chat', payload: { message: 'oi' } });
    expect(res.statusCode).toBe(412);
    expect(res.json().error.code).toBe('AI_NOT_CONFIGURED');
  });

  it('testa a conexão com o provedor', async () => {
    const { fn, calls } = scriptedFetch([{ body: geminiText('OK') }]);
    t = await createTestApp({ fetch: fn });
    await configureGemini();
    const res = (await t.req({ method: 'POST', url: '/api/ai/settings/test' })).json();
    expect(res).toMatchObject({ ok: true, reply: 'OK' });
    expect(calls[0]!.url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent');
    expect(calls[0]!.headers['x-goog-api-key']).toBe('AIzaSy-test-key-1234');
  });

  it('erro do provedor vira 502 legível', async () => {
    const { fn } = scriptedFetch([{ status: 400, body: { error: { message: 'API key not valid' } } }]);
    t = await createTestApp({ fetch: fn });
    await configureGemini();
    const res = await t.req({ method: 'POST', url: '/api/ai/chat', payload: { message: 'oi' } });
    expect(res.statusCode).toBe(502);
    expect(res.json().error.message).toContain('API key not valid');
  });
});

describe('IA: agente com Gemini', () => {
  it('cria rotina de estudos de 3 meses a partir do roadmap (cenário principal)', async () => {
    const planArgs = {
      title: 'Estudar Programação',
      durationValue: 3,
      durationUnit: 'months',
      weekdays: [1, 2, 3, 4, 5],
      startTime: '19:00',
      endTime: '21:00',
      reviewEvery: 5,
      topics: [{ title: 'Lógica de programação' }, { title: 'JavaScript', hours: 30 }, { title: 'Node.js', hours: 20 }, { title: 'Banco de dados' }],
    };
    const { fn, calls } = scriptedFetch([
      { body: geminiCall('preview_study_plan', planArgs, 'call-1') },
      { body: geminiCall('create_study_plan', planArgs, 'call-2') },
      { body: geminiText('Pronto! Criei seu plano de 3 meses, de segunda a sexta das 19h às 21h.') },
    ]);
    t = await createTestApp({ fetch: fn });
    await configureGemini();

    const res = await t.req({
      method: 'POST',
      url: '/api/ai/chat',
      payload: {
        message:
          'Preciso criar uma rotina de Estudar Programação focado por 3 meses, seg a sex das 19h às 21h. Roadmap: 1) Lógica 2) JavaScript 3) Node.js 4) Banco de dados',
      },
    });
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json();
    expect(body.reply).toContain('Criei seu plano');
    expect(body.changedData).toBe(true);
    expect(body.actions.map((a: { tool: string; ok: boolean }) => [a.tool, a.ok])).toEqual([
      ['preview_study_plan', true],
      ['create_study_plan', true],
    ]);
    expect(body.actions[1].result).toMatchObject({ startDate: '2026-12-01', endDate: '2027-02-28' });

    // plano gravado como origem "ai" e sessões na agenda
    const plans = (await t.req({ method: 'GET', url: '/api/routine/plans' })).json();
    expect(plans).toHaveLength(1);
    expect(plans[0]).toMatchObject({ source: 'ai', title: 'Estudar Programação' });
    const day = (await t.req({ method: 'GET', url: '/api/routine/day?date=2026-12-01' })).json();
    expect(day.occurrences[0]).toMatchObject({ title: 'Lógica de programação (1/2)', startTime: '19:00' });

    // protocolo Gemini: system prompt com a data, declarações de ferramentas, assinatura e id preservados
    const first = calls[0]!.body;
    expect(first.systemInstruction.parts[0].text).toContain('2026-12-01');
    const names = first.tools[0].functionDeclarations.map((d: { name: string }) => d.name);
    expect(names).toContain('create_study_plan');
    expect(names.some((n: string) => n.includes('vault') || n.includes('password'))).toBe(false);
    const second = calls[1]!.body.contents;
    expect(second[1]).toMatchObject({ role: 'model', parts: [{ thoughtSignature: 'sig-abc' }] });
    expect(second[2].parts[0].functionResponse).toMatchObject({ id: 'call-1', name: 'preview_study_plan' });

    // conversa persistida
    const conv = (await t.req({ method: 'GET', url: `/api/ai/conversations/${body.conversationId}` })).json();
    expect(conv.messages.map((m: { role: string }) => m.role)).toEqual(['user', 'assistant']);
    expect(conv.messages[1].actions).toHaveLength(2);
  });

  it('devolve erros de validação ao modelo para ele corrigir', async () => {
    const { fn, calls } = scriptedFetch([
      { body: geminiCall('create_event', { title: 'Médico', date: '2026-13-45' }) },
      { body: geminiCall('create_event', { title: 'Médico', date: '2026-12-10', startTime: '09:00' }) },
      { body: geminiText('Agendei o médico para 10/12 às 9h.') },
    ]);
    t = await createTestApp({ fetch: fn });
    await configureGemini();
    const body = (await t.req({ method: 'POST', url: '/api/ai/chat', payload: { message: 'marque médico dia 10/12 9h' } })).json();
    expect(body.actions.map((a: { ok: boolean }) => a.ok)).toEqual([false, true]);
    const errorResponse = calls[1]!.body.contents[2].parts[0].functionResponse;
    expect(errorResponse.id).toBeUndefined(); // id local não é enviado ao Gemini
    expect(errorResponse.response.result.error).toBe('Dados inválidos');
    expect((await t.req({ method: 'GET', url: '/api/routine/events' })).json()).toHaveLength(1);
  });

  it('mantém o histórico da conversa entre mensagens', async () => {
    const { fn, calls } = scriptedFetch([
      { body: geminiCall('create_habit', { templateKey: 'english' }) },
      { body: geminiText('Hábito de inglês criado.') },
      { body: geminiText('Você tem 1 hábito: Estudar Inglês.') },
    ]);
    t = await createTestApp({ fetch: fn });
    await configureGemini();
    const first = (await t.req({ method: 'POST', url: '/api/ai/chat', payload: { message: 'adicione o hábito de inglês' } })).json();
    await t.req({ method: 'POST', url: '/api/ai/chat', payload: { message: 'quais hábitos eu tenho?', conversationId: first.conversationId } });
    const contents = calls[2]!.body.contents;
    expect(contents.map((c: { role: string }) => c.role)).toEqual(['user', 'model', 'user']);
    expect(contents[1].parts[0].text).toContain('[Ações executadas: create_habit');

    const list = (await t.req({ method: 'GET', url: '/api/ai/conversations' })).json();
    expect(list).toHaveLength(1);
    expect(list[0].messages).toBe(4);
    expect((await t.req({ method: 'DELETE', url: `/api/ai/conversations/${first.conversationId}` })).statusCode).toBe(204);
  });

  it('interrompe laços infinitos de ferramentas', async () => {
    const loop = Array.from({ length: 10 }, () => ({ body: geminiCall('get_overview', {}) }));
    const { fn } = scriptedFetch(loop);
    t = await createTestApp({ fetch: fn });
    await configureGemini();
    const body = (await t.req({ method: 'POST', url: '/api/ai/chat', payload: { message: 'resuma meu dia' } })).json();
    expect(body.truncated).toBe(true);
    expect(body.actions).toHaveLength(10);
  });
});

describe('IA: provedor compatível com OpenAI', () => {
  it('usa tool_calls e mensagens role=tool; finanças em reais viram centavos', async () => {
    const { fn, calls } = scriptedFetch([
      {
        body: {
          choices: [
            {
              message: {
                role: 'assistant',
                content: null,
                tool_calls: [{ id: 'tc1', type: 'function', function: { name: 'add_transaction', arguments: JSON.stringify({ type: 'expense', amount: 49.9, category: 'Alimentação' }) } }],
              },
            },
          ],
        },
      },
      { body: { choices: [{ message: { role: 'assistant', content: 'Lancei R$ 49,90 em Alimentação.' } }] } },
    ]);
    t = await createTestApp({ fetch: fn });
    await t.req({ method: 'PUT', url: '/api/ai/settings', payload: { provider: 'openai', apiKey: 'sk-test-abcdef' } });
    const body = (await t.req({ method: 'POST', url: '/api/ai/chat', payload: { message: 'gastei 49,90 no almoço' } })).json();
    expect(body.reply).toContain('49,90');
    expect(calls[0]!.url).toBe('https://api.openai.com/v1/chat/completions');
    expect(calls[0]!.headers.authorization).toBe('Bearer sk-test-abcdef');
    expect(calls[1]!.body.messages.at(-1)).toMatchObject({ role: 'tool', tool_call_id: 'tc1' });
    const tx = (await t.req({ method: 'GET', url: '/api/finance/transactions' })).json();
    expect(tx[0]).toMatchObject({ amountCents: 4990, category: 'Alimentação', date: '2026-12-01' });
  });
});

describe('IA: ferramentas', () => {
  it('nenhuma ferramenta acessa o cofre de senhas', async () => {
    t = await createTestApp();
    const names = buildTools(t.services).map((x) => x.def.name);
    expect(names.length).toBeGreaterThan(15);
    // inclui os nomes do ADR 0006: o assistente não reseta o Cofre nem gera códigos de recuperação
    expect(names.filter((n) => /vault|cofre|password|senha|recovery|recupera|reset/i.test(n))).toEqual([]);
  });
});
