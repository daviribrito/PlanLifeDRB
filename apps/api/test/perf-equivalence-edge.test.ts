/**
 * QA: casos de borda direcionados (complementam perf-equivalence.test.ts, que é aleatório).
 * Compara a implementação atual com o oráculo congelado em test/legacy/oracle.ts.
 */
import { describe, expect, it } from 'vitest';
import * as dates from '../src/lib/dates.js';
import { computeStats, type HabitSchedule } from '../src/modules/habits/habit-stats.js';
import { expandOccurrences, type Recurrence } from '../src/modules/routine/recurrence.js';
import { buildStudyPlan, studyPlanSchema } from '../src/modules/routine/planner.js';
import { VaultSessionStore } from '../src/modules/vault/vault-session.js';
import * as legacy from './legacy/oracle.js';
import { FakeClock } from './helpers.js';

const both = (src: Parameters<typeof expandOccurrences>[0], from: string, to: string) => {
  const a = expandOccurrences(src, from, to);
  const b = legacy.expandOccurrences(src, from, to);
  expect(a, JSON.stringify({ src, from, to })).toEqual(b);
  return a;
};

describe('recorrência mensal: dia 29/30/31, bissexto e virada de ano', () => {
  const starts = ['2024-01-31', '2024-01-30', '2024-01-29', '2023-01-29', '2024-02-29', '2023-12-31', '2024-03-31', '2025-08-31'];
  for (const start of starts) {
    it(`start ${start}`, () => {
      for (const interval of [1, 2, 3, 5, 12]) {
        for (const extra of [{}, { count: 1 }, { count: 7 }, { until: '2026-02-28' }, { until: '2025-12-31' }] as const) {
          const r: Recurrence = { freq: 'monthly', interval, ...extra };
          both({ date: start, recurrence: r }, '2023-01-01', '2028-12-31');
          both({ date: start, recurrence: r, exceptions: [start, dates.addMonths(start, interval)] }, '2024-02-01', '2027-03-31');
        }
      }
    });
  }

  it('dia 31 pula meses curtos e só acontece em meses com 31 dias', () => {
    const out = both({ date: '2026-01-31', recurrence: { freq: 'monthly', interval: 1 } }, '2026-01-01', '2026-12-31');
    expect(out).toEqual(['2026-01-31', '2026-03-31', '2026-05-31', '2026-07-31', '2026-08-31', '2026-10-31', '2026-12-31']);
  });

  it('29/02 só em anos bissextos (interval 12)', () => {
    const out = both({ date: '2024-02-29', recurrence: { freq: 'monthly', interval: 12 } }, '2024-01-01', '2040-12-31');
    expect(out).toEqual(['2024-02-29', '2028-02-29', '2032-02-29', '2036-02-29', '2040-02-29']);
  });
});

describe('recorrência semanal: início em qualquer dia, byWeekday antes do início, interval>1, count, exceções', () => {
  it('todas as combinações início × byWeekday × interval', () => {
    const base = '2026-12-27'; // domingo, perto da virada de ano
    for (let off = 0; off < 7; off++) {
      const start = legacy.addDays(base, off);
      for (const interval of [1, 2, 3]) {
        for (const byWeekday of [[0], [1], [6], [0, 6], [1, 3, 5], [0, 1, 2, 3, 4, 5, 6]]) {
          for (const extra of [{}, { count: 5 }, { until: '2027-02-14' }] as const) {
            const r: Recurrence = { freq: 'weekly', interval, byWeekday, ...extra };
            for (const [from, to] of [
              ['2026-12-01', '2027-03-31'],
              ['2027-01-04', '2027-01-10'],
              ['2027-01-10', '2027-01-11'], // domingo/segunda na fronteira da semana
              ['2027-02-01', '2027-06-30'],
            ] as const) {
              both({ date: start, recurrence: r, exceptions: ['2027-01-03', '2027-01-04'] }, from, to);
            }
          }
        }
      }
    }
  });

  it('virada de 2023→2024 e bissexto: 2024-02-29', () => {
    both({ date: '2023-12-29', recurrence: { freq: 'weekly', interval: 1, byWeekday: [0, 1, 4] } }, '2023-12-25', '2024-03-10');
    both({ date: '2024-02-26', recurrence: { freq: 'daily', interval: 1, count: 6 } }, '2024-02-25', '2024-03-05');
    both({ date: '2024-02-29', recurrence: { freq: 'daily', interval: 365 } }, '2024-01-01', '2036-12-31');
  });

  it('until anterior ao início, until == início, count=1, from > to, janela de 1 dia', () => {
    both({ date: '2026-06-10', recurrence: { freq: 'weekly', interval: 1, until: '2026-06-09' } }, '2026-01-01', '2026-12-31');
    both({ date: '2026-06-10', recurrence: { freq: 'weekly', interval: 1, until: '2026-06-10' } }, '2026-01-01', '2026-12-31');
    both({ date: '2026-06-10', recurrence: { freq: 'monthly', interval: 1, count: 1 } }, '2026-01-01', '2026-12-31');
    both({ date: '2026-06-10', recurrence: { freq: 'daily', interval: 1 } }, '2026-06-12', '2026-06-11');
    both({ date: '2026-06-10', recurrence: { freq: 'daily', interval: 1 } }, '2026-06-10', '2026-06-10');
  });

  it('exceção conta para o count (EXDATE)', () => {
    const out = both(
      { date: '2026-01-05', recurrence: { freq: 'daily', interval: 1, count: 3 }, exceptions: ['2026-01-06'] },
      '2026-01-01',
      '2026-01-31',
    );
    expect(out).toEqual(['2026-01-05', '2026-01-07']);
  });
});

describe('fuso horário (America/Sao_Paulo) e DST histórico', () => {
  it('localNow igual ao oráculo em torno das viradas de horário de verão e de dia', () => {
    const instants = [
      '2018-11-04T02:59:00Z', '2018-11-04T03:00:00Z', '2018-11-04T03:01:00Z', // início do DST 2018 (00:00 -> 01:00)
      '2019-02-17T01:59:00Z', '2019-02-17T02:00:00Z', '2019-02-17T02:01:00Z', // fim do DST
      '2026-12-31T23:59:00Z', '2027-01-01T02:59:00Z', '2027-01-01T03:00:00Z', // virada de ano local
      '2028-02-29T02:59:00Z', '2028-02-29T03:00:00Z', '2028-03-01T02:59:00Z', '2028-03-01T03:00:00Z', // bissexto
    ];
    for (const iso of instants) {
      for (const tz of ['America/Sao_Paulo', 'UTC', 'Pacific/Auckland', 'Asia/Kolkata']) {
        expect(dates.localNow(new Date(iso), tz), `${iso} ${tz}`).toEqual(legacy.localNow(new Date(iso), tz));
      }
    }
    // meia-noite local nunca vira "24:00"
    expect(dates.localNow(new Date('2026-12-01T03:00:00Z'), 'America/Sao_Paulo')).toMatchObject({ date: '2026-12-01', time: '00:00' });
  });

  it('o cache de formatters não vaza entre fusos nem depois de estourar o teto (64)', () => {
    const zones = Intl.supportedValuesOf('timeZone').slice(0, 140);
    const instant = new Date('2026-12-01T12:34:00Z');
    for (const tz of [...zones, ...zones.slice(0, 10)]) {
      expect(dates.localNow(instant, tz)).toEqual(legacy.localNow(instant, tz));
    }
  });
});

describe('habit-stats: bordas', () => {
  const mk = (over: Partial<HabitSchedule>): HabitSchedule => ({ frequencyType: 'daily', weekdays: null, timesPerWeek: null, startDate: '2026-01-01', ...over });
  const both2 = (h: HabitSchedule, done: string[], today: string) => {
    const set = new Set(done);
    expect(computeStats(h, set, today), JSON.stringify({ h, today })).toEqual(legacy.computeStats(h, set, today));
  };

  it('virada de ano, 29/02, hoje antes do início, check-ins futuros e strings inválidas no conjunto', () => {
    const days = (from: string, n: number) => Array.from({ length: n }, (_, i) => legacy.addDays(from, i));
    for (const type of ['daily', 'weekdays', 'times_per_week'] as const) {
      const h = mk({ frequencyType: type, weekdays: type === 'weekdays' ? [1, 3, 5] : null, timesPerWeek: type === 'times_per_week' ? 3 : null, startDate: '2023-12-20' });
      for (const today of ['2023-12-19', '2023-12-20', '2023-12-31', '2024-01-01', '2024-02-29', '2024-03-01', '2024-12-31', '2025-01-01']) {
        both2(h, days('2023-12-18', 120), today);
        both2(h, [...days('2023-12-18', 20), 'lixo', '2024-13-40', '2024-02-30', ''], today);
        both2(h, [], today);
      }
    }
  });

  it('weekdays com weekdays nulo e times_per_week com timesPerWeek nulo', () => {
    both2(mk({ frequencyType: 'weekdays', weekdays: null }), ['2026-12-01'], '2026-12-01');
    both2(mk({ frequencyType: 'weekdays', weekdays: [] }), ['2026-12-01'], '2026-12-01');
    both2(mk({ frequencyType: 'times_per_week', timesPerWeek: null }), ['2026-12-01', '2026-12-02'], '2026-12-02');
  });
});

describe('planner: slots', () => {
  it('período de 1 dia, 730 meses-ish e skipDates fora do período', () => {
    for (const [startDate, endDate] of [['2026-12-01', '2026-12-01'], ['2024-02-28', '2024-03-01'], ['2026-12-28', '2027-01-04']] as const) {
      const wd = [0, 1, 2, 3, 4, 5, 6];
      const input = studyPlanSchema.parse({ title: 'X', startDate, endDate, weekdays: wd, skipDates: ['2020-01-01', '2026-12-29'], startTime: '08:00', endTime: '09:00' });
      const r = buildStudyPlan(input, startDate);
      expect(r.sessions.map((s) => s.date)).toEqual(legacy.plannerSlots(startDate, endDate, wd, ['2020-01-01', '2026-12-29']));
    }
    const big = studyPlanSchema.parse({ title: 'X', startDate: '2026-01-01', duration: { value: 730, unit: 'months' }, weekdays: [1], startTime: '08:00', endTime: '09:00' });
    const r = buildStudyPlan(big, '2026-01-01');
    expect(r.sessions.map((s) => s.date)).toEqual(legacy.plannerSlots(r.startDate, r.endDate, [1], []));
  });
});

/** Resultado ou mensagem de erro — para comparar "lança/não lança" e a saída com o oráculo. */
const outcome = <T>(fn: () => T): { ok: T } | { error: string } => {
  try {
    return { ok: fn() };
  } catch (e) {
    return { error: (e as Error).message };
  }
};

describe('datas corrompidas (JSON no banco) — BUG-QA-A1', () => {
  const badUntils = ['', 'abc', '1', '2026-13-40', '2026-02-30', '2026-04-31', '2026-06-00', '2026-6-15', '2026-06-15x', '9999-99-99', '2027-02-29', '2025-12-32'];
  const ranges = [
    ['2026-01-01', '2026-12-31'],
    ['2026-02-01', '2026-03-15'],
    ['2026-06-01', '2026-06-30'],
    ['2025-01-01', '2028-12-31'],
  ] as const;

  it('until inválido: weekly/daily/monthly se comportam como o oráculo (mesma saída, sem lançar)', () => {
    for (const until of badUntils) {
      for (const freq of ['daily', 'weekly', 'monthly'] as const) {
        for (const interval of [1, 2, 3]) {
          for (const byWeekday of freq === 'weekly' ? [undefined, [1, 3, 5], [0, 6]] : [undefined]) {
            for (const date of ['2026-01-05', '2026-01-31', '2025-11-30']) {
              const src = { date, recurrence: { freq, interval, byWeekday, until } as Recurrence };
              for (const [from, to] of ranges) {
                const a = outcome(() => expandOccurrences(src, from, to));
                const b = outcome(() => legacy.expandOccurrences(src, from, to));
                expect(a, JSON.stringify({ src, from, to })).toEqual(b);
                expect('error' in a, JSON.stringify({ src, from, to })).toBe(false);
              }
            }
          }
        }
      }
    }
  });

  it('startDate de hábito inválido: lança onde o oráculo lançava, devolve o mesmo onde ele não lançava', () => {
    const badStarts = ['', 'abc', '1', '2026-02-30', '2026-13-40', '2026-12-03x', '2026-12-0', '2026-11-31', '2027-02-29', '9999-99-99'];
    for (const startDate of badStarts) {
      for (const type of ['daily', 'weekdays', 'times_per_week'] as const) {
        const h: HabitSchedule = { frequencyType: type, weekdays: type === 'weekdays' ? [1, 3, 5] : null, timesPerWeek: type === 'times_per_week' ? 2 : null, startDate };
        for (const today of ['2026-12-01', '2026-11-30', '2026-12-06']) {
          const done = new Set(['2026-11-28', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-04']);
          const a = outcome(() => computeStats(h, done, today));
          const b = outcome(() => legacy.computeStats(h, done, today));
          expect(a, JSON.stringify({ h, today })).toEqual(b);
        }
      }
    }
  });
});

describe('VaultSessionStore: bordas', () => {
  const TTL = 60_000;
  it('expiresAt de sessão expirada mas ainda não varrida', () => {
    const clock = new FakeClock(new Date('2026-12-01T12:00:00Z'));
    const store = new VaultSessionStore(clock, TTL);
    const { token } = store.create('u1', Buffer.alloc(32, 1));
    clock.advance(TTL + 1);
    // Sem touch/create desde a expiração, expiresAt ainda devolve o instante já vencido (BUG-QA-A2, baixa).
    // O handoff dizia "devolve null"; só é null depois de um touch() ou de um create() varrer a sessão.
    expect(store.expiresAt(token)).toBe('2026-12-01T12:01:00.000Z');
    expect(store.touch('u1', token)).toBeNull();
    expect(store.expiresAt(token)).toBeNull();
  });

  it('expira exatamente em ttl (<=) de forma consistente entre touch e isUnlocked', () => {
    const clock = new FakeClock(new Date('2026-12-01T12:00:00Z'));
    const store = new VaultSessionStore(clock, TTL);
    const { token } = store.create('u1', Buffer.alloc(32, 1));
    clock.advance(TTL);
    expect(store.isUnlocked('u1')).toBe(false);
    expect(store.touch('u1', token)).toBeNull();
  });

  it('revoke/revokeUser zeram a DEK', () => {
    const clock = new FakeClock(new Date('2026-12-01T12:00:00Z'));
    const store = new VaultSessionStore(clock, TTL);
    const a = Buffer.alloc(32, 9);
    const t = store.create('u1', a);
    store.revoke(t.token);
    expect(a.every((x) => x === 0)).toBe(true);
    const b = Buffer.alloc(32, 9);
    store.create('u2', b);
    store.revokeUser('u2');
    expect(b.every((x) => x === 0)).toBe(true);
    expect(store.size).toBe(0);
  });
});
