import { beforeEach, expect, it, vi } from 'vitest';

/** BUG-QA-H2 — a guarda vale do envio até "Guardei" e não é religada quando só o texto muda. */

type Effect = () => void | (() => void);
// Sem DOM: React mínimo com um ref e um efeito, refeito só quando as dependências mudam.
const r = vi.hoisted(() => ({
  ref: null as { current: unknown } | null,
  deps: null as unknown[] | null,
  cleanup: undefined as void | (() => void),
  navigator: { push: () => {}, replace: () => {} },
}));
vi.mock('react', () => ({
  useContext: () => ({ navigator: r.navigator }),
  useRef: (v: unknown) => (r.ref ??= { current: v }),
  useLayoutEffect: (fn: Effect, deps: unknown[]) => {
    if (r.deps && deps.every((d, i) => Object.is(d, r.deps![i]))) return;
    r.cleanup?.();
    r.deps = deps;
    r.cleanup = fn();
  },
}));
vi.mock('react-router-dom', () => ({ UNSAFE_NavigationContext: {} }));
const g = vi.hoisted(() => ({ stop: vi.fn(), start: vi.fn(), mayLeave: (): boolean => true }));
vi.mock('./leave-guard', () => ({
  guardLeaving: (_w: unknown, _n: unknown, mayLeave: () => boolean) => {
    g.start();
    g.mayLeave = mayLeave;
    return g.stop;
  },
}));

const { useLeaveGuard } = await import('./useLeaveGuard');
const { TEXT, codesLeaveText } = await import('./vault-recovery');

const unload = new Set<unknown>();
const confirm = vi.fn(() => false);
beforeEach(() => {
  r.ref = r.deps = null;
  r.cleanup = undefined;
  vi.clearAllMocks();
  unload.clear();
  vi.stubGlobal('window', { confirm, addEventListener: (_t: string, f: unknown) => unload.add(f), removeEventListener: (_t: string, f: unknown) => unload.delete(f) });
});

it.each([
  ['regenerate', TEXT.regenSendingLeave],
  ['setup', TEXT.setupSendingLeave],
] as const)('%s: uma guarda só, do envio até "Guardei", com o texto do momento', (variant, sendingText) => {
  const render = (s: { sending?: boolean; shown?: boolean; ack?: boolean }) =>
    useLeaveGuard(codesLeaveText({ variant, sending: false, shown: false, ack: false, ...s }));
  render({});
  expect(g.start).not.toHaveBeenCalled();

  render({ sending: true });
  expect(unload.size).toBe(1);
  expect(g.mayLeave()).toBe(false);
  expect(confirm).toHaveBeenLastCalledWith(sendingText);

  render({ shown: true }); // a resposta chegou
  expect(g.start).toHaveBeenCalledTimes(1);
  expect(g.stop).not.toHaveBeenCalled();
  g.mayLeave();
  expect(confirm).toHaveBeenLastCalledWith(TEXT.codesLeave);

  render({ shown: true, ack: true });
  expect(g.stop).toHaveBeenCalledTimes(1);
  expect(unload.size).toBe(0);
});

it('envio que falha solta a guarda', () => {
  useLeaveGuard(codesLeaveText({ variant: 'regenerate', sending: true, shown: false, ack: false }));
  useLeaveGuard(codesLeaveText({ variant: 'regenerate', sending: false, shown: false, ack: false }));
  expect(g.stop).toHaveBeenCalledTimes(1);
  expect(unload.size).toBe(0);
});
