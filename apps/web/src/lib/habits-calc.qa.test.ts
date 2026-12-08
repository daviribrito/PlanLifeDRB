import { describe, expect, it } from 'vitest';
import { todayProgress } from './habits-calc';

/**
 * QA etapa 3 (2026-12-04). Documenta o BUG-QA-N2: a API (`GET /habits/today`, usado pelo Início e pelo contador do
 * menu) passou a listar só `today.scheduled` — um "x vezes por semana" que ainda não começou tem `scheduled: false`.
 * A tela Hábitos contava todo "x vezes", então mostrava "Faltam 6" onde o menu e o Início mostravam 5.
 * Corrigido: a tela usa a mesma regra da API.
 */
describe('BUG-QA-N2: todayProgress × GET /habits/today', () => {
  it('"x vezes" com início futuro (scheduled: false) fica fora da conta, como na API', () => {
    const p = todayProgress([
      { frequencyType: 'times_per_week', today: { scheduled: true, done: false } }, // já começou
      { frequencyType: 'times_per_week', today: { scheduled: false, done: false } }, // começa dia 14
    ]);
    expect(p.total).toBe(1); // a API (today) também conta 1
  });
});
