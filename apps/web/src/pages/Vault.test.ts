import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, expect, it, vi } from 'vitest';

/** BUG-QA-F2 — o 423 do detalhe da senha fecha a folha e avisa a página, como revelar/copiar/salvar. */

const h = vi.hoisted(() => {
  (globalThis as Record<string, unknown>).localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  return { effects: [] as (() => unknown)[], error: null as unknown };
});
// Sem DOM: guarda os efeitos da renderização para rodá-los depois.
vi.mock('react', async (original) => ({ ...(await original<typeof import('react')>()), useEffect: (fn: () => unknown) => void h.effects.push(fn) }));
vi.mock('../api/hooks', () => ({ useApi: () => ({ data: undefined, error: h.error }), useAction: () => ({ mutate: () => {}, isPending: false }) }));
vi.mock('../components/ui', async (original) => ({
  ...(await original<typeof import('../components/ui')>()),
  Sheet: ({ children }: { children: unknown }) => children, // o real usa portal
}));

const { ApiError } = await import('../api/client');
const { EntrySheet } = await import('./Vault');

const entry = {
  id: 'e1',
  title: 'Exemplo',
  username: null,
  url: null,
  category: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  passwordChangedAt: '2026-12-01T00:00:00.000Z',
  ageDays: 1,
  daysUntilExpiry: 89,
  status: 'ok',
  strength: { score: 3, label: 'Boa', entropyBits: 80 },
} as never;

function open(error: unknown) {
  h.error = error;
  const calls: string[] = [];
  renderToStaticMarkup(createElement(EntrySheet, { entry, rotation: 90, onClose: () => calls.push('close'), onLocked: () => calls.push('locked') }));
  h.effects.forEach((run) => run());
  return calls;
}
beforeEach(() => void (h.effects.length = 0));

it.each(['VAULT_LOCKED', 'VAULT_TEMP_LOCKED'])('423 %s ao abrir → fecha a folha e trata como trancado', (code) => {
  expect(open(new ApiError(423, code, 'x'))).toEqual(['close', 'locked']);
});

it.each([
  ['sem erro', null],
  ['rede', new ApiError(0, 'NETWORK', 'x')],
  ['500', new ApiError(500, 'INTERNAL', 'x')],
])('%s → a folha continua aberta', (_name, error) => {
  expect(open(error)).toEqual([]);
});
