import { afterEach, describe, expect, it } from 'vitest';
import type { FetchFn } from '../src/context.js';
import { AppError } from '../src/lib/errors.js';
import { extractJson, parseGrading, parseQuiz, scoreQuiz, sessionTopic, type QuizResultItem } from '../src/modules/ai/study-quiz.js';
import { createTestApp, type TestApp } from './helpers.js';

let t: TestApp;
afterEach(async () => t?.close());

/** fetch falso: responde em sequência e registra o corpo das requisições. */
function scriptedFetch(responses: { status?: number; body: unknown }[]) {
  const calls: { url: string; body: any }[] = [];
  const fn: FetchFn = async (input, init) => {
    calls.push({ url: String(input instanceof Request ? input.url : input), body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const next = responses.shift();
    if (!next) throw new Error('Sem mais respostas roteirizadas');
    return new Response(JSON.stringify(next.body), { status: next.status ?? 200, headers: { 'content-type': 'application/json' } });
  };
  return { fn, calls };
}

const geminiText = (text: string) => ({ candidates: [{ content: { role: 'model', parts: [{ text }] } }] });

const quizJson = (perLevel = 5) =>
  JSON.stringify({
    questions: (['facil', 'media', 'dificil'] as const).flatMap((level) =>
      Array.from({ length: perLevel }, (_, i) => ({ level, question: `Pergunta ${level} ${i + 1} sobre SQL Server?`, answerKey: `Gabarito ${level} ${i + 1}` })),
    ),
  });

const results = (verdicts: string): QuizResultItem[] =>
  [...verdicts].map((v, i) => ({
    id: i + 1,
    level: i < 5 ? 'facil' : i < 10 ? 'media' : 'dificil',
    verdict: v === 'c' ? 'certa' : v === 'p' ? 'parcial' : 'errada',
    feedback: '',
  }));

describe('quiz de estudo: leitura da IA e nota', () => {
  it('lê o JSON mesmo com bloco de código e texto em volta', () => {
    expect(extractJson('Claro!\n```json\n{"a":1}\n```\nBons estudos')).toEqual({ a: 1 });
    expect(() => extractJson('sem json aqui')).toThrow(AppError);
  });

  it('ordena por nível, aceita "fácil"/"difícil"/gabarito e corta no limite por nível', () => {
    const text = JSON.stringify({
      questions: [
        { level: 'difícil', question: 'Por que usar índice cluster?', gabarito: 'Ordem física' },
        { level: 'Fácil', question: 'O que é uma tabela?', answerKey: 'Conjunto de linhas' },
        { level: 'media', question: 'Como filtrar por data?', answerKey: 'WHERE' },
        { level: 'facil', question: 'O que é uma coluna?', answerKey: 'Atributo' },
        { level: 'nivel-estranho', question: 'Ignorada?', answerKey: 'x' },
      ],
    });
    const qs = parseQuiz(text, 1);
    expect(qs.map((q) => [q.id, q.level, q.question])).toEqual([
      [1, 'facil', 'O que é uma tabela?'],
      [2, 'media', 'Como filtrar por data?'],
      [3, 'dificil', 'Por que usar índice cluster?'],
    ]);
    expect(qs[2]!.answerKey).toBe('Ordem física');
  });

  it('sem um dos níveis, o quiz é recusado (a regra de aprovação precisa das difíceis)', () => {
    const text = JSON.stringify({ questions: [{ level: 'facil', question: 'O que é SQL?', answerKey: 'Linguagem' }] });
    expect(() => parseQuiz(text, 5)).toThrow(/formato esperado/);
  });

  it('correção: pergunta esquecida pela IA conta como errada', () => {
    const asked = [
      { id: 1, level: 'facil' as const },
      { id: 2, level: 'dificil' as const },
    ];
    const r = parseGrading('{"results":[{"id":1,"verdict":"Correta","feedback":"Isso."}],"summary":"Revise índices."}', asked);
    expect(r.results).toEqual([
      { id: 1, level: 'facil', verdict: 'certa', feedback: 'Isso.' },
      { id: 2, level: 'dificil', verdict: 'errada', feedback: expect.stringMatching(/não corrigiu/) },
    ]);
    expect(r.summary).toBe('Revise índices.');
  });

  it('aprova com 11 de 15 e 3 das 5 difíceis; parcial vale meia', () => {
    // 11 certas, mas só 2 difíceis certas → não passa
    expect(scoreQuiz(results('ccccc' + 'cccc' + 'e' + 'cceee')).approved).toBe(false);
    // 11 certas com 3 difíceis → passa
    const ok = scoreQuiz(results('ccccc' + 'ccc' + 'ee' + 'ccce' + 'e'));
    expect(ok).toMatchObject({ score: 11, total: 15, hardScore: 3, hardTotal: 5, passScore: 11, passHard: 3, approved: true, review: [9, 10, 14, 15] });
    // parciais somam meia: 10 certas + 2 parciais = 11; difíceis 2 certas + 2 parciais = 3
    const half = scoreQuiz(results('ccccc' + 'ccc' + 'ee' + 'ccppe'));
    expect(half).toMatchObject({ score: 11, hardScore: 3, approved: true });
    // proporcional em quiz menor: 3 perguntas (1 por nível) pedem 3 de 3 e a difícil
    expect(scoreQuiz([{ id: 1, level: 'facil', verdict: 'certa', feedback: '' }, { id: 2, level: 'media', verdict: 'certa', feedback: '' }, { id: 3, level: 'dificil', verdict: 'parcial', feedback: '' }])).toMatchObject({
      passScore: 3,
      passHard: 1,
      approved: false,
    });
  });

  it('tema da sessão sem o "(2/3)"', () => {
    expect(sessionTopic('Servidor SQL (2/3)')).toBe('Servidor SQL');
    expect(sessionTopic('Revisão: SQL, Redes')).toBe('Revisão: SQL, Redes');
  });
});

async function studySession() {
  const plan = {
    title: 'Banco de dados',
    startDate: '2026-12-01',
    duration: { value: 1, unit: 'weeks' },
    weekdays: [1, 2, 3, 4, 5],
    startTime: '07:00',
    endTime: '08:00',
    topics: [{ title: 'Servidor SQL', sessions: 2 }, { title: 'Índices', sessions: 1 }],
  };
  const res = await t.req({ method: 'POST', url: '/api/routine/plans/study', payload: plan });
  expect(res.statusCode, res.body).toBe(201);
  const day = (await t.req({ method: 'GET', url: '/api/routine/day?date=2026-12-01' })).json();
  const occ = day.occurrences.find((o: { kind: string }) => o.kind === 'study');
  expect(occ.title).toBe('Servidor SQL (1/2)');
  return occ as { eventId: string; date: string; planId: string };
}

async function connectGemini() {
  const res = await t.req({ method: 'PUT', url: '/api/ai/settings', payload: { provider: 'gemini', apiKey: 'AIzaSy-test-key-1234', routing: 'gemini' } });
  expect(res.statusCode, res.body).toBe(200);
}

describe('quiz de estudo: rotas', () => {
  it('gera 15 perguntas do tema do dia, sem ferramentas, e corrige com nota calculada pela API', async () => {
    const answersGrade = JSON.stringify({
      results: Array.from({ length: 14 }, (_, i) => ({ id: i + 1, verdict: i === 3 ? 'parcial' : 'certa', feedback: 'ok' })),
      summary: 'Revise a diferença entre índice cluster e não cluster.',
    });
    const { fn, calls } = scriptedFetch([{ body: geminiText('```json\n' + quizJson() + '\n```') }, { body: geminiText(answersGrade) }]);
    t = await createTestApp({ fetch: fn });
    await connectGemini();
    const occ = await studySession();

    const res = await t.req({ method: 'POST', url: '/api/ai/study-quiz', payload: { eventId: occ.eventId, date: occ.date } });
    expect(res.statusCode, res.body).toBe(200);
    const quiz = res.json();
    expect(quiz).toMatchObject({ topic: 'Servidor SQL', plan: 'Banco de dados', model: { provider: 'gemini' } });
    expect(quiz.questions).toHaveLength(15);
    expect(quiz.questions.map((q: { level: string }) => q.level)).toEqual([...Array(5).fill('facil'), ...Array(5).fill('media'), ...Array(5).fill('dificil')]);
    // pedido ao Gemini: só texto, com o tema e o plano no prompt
    expect(calls[0]!.body.tools).toBeUndefined();
    const prompt = JSON.stringify(calls[0]!.body.contents);
    expect(prompt).toContain('Servidor SQL');
    expect(prompt).toContain('Banco de dados');

    // a última difícil fica em branco: vira errada sem ir para a IA
    const questions = quiz.questions.map((q: { id: number }) => ({ ...q, answer: q.id === 15 ? '' : `resposta ${q.id}` }));
    const g = await t.req({ method: 'POST', url: '/api/ai/study-quiz/grade', payload: { eventId: occ.eventId, date: occ.date, topic: quiz.topic, questions } });
    expect(g.statusCode, g.body).toBe(200);
    expect(JSON.stringify(calls[1]!.body.contents)).not.toContain('Pergunta dificil 5');
    const graded = g.json();
    expect(graded).toMatchObject({ score: 13.5, total: 15, hardScore: 4, hardTotal: 5, approved: true, review: [4, 15], summary: expect.stringContaining('índice') });
    expect(graded.results[14]).toMatchObject({ id: 15, verdict: 'errada', feedback: 'Sem resposta.' });

    // nada foi gravado: nenhuma conversa do assistente nasceu do quiz
    expect((await t.req({ method: 'GET', url: '/api/ai/conversations' })).json()).toEqual([]);
  });

  it('tudo em branco: corrige sem chamar a IA', async () => {
    const { fn, calls } = scriptedFetch([]);
    t = await createTestApp({ fetch: fn });
    await connectGemini();
    const occ = await studySession();
    const questions = [
      { id: 1, level: 'facil', question: 'O que é SQL?', answerKey: 'Linguagem de consulta', answer: '  ' },
      { id: 2, level: 'dificil', question: 'Por que normalizar?', answerKey: 'Evitar redundância' },
    ];
    const g = await t.req({ method: 'POST', url: '/api/ai/study-quiz/grade', payload: { eventId: occ.eventId, date: occ.date, topic: 'SQL', questions } });
    expect(g.statusCode, g.body).toBe(200);
    expect(g.json()).toMatchObject({ score: 0, approved: false, review: [1, 2], model: null });
    expect(calls).toHaveLength(0);
  });

  it('resposta fora do formato vira erro legível; sem IA conectada pede para configurar', async () => {
    const { fn } = scriptedFetch([{ body: geminiText('Desculpe, não consigo.') }]);
    t = await createTestApp({ fetch: fn });
    const occ = await studySession();
    const none = await t.req({ method: 'POST', url: '/api/ai/study-quiz', payload: { eventId: occ.eventId, date: occ.date } });
    expect(none.statusCode).toBe(412);
    expect(none.json().error.code).toBe('AI_NOT_CONFIGURED');

    await connectGemini();
    const bad = await t.req({ method: 'POST', url: '/api/ai/study-quiz', payload: { eventId: occ.eventId, date: occ.date } });
    expect(bad.statusCode).toBe(502);
    expect(bad.json().error.message).toMatch(/formato esperado/);
  });

  it('só vale para sessão de estudo que existe naquela data', async () => {
    const { fn } = scriptedFetch([]);
    t = await createTestApp({ fetch: fn });
    await connectGemini();
    const ev = (await t.req({ method: 'POST', url: '/api/routine/events', payload: { title: 'Dentista', date: '2026-12-01', startTime: '10:00', endTime: '11:00' } })).json();
    const notStudy = await t.req({ method: 'POST', url: '/api/ai/study-quiz', payload: { eventId: ev.id, date: '2026-12-01' } });
    expect(notStudy.statusCode).toBe(400);
    const occ = await studySession();
    const wrongDay = await t.req({ method: 'POST', url: '/api/ai/study-quiz', payload: { eventId: occ.eventId, date: '2026-12-02' } });
    expect(wrongDay.statusCode).toBe(404);
    const invalid = await t.req({ method: 'POST', url: '/api/ai/study-quiz', payload: { eventId: 'x', date: '2026-12-01' } });
    expect(invalid.statusCode).toBe(400);
  });
});

describe('rotina: passar a sessão para amanhã', () => {
  it('sessão avulsa do plano vai para o dia seguinte e o resto do plano não muda', async () => {
    t = await createTestApp();
    const occ = await studySession();
    const before = (await t.req({ method: 'GET', url: `/api/routine/plans/${occ.planId}` })).json();

    const res = await t.req({ method: 'POST', url: `/api/routine/events/${occ.eventId}/occurrences/${occ.date}/postpone`, payload: {} });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({ eventId: occ.eventId, date: '2026-12-02', title: 'Servidor SQL (1/2)', completed: false, planId: occ.planId });

    const tomorrow = (await t.req({ method: 'GET', url: '/api/routine/day?date=2026-12-02' })).json();
    expect(tomorrow.occurrences.map((o: { title: string }) => o.title).sort()).toEqual(['Servidor SQL (1/2)', 'Servidor SQL (2/2)']);
    const after = (await t.req({ method: 'GET', url: `/api/routine/plans/${occ.planId}` })).json();
    expect(after.stats.totalSessions).toBe(before.stats.totalSessions);
  });

  it('em série, só a ocorrência muda; sessão atrasada vai para amanhã a partir de hoje', async () => {
    t = await createTestApp();
    const ev = (
      await t.req({ method: 'POST', url: '/api/routine/events', payload: { title: 'Estudar SQL', kind: 'study', date: '2026-11-25', startTime: '07:00', endTime: '08:00', recurrence: { freq: 'weekly', interval: 1, byWeekday: [3] } } })
    ).json();
    // 25/11 (quarta passada, atrasada) → amanhã de hoje (01/12) = 02/12
    const res = await t.req({ method: 'POST', url: `/api/routine/events/${ev.id}/occurrences/2026-11-25/postpone` });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({ date: '2026-12-02', recurring: false });
    expect(res.json().eventId).not.toBe(ev.id);
    const series = (await t.req({ method: 'GET', url: `/api/routine/events/${ev.id}` })).json();
    expect(series.exceptions).toContain('2026-11-25');
    // data escolhida
    const picked = await t.req({ method: 'POST', url: `/api/routine/events/${ev.id}/occurrences/2026-12-09/postpone`, payload: { to: '2026-12-11' } });
    expect(picked.json()).toMatchObject({ date: '2026-12-11' });
  });

  it('sessão concluída ou data inválida não muda', async () => {
    t = await createTestApp();
    const occ = await studySession();
    const same = await t.req({ method: 'POST', url: `/api/routine/events/${occ.eventId}/occurrences/2026-12-01/postpone`, payload: { to: '2026-12-01' } });
    expect(same.statusCode).toBe(400);
    const bad = await t.req({ method: 'POST', url: `/api/routine/events/${occ.eventId}/occurrences/2026-12-01/postpone`, payload: { to: 'amanhã' } });
    expect(bad.statusCode).toBe(400);
    await t.req({ method: 'POST', url: `/api/routine/events/${occ.eventId}/occurrences/${occ.date}/complete` });
    const done = await t.req({ method: 'POST', url: `/api/routine/events/${occ.eventId}/occurrences/${occ.date}/postpone` });
    expect(done.statusCode).toBe(400);
    expect(done.json().error.message).toMatch(/concluída/);
  });
});
