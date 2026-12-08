import { describe, expect, it } from 'vitest';
import { apportion, buildStudyPlan, studyPlanSchema } from '../src/modules/routine/planner.js';
import { expandOccurrences } from '../src/modules/routine/recurrence.js';

describe('expandOccurrences', () => {
  it('evento único só aparece no próprio dia', () => {
    const src = { date: '2026-12-02', recurrence: null };
    expect(expandOccurrences(src, '2026-12-01', '2026-12-07')).toEqual(['2026-12-02']);
    expect(expandOccurrences(src, '2026-12-03', '2026-12-07')).toEqual([]);
  });

  it('diário com intervalo, pulando direto para o range', () => {
    const src = { date: '2026-01-01', recurrence: { freq: 'daily' as const, interval: 3 } };
    expect(expandOccurrences(src, '2026-01-01', '2026-01-10')).toEqual(['2026-01-01', '2026-01-04', '2026-01-07', '2026-01-10']);
    // 01/01 → 30/11 são 333 dias (múltiplo de 3), então a próxima é 03/12
    expect(expandOccurrences(src, '2026-12-01', '2026-12-08')).toEqual(['2026-12-03', '2026-12-06']);
  });

  it('semanal em dias específicos, com exceções', () => {
    const src = {
      date: '2026-11-30', // segunda
      recurrence: { freq: 'weekly' as const, interval: 1, byWeekday: [1, 3, 5] },
      exceptions: ['2026-12-02'],
    };
    expect(expandOccurrences(src, '2026-11-30', '2026-12-06')).toEqual(['2026-11-30', '2026-12-04']);
  });

  it('semanal quinzenal respeita a semana âncora', () => {
    const src = { date: '2026-12-01', recurrence: { freq: 'weekly' as const, interval: 2, byWeekday: [2] } };
    expect(expandOccurrences(src, '2026-12-01', '2026-12-31')).toEqual(['2026-12-01', '2026-12-15', '2026-12-29']);
  });

  it('respeita until e count (exceções ainda contam para count)', () => {
    const until = { date: '2026-12-01', recurrence: { freq: 'daily' as const, interval: 1, until: '2026-12-03' } };
    expect(expandOccurrences(until, '2026-11-01', '2026-12-31')).toHaveLength(3);
    const count = {
      date: '2026-12-01',
      recurrence: { freq: 'daily' as const, interval: 1, count: 3 },
      exceptions: ['2026-12-02'],
    };
    expect(expandOccurrences(count, '2026-11-01', '2026-12-31')).toEqual(['2026-12-01', '2026-12-03']);
  });

  it('mensal pula meses sem o dia', () => {
    const src = { date: '2026-01-31', recurrence: { freq: 'monthly' as const, interval: 1 } };
    expect(expandOccurrences(src, '2026-01-01', '2026-05-31')).toEqual(['2026-01-31', '2026-03-31', '2026-05-31']);
  });
});

describe('apportion', () => {
  it('distribui proporcionalmente somando o total com mínimo 1', () => {
    const r = apportion([1, 1, 2], 10);
    expect(r.reduce((a, b) => a + b, 0)).toBe(10);
    expect(r[2]).toBeGreaterThan(r[0]!);
    expect(apportion([100, 1], 2)).toEqual([1, 1]);
  });
});

describe('buildStudyPlan', () => {
  const base = studyPlanSchema.parse({
    title: 'Programação',
    duration: { value: 3, unit: 'months' },
    startDate: '2026-12-01',
    weekdays: [1, 2, 3, 4, 5],
    startTime: '19:00',
    endTime: '21:00',
  });

  it('sem tópicos vira recorrência semanal', () => {
    const r = buildStudyPlan(base, '2026-12-01');
    expect(r.recurring).toBe(true);
    expect(r.endDate).toBe('2027-02-28');
    expect(r.sessions.every((s) => ![0, 6].includes(new Date(`${s.date}T00:00:00Z`).getUTCDay()))).toBe(true);
    expect(r.totalHours).toBe(r.slots * 2);
  });

  it('distribui tópicos do roadmap em ordem por todas as sessões', () => {
    const r = buildStudyPlan(
      { ...base, topics: [{ title: 'HTML/CSS' }, { title: 'JavaScript', hours: 3 }, { title: 'React', hours: 2 }] },
      '2026-12-01',
    );
    expect(r.recurring).toBe(false);
    expect(r.sessions).toHaveLength(r.slots);
    const titles = r.sessions.map((s) => s.title);
    const firstJs = titles.findIndex((t) => t.startsWith('JavaScript'));
    const firstReact = titles.findIndex((t) => t.startsWith('React'));
    expect(titles[0]).toMatch(/^HTML\/CSS/);
    expect(firstJs).toBeLessThan(firstReact);
    const js = titles.filter((t) => t.startsWith('JavaScript')).length;
    const html = titles.filter((t) => t.startsWith('HTML')).length;
    expect(js).toBeGreaterThan(html);
  });

  it('intercala revisões a cada N sessões', () => {
    const r = buildStudyPlan({ ...base, topics: [{ title: 'A' }, { title: 'B' }], reviewEvery: 4 }, '2026-12-01');
    expect(r.sessions[4]!.type).toBe('review');
    expect(r.sessions[4]!.title).toContain('A');
    expect(r.sessions.filter((s) => s.type === 'review')).toHaveLength(Math.floor(r.slots / 5));
  });

  it('sessões pedidas a menos viram prática livre; tópicos demais são agrupados', () => {
    const few = buildStudyPlan(
      { ...base, duration: { value: 1, unit: 'weeks' }, topics: [{ title: 'A', sessions: 2 }, { title: 'B', sessions: 1 }] },
      '2026-12-01',
    );
    expect(few.sessions.map((s) => s.type)).toEqual(['content', 'content', 'content', 'practice', 'practice']);

    const many = buildStudyPlan(
      { ...base, duration: { value: 2, unit: 'days' }, topics: ['A', 'B', 'C', 'D'].map((title) => ({ title })) },
      '2026-12-01',
    );
    expect(many.sessions).toHaveLength(2);
    expect(many.sessions[0]!.title).toBe('A + B');
    expect(many.warnings[0]).toMatch(/agrupados/);
  });

  it('pula datas e avisa quando não há dias disponíveis', () => {
    const r = buildStudyPlan({ ...base, duration: { value: 1, unit: 'days' }, startDate: '2026-12-05' }, '2026-12-01');
    expect(r.sessions).toHaveLength(0);
    expect(r.warnings[0]).toMatch(/Nenhum dia/);
  });
});
