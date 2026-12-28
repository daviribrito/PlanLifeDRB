import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FetchFn } from '../src/context.js';
import { aiMention, choiceOnly, classify, isOnlySwitch, namedChoice } from '../src/modules/ai/router.js';
import { createTestApp, type TestApp } from './helpers.js';

let t: TestApp;
afterEach(async () => {
  vi.restoreAllMocks();
  await t?.close();
});

interface Call {
  url: string;
  headers: Record<string, string>;
  body: any;
}

/** fetch falso que responde por host (Gemini ou Anthropic) em sequência e registra as requisições. */
function hostFetch(script: { gemini?: { status?: number; body: unknown }[]; anthropic?: { status?: number; body: unknown }[] }) {
  const calls: Call[] = [];
  const fn: FetchFn = async (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    const h = new Headers(init?.headers as HeadersInit);
    const headers: Record<string, string> = {};
    h.forEach((v, k) => (headers[k] = v));
    calls.push({ url, headers, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const queue = url.includes('anthropic.com') ? script.anthropic : script.gemini;
    const next = queue?.shift();
    if (!next) throw new Error(`Sem resposta roteirizada para ${url}`);
    return new Response(JSON.stringify(next.body), { status: next.status ?? 200, headers: { 'content-type': 'application/json' } });
  };
  return { fn, calls };
}

const geminiText = (text: string) => ({ candidates: [{ content: { role: 'model', parts: [{ text }] } }] });
const geminiCall = (name: string, args: object) => ({ candidates: [{ content: { role: 'model', parts: [{ functionCall: { name, args } }] } }] });
const claudeMsg = (content: object[], stop: string = 'end_turn') => ({
  id: 'msg_1',
  type: 'message',
  role: 'assistant',
  model: 'claude-opus-5-5',
  content,
  stop_reason: stop,
  stop_sequence: null,
  usage: { input_tokens: 10, output_tokens: 10 },
});

async function connect(provider: 'gemini' | 'anthropic', apiKey: string) {
  const res = await t.req({ method: 'PUT', url: '/api/ai/settings', payload: { provider, apiKey } });
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
}

describe('IA: classificação do pedido', () => {
  it('pedido curto de agenda é simples; planejamento e análise são complexos', () => {
    expect(classify('Cria um evento amanhã às 10h para limpar minha mesa').tier).toBe('simples');
    expect(classify('marque médico dia 10/12 9h').tier).toBe('simples');
    expect(classify('gastei 45 reais no almoço').tier).toBe('simples');
    expect(classify('o que tenho na agenda hoje?').tier).toBe('simples');
    expect(classify('Monte um plano de estudos de 3 meses de JavaScript').tier).toBe('complexo');
    expect(classify('organize minha semana com academia, estudo e trabalho').tier).toBe('complexo');
    expect(classify('analise meus gastos do mês e diga onde cortar').tier).toBe('complexo');
    expect(classify('cria o evento dentista amanhã e depois apaga a reunião de sexta').tier).toBe('complexo');
    expect(classify('linha 1\nlinha 2\nlinha 3\nlinha 4').tier).toBe('complexo');
  });

  it('reconhece a IA pedida pelo nome, inclusive "cloud" da voz', () => {
    expect(namedChoice('usa o Claude')).toEqual({ provider: 'anthropic' });
    expect(namedChoice('muda para o Cloud')).toEqual({ provider: 'anthropic' });
    expect(namedChoice('troca pro Opus')).toEqual({ provider: 'anthropic', model: 'claude-opus-5-5' });
    expect(namedChoice('volta pro Gemini')).toEqual({ provider: 'gemini' });
    expect(namedChoice('volta pro automático')).toEqual({ provider: 'auto' });
    expect(namedChoice('o que você acha do gemini')).toBeNull();
    expect(isOnlySwitch('usa o Claude')).toBe(true);
    expect(isOnlySwitch('muda pro Opus, por favor')).toBe(true);
    expect(isOnlySwitch('usa o Claude e cria um evento amanhã às 10h')).toBe(false);
  });
});

describe('nome de IA na frase: escolha pura × citação no meio do pedido', () => {
  it('apelidos levam à IA certa; Opus, Sonnet e Haiku escolhem o modelo do Claude', () => {
    expect(aiMention('faz isso com o Sonnet')).toMatchObject({ provider: 'anthropic', model: 'claude-sonnet-5-5', word: 'Sonnet' });
    expect(aiMention('queria saber no Google como fazer a região online')).toMatchObject({ provider: 'gemini', word: 'Google' });
    expect(aiMention('cria um evento amanhã às 10h')).toBeNull();
  });

  it('só é escolha quando não sobra pedido além do nome da IA', () => {
    expect(choiceOnly('pelo Gemini')).toEqual({ provider: 'gemini' });
    expect(choiceOnly('Sim, pelo Claude')).toEqual({ provider: 'anthropic' });
    expect(choiceOnly('no automático')).toEqual({ provider: 'auto' });
    expect(choiceOnly('pesquisa no Google')).toBeNull();
    expect(choiceOnly('o que tenho no Google Agenda hoje?')).toBeNull();
    expect(isOnlySwitch('queria saber no Google como fazer a região online')).toBe(false);
  });
});

describe('IA: escolha automática entre Gemini e Claude', () => {
  it('pedido simples vai ao Gemini e a resposta diz qual IA foi usada e por quê', async () => {
    const { fn, calls } = hostFetch({
      gemini: [{ body: geminiCall('create_event', { title: 'Limpar a mesa', date: '2026-12-02', startTime: '10:00' }) }, { body: geminiText('Pronto, criei "Limpar a mesa" amanhã às 10h.') }],
    });
    t = await createTestApp({ fetch: fn });
    await connect('gemini', 'AIzaSy-test-key-1234');
    await connect('anthropic', 'sk-ant-test-key-9876');

    const res = await t.req({ method: 'POST', url: '/api/ai/chat', payload: { message: 'Cria amanhã às 10h um evento para limpar minha mesa' } });
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json();
    expect(calls.every((c) => c.url.includes('generativelanguage'))).toBe(true);
    expect(body.model).toMatchObject({ provider: 'gemini', providerName: 'Gemini', model: 'gemini-3.5-flash-lite', auto: true, tier: 'simples' });
    expect(body.model.note).toContain('Usei o Gemini');
    expect(body.model.note).toContain('tarefa simples');
    expect(body.model.note).toContain('usa o Claude');
    expect(body.changedData).toBe(true);

    // a conversa guarda qual IA respondeu
    const conv = (await t.req({ method: 'GET', url: `/api/ai/conversations/${body.conversationId}` })).json();
    expect(conv.messages[1].model).toMatchObject({ provider: 'gemini', model: 'gemini-3.5-flash-lite' });
    expect(conv.messages[1].model.note).toContain('Usei o Gemini');
  });

  it('pedido complexo vai ao Claude com tool use, sem temperature, e os blocos de pensamento voltam intactos', async () => {
    const thinking = { type: 'thinking', thinking: '', signature: 'sig-claude' };
    const planArgs = { title: 'JavaScript', durationValue: 1, durationUnit: 'months', weekdays: [1, 3, 5], startTime: '19:00', endTime: '20:00', topics: [{ title: 'Básico' }] };
    const { fn, calls } = hostFetch({
      anthropic: [
        { body: claudeMsg([thinking, { type: 'tool_use', id: 'toolu_1', name: 'preview_study_plan', input: planArgs }], 'tool_use') },
        { body: claudeMsg([{ type: 'text', text: 'Simulei o plano: 13 sessões, sem conflitos.' }]) },
      ],
    });
    t = await createTestApp({ fetch: fn });
    await connect('gemini', 'AIzaSy-test-key-1234');
    await connect('anthropic', 'sk-ant-test-key-9876');

    const body = (await t.req({ method: 'POST', url: '/api/ai/chat', payload: { message: 'Monte um plano de estudos de JavaScript por 1 mês, seg qua sex 19h' } })).json();
    expect(body.reply).toContain('Simulei o plano');
    expect(body.model).toMatchObject({ provider: 'anthropic', providerName: 'Claude', model: 'claude-opus-5-5', tier: 'complexo' });
    expect(body.model.note).toContain('planejamento');
    expect(body.model.note).toContain('usa o Gemini');

    expect(calls).toHaveLength(2);
    expect(calls[0]!.url).toBe('https://api.anthropic.com/v1/messages');
    expect(calls[0]!.headers.authorization).toBe('Bearer sk-ant-test-key-9876'); // o SDK 1.x envia a chave assim
    expect(calls[0]!.headers['anthropic-beta']).toContain('server-side-fallback-2026-07-01');
    const first = calls[0]!.body;
    expect(first).toMatchObject({ model: 'claude-opus-5-5', fallbacks: 'default', tool_choice: { type: 'auto' }, output_config: { effort: 'medium' } });
    expect(first.temperature).toBeUndefined();
    expect(first.system).toContain('2026-12-01');
    expect(first.tools.map((x: { name: string }) => x.name)).toContain('create_study_plan');
    expect(first.tools[0].input_schema.type).toBe('object');
    const second = calls[1]!.body.messages;
    expect(second[1]).toMatchObject({ role: 'assistant', content: [thinking, { type: 'tool_use', id: 'toolu_1' }] });
    expect(second[2].content[0]).toMatchObject({ type: 'tool_result', tool_use_id: 'toolu_1' });
    expect(JSON.parse(second[2].content[0].content)).toMatchObject({ sessions: expect.any(Number) });
  });

  it('"usa o Claude" troca a IA da conversa sem chamar modelo; o seletor da conversa vale nas próximas', async () => {
    const { fn, calls } = hostFetch({ anthropic: [{ body: claudeMsg([{ type: 'text', text: 'Você tem 0 eventos amanhã.' }]) }] });
    t = await createTestApp({ fetch: fn });
    await connect('gemini', 'AIzaSy-test-key-1234');
    await connect('anthropic', 'sk-ant-test-key-9876');

    const sw = (await t.req({ method: 'POST', url: '/api/ai/chat', payload: { message: 'muda pro Opus' } })).json();
    expect(calls).toHaveLength(0);
    expect(sw.reply).toContain('vou usar o Claude (claude-opus-5-5)');
    expect(sw.pin).toEqual({ provider: 'anthropic', model: 'claude-opus-5-5' });

    const next = (await t.req({ method: 'POST', url: '/api/ai/chat', payload: { message: 'o que tenho amanhã?', conversationId: sw.conversationId, provider: 'anthropic', model: 'claude-opus-5-5' } })).json();
    expect(calls[0]!.url).toContain('anthropic.com');
    expect(next.model).toMatchObject({ provider: 'anthropic', auto: false });
    expect(next.model.note).toContain('você escolheu');
  });

  it('IA pedida que não está conectada: avisa e não troca', async () => {
    const { fn } = hostFetch({});
    t = await createTestApp({ fetch: fn });
    await connect('gemini', 'AIzaSy-test-key-1234');
    const sw = (await t.req({ method: 'POST', url: '/api/ai/chat', payload: { message: 'usa o Claude' } })).json();
    expect(sw.reply).toContain('ainda não está conectado');
    expect(sw.pin).toBeNull();
  });

  it('só o Gemini conectado: pedido complexo usa o Gemini e explica', async () => {
    const { fn } = hostFetch({ gemini: [{ body: geminiText('Plano pronto.') }] });
    t = await createTestApp({ fetch: fn });
    await connect('gemini', 'AIzaSy-test-key-1234');
    const body = (await t.req({ method: 'POST', url: '/api/ai/chat', payload: { message: 'Monte um plano de estudos de Node.js' } })).json();
    expect(body.model.provider).toBe('gemini');
    expect(body.model.note).toContain('O Claude não está conectado');
  });

  it('Gemini fora do ar antes de qualquer ação: o automático refaz com o Claude e conta', async () => {
    const { fn, calls } = hostFetch({
      gemini: [{ status: 429, body: { error: { message: 'Quota exceeded' } } }],
      anthropic: [{ body: claudeMsg([{ type: 'text', text: 'Você não tem nada amanhã.' }]) }],
    });
    t = await createTestApp({ fetch: fn });
    await connect('gemini', 'AIzaSy-test-key-1234');
    await connect('anthropic', 'sk-ant-test-key-9876');
    const body = (await t.req({ method: 'POST', url: '/api/ai/chat', payload: { message: 'o que tenho amanhã?' } })).json();
    expect(calls.map((c) => (c.url.includes('anthropic') ? 'claude' : 'gemini'))).toEqual(['gemini', 'claude']);
    expect(body.reply).toContain('nada amanhã');
    expect(body.model.provider).toBe('anthropic');
    expect(body.model.note).toContain('O Gemini falhou');
    expect(body.model.note).toContain('Quota exceeded');
  });

  it('a primeira IA demora e falha depois do prazo do pedido: não começa a reserva (evita estourar os 60 s da Vercel)', async () => {
    const realNow = Date.now.bind(Date);
    let offset = 0;
    const { fn: base, calls } = hostFetch({
      gemini: [{ status: 429, body: { error: { message: 'Quota exceeded' } } }],
      anthropic: [{ body: claudeMsg([{ type: 'text', text: 'não deveria ser chamado' }]) }],
    });
    // a chamada ao Gemini "leva" 31 s
    const fn: FetchFn = async (input, init) => {
      const res = await base(input, init);
      if (String(input).includes('generativelanguage')) offset += 31_000;
      return res;
    };
    t = await createTestApp({ fetch: fn });
    await connect('gemini', 'AIzaSy-test-key-1234');
    await connect('anthropic', 'sk-ant-test-key-9876');
    vi.spyOn(Date, 'now').mockImplementation(() => realNow() + offset);

    const res = await t.req({ method: 'POST', url: '/api/ai/chat', payload: { message: 'o que tenho amanhã?' } });
    expect(res.statusCode, res.body).toBe(504);
    expect(res.json().error.message).toContain('Quota exceeded');
    expect(res.json().error.message).toContain('Não deu tempo de tentar outra IA');
    expect(calls.some((c) => c.url.includes('anthropic'))).toBe(false);
  });

  it('as duas IAs falham: o erro mostrado é o da primeira, citando o da reserva', async () => {
    const { fn } = hostFetch({
      gemini: [{ status: 429, body: { error: { message: 'Quota exceeded' } } }],
      anthropic: [{ status: 400, body: { type: 'error', error: { type: 'invalid_request_error', message: 'credit balance is too low' } } }],
    });
    t = await createTestApp({ fetch: fn });
    await connect('gemini', 'AIzaSy-test-key-1234');
    await connect('anthropic', 'sk-ant-test-key-9876');
    const res = await t.req({ method: 'POST', url: '/api/ai/chat', payload: { message: 'o que tenho amanhã?' } });
    const msg: string = res.json().error.message;
    expect(msg.indexOf('Quota exceeded')).toBeGreaterThanOrEqual(0);
    expect(msg).toContain('A reserva também falhou');
    expect(msg.indexOf('Quota exceeded')).toBeLessThan(msg.indexOf('credit balance is too low'));
  });

  it('"usa o Claude e ..." com o Claude desconectado: pergunta por qual IA, avisa que o Claude não está conectado e não fixa nada', async () => {
    const { fn, calls } = hostFetch({ gemini: [{ body: geminiText('Você não tem nada amanhã.') }] });
    t = await createTestApp({ fetch: fn });
    await connect('gemini', 'AIzaSy-test-key-1234');
    const body = (await t.req({ method: 'POST', url: '/api/ai/chat', payload: { message: 'usa o Claude e me diz o que tenho amanhã' } })).json();
    expect(calls).toHaveLength(0);
    expect(body.reply).toContain('não está conectado');
    expect(body.pin).toBeNull();
    expect(body.pinChanged).toBe(false);
  });

  it('pedido que cita uma IA não troca sozinho: pergunta por qual IA e, com a resposta, executa o pedido nela', async () => {
    const { fn, calls } = hostFetch({ anthropic: [{ body: claudeMsg([{ type: 'text', text: 'Para fazer isso online, siga estes passos…' }]) }] });
    t = await createTestApp({ fetch: fn });
    await connect('gemini', 'AIzaSy-test-key-1234');
    await connect('anthropic', 'sk-ant-test-key-9876');

    const ask = (await t.req({ method: 'POST', url: '/api/ai/chat', payload: { message: 'queria saber no Google como fazer a região online' } })).json();
    expect(calls).toHaveLength(0);
    expect(ask.reply).toContain('Você citou Google');
    expect(ask.reply).toContain('pelo Gemini');
    expect(ask.reply).toContain('pelo Claude');
    expect(ask.aiChoice.options.map((o: { label: string }) => o.label)).toEqual(['Gemini', 'Claude', 'Automático']);
    expect(ask.pin).toBeNull();
    expect(ask.pinChanged).toBe(false);

    const done = (await t.req({ method: 'POST', url: '/api/ai/chat', payload: { message: 'pelo Claude', conversationId: ask.conversationId } })).json();
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toContain('anthropic.com');
    const sent = calls[0]!.body.messages;
    expect(sent[sent.length - 1]).toMatchObject({ role: 'user', content: 'queria saber no Google como fazer a região online' });
    expect(done.reply).toContain('siga estes passos');
    expect(done.model).toMatchObject({ provider: 'anthropic', auto: false });
    expect(done.model.note).toContain('você escolheu esta IA para este pedido');
    expect(done.pin).toBeNull(); // vale para este pedido, não fixa a conversa
  });

  it('"no automático" como resposta usa a escolha pelo tipo do pedido', async () => {
    const { fn, calls } = hostFetch({ gemini: [{ body: geminiText('Amanhã você tem 1 evento.') }] });
    t = await createTestApp({ fetch: fn });
    await connect('gemini', 'AIzaSy-test-key-1234');
    await connect('anthropic', 'sk-ant-test-key-9876');
    const ask = (await t.req({ method: 'POST', url: '/api/ai/chat', payload: { message: 'o que tenho no Google Agenda amanhã?' } })).json();
    expect(ask.aiChoice).toBeTruthy();
    const done = (await t.req({ method: 'POST', url: '/api/ai/chat', payload: { message: 'no automático', conversationId: ask.conversationId } })).json();
    expect(calls[0]!.url).toContain('generativelanguage');
    expect(done.model).toMatchObject({ provider: 'gemini', auto: true, tier: 'simples' });
  });

  it('conversa já fixada na IA citada: não pergunta', async () => {
    const { fn, calls } = hostFetch({ gemini: [{ body: geminiText('Feito.') }] });
    t = await createTestApp({ fetch: fn });
    await connect('gemini', 'AIzaSy-test-key-1234');
    await connect('anthropic', 'sk-ant-test-key-9876');
    const body = (await t.req({ method: 'POST', url: '/api/ai/chat', payload: { message: 'cria no Google Agenda um evento amanhã às 9h', provider: 'gemini', model: 'gemini-3.5-flash-lite' } })).json();
    expect(calls).toHaveLength(1);
    expect(body.aiChoice).toBeNull();
  });

  it('IA fixa em Ajustes ignora o tipo do pedido; desconectar remove a conexão', async () => {
    const { fn, calls } = hostFetch({ anthropic: [{ body: claudeMsg([{ type: 'text', text: 'Feito.' }]) }] });
    t = await createTestApp({ fetch: fn });
    await connect('gemini', 'AIzaSy-test-key-1234');
    await connect('anthropic', 'sk-ant-test-key-9876');
    const s = (await t.req({ method: 'PUT', url: '/api/ai/settings', payload: { routing: 'anthropic' } })).json();
    expect(s).toMatchObject({ routing: 'anthropic', simpleProvider: 'gemini', complexProvider: 'anthropic' });
    expect(s.connections.find((c: { provider: string }) => c.provider === 'anthropic')).toMatchObject({ name: 'Claude', hasApiKey: true, apiKeyPreview: '••••9876', free: false });
    expect(JSON.stringify(s)).not.toContain('sk-ant');

    const body = (await t.req({ method: 'POST', url: '/api/ai/chat', payload: { message: 'cria um evento amanhã 9h' } })).json();
    expect(calls[0]!.url).toContain('anthropic.com');
    expect(body.model.note).toContain('IA fixa nos seus Ajustes');

    const after = (await t.req({ method: 'DELETE', url: '/api/ai/connections/anthropic' })).json();
    expect(after.connections.map((c: { provider: string }) => c.provider)).toEqual(['gemini']);
    expect((await t.req({ method: 'DELETE', url: '/api/ai/connections/xyz' })).statusCode).toBe(400);
  });

  it('erro do Claude vira 502 legível', async () => {
    const { fn } = hostFetch({ anthropic: [{ status: 401, body: { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } } }] });
    t = await createTestApp({ fetch: fn });
    await connect('anthropic', 'sk-ant-test-key-9876');
    const res = await t.req({ method: 'POST', url: '/api/ai/settings/test', payload: { provider: 'anthropic' } });
    expect(res.statusCode).toBe(502);
    expect(res.json().error.message).toContain('invalid x-api-key');
  });
});
