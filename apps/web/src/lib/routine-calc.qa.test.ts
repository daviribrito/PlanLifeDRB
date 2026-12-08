import { describe, expect, it } from 'vitest';
import { gridNeighbor, layoutDay, liveStatus, periodSummary, periodTitle, stepCursor, weekStartOf } from './routine-calc';

/** Dados conhecidos conferidos na interface pelo QA (semana de seg 30/11/2026 a dom 06/12/2026). */
describe('QA etapa 2: dados conhecidos', () => {
  const occ = (kind: string, startTime: string | null, endTime: string | null, extra: object = {}) => ({ kind, startTime, endTime, allDay: startTime === null, ...extra });

  it('resumo da semana: 8 itens, 6 h 30 planejadas, 1/3 concluídos (fim ausente = +30 min, dia inteiro = 0)', () => {
    const days = [
      { occurrences: [occ('event', '09:00', '10:00')] }, // 60
      { occurrences: [occ('task', '14:00', '15:30')] }, // 90
      { occurrences: [occ('study', '20:00', null)] }, // 30 assumidos
      { occurrences: [] },
      { occurrences: [occ('event', null, null), occ('event', '10:00', '11:00'), occ('event', '10:30', '11:30'), occ('event', '10:15', '10:45')] }, // 0 + 60 + 60 + 30
      { occurrences: [occ('task', '16:00', '17:00', { completed: true })] }, // 60
      { occurrences: [] },
    ];
    expect(periodSummary(days)).toMatchObject({ items: 8, plannedMinutes: 390, completable: 3, done: 1, percent: 33 });
  });

  it('virada de ano: semana de 28/12 a 03/01 e passo de mês a partir do dia 31', () => {
    expect(periodTitle('week', '2027-01-01')).toBe('seg, 28 dez – dom, 3 jan');
    expect(weekStartOf('2027-01-01')).toBe('2026-12-28');
    expect(stepCursor('week', '2026-12-28', 1)).toBe('2027-01-04');
    expect(stepCursor('month', '2026-12-31', 1)).toBe('2027-01-01');
    expect(stepCursor('month', '2027-01-31', 1)).toBe('2027-02-01');
    expect(stepCursor('month', '2027-01-01', -1)).toBe('2026-12-01');
  });

  it('três sobrepostos (10:00–11:00, 10:15–10:45, 10:30–11:30) usam 3 colunas sem se cobrirem', () => {
    const l = layoutDay([occ('event', '10:00', '11:00'), occ('event', '10:30', '11:30'), occ('event', '10:15', '10:45')]);
    expect(l.every((p) => p.cols === 3)).toBe(true);
    expect(new Set(l.map((p) => p.col)).size).toBe(3);
  });

  it('seta lateral pula o dia vazio no meio da semana (qua → qui vazio → sex)', () => {
    const starts = [[540], [840], [1200], [], [600, 615], [960], []];
    expect(gridNeighbor(starts, 4, 0, 'ArrowLeft')).toEqual({ day: 2, idx: 0 });
    expect(gridNeighbor(starts, 2, 0, 'ArrowRight')).toEqual({ day: 4, idx: 1 }); // 20:00 está mais perto de 10:15 que de 10:00
    expect(gridNeighbor(starts, 5, 0, 'ArrowRight')).toBeNull(); // domingo vazio, nada depois
  });

  it('BUG-QA-M1: item "agora" sem hora de fim vem com endTime nulo (a pílula precisa usar endsIn, não endTime)', () => {
    const s = liveStatus([{ title: 'Sem fim', startTime: '10:26', endTime: null, allDay: false }], 10 * 60 + 27);
    expect(s.state).toBe('now');
    if (s.state === 'now') {
      expect(s.occ.endTime).toBeNull();
      expect(s.endsIn).toBe(29); // 10:26 + 30 min = 10:56
    }
  });
});
