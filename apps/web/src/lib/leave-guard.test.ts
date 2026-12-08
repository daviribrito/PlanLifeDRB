import { UNSAFE_createBrowserHistory } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { guardLeaving, installLeaveGuard } from './leave-guard';

/** BUG-QA-F1 — sair com códigos não confirmados. Usa o histórico real do react-router sobre uma janela falsa. */

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

/** Janela mínima: `go` assíncrono e ouvintes em ordem de registro (no Chrome, `popstate` ignora a captura). */
function fakeWindow(start: string) {
  const entries: { path: string; state: unknown }[] = [{ path: start, state: null }];
  let at = 0;
  const listeners: ((e: Event) => void)[] = [];
  const fire = (e: Event) => {
    let stopped = false;
    e.stopImmediatePropagation = () => void (stopped = true);
    for (const fn of [...listeners]) if (!stopped) fn(e);
    return true;
  };
  const toPath = (url: string) => new URL(url, 'http://app.test').pathname;
  const win = {
    history: {
      get state() {
        return entries[at]!.state;
      },
      pushState(state: unknown, _t: string, url: string) {
        entries.splice(++at, Infinity, { path: toPath(url), state });
      },
      replaceState(state: unknown, _t: string, url?: string) {
        entries[at] = { path: url ? toPath(url) : entries[at]!.path, state };
      },
      go(n: number) {
        setTimeout(() => {
          if (!entries[at + n]) return;
          at += n;
          fire(new Event('popstate'));
        });
      },
    },
    location: {
      origin: 'http://app.test',
      search: '',
      hash: '',
      get pathname() {
        return entries[at]!.path;
      },
      get href() {
        return `http://app.test${entries[at]!.path}`;
      },
    },
    addEventListener: (_t: string, fn: (e: Event) => void) => void listeners.push(fn),
    removeEventListener: (_t: string, fn: (e: Event) => void) => {
      const i = listeners.indexOf(fn);
      if (i >= 0) listeners.splice(i, 1);
    },
    dispatchEvent: fire,
  };
  return { win: win as unknown as Window, paths: () => entries.map((e) => e.path), at: () => at, dump: () => JSON.stringify(entries) };
}

/** Histórico / → /rotina → /cofre → /financas, parado em /cofre, com a guarda ligada. */
async function setup(answer: boolean) {
  const w = fakeWindow('/');
  installLeaveGuard(w.win); // como no main.tsx: antes do roteador
  const router = UNSAFE_createBrowserHistory({ window: w.win, v5Compat: true });
  let shown = '';
  router.listen(({ location }) => (shown = location.pathname));
  for (const p of ['/rotina', '/cofre', '/financas']) router.push(p);
  w.win.history.go(-1);
  await tick(40);
  expect(shown).toBe('/cofre');
  const ask = vi.fn(() => answer);
  const stop = guardLeaving(w.win, router as never, ask);
  return { ...w, router, ask, stop, shown: () => shown };
}
const ALL = ['/', '/rotina', '/cofre', '/financas'];

describe('recusar a saída', () => {
  it.each([
    ['Voltar', -1],
    ['Avançar', 1],
    ['pular duas entradas', -2],
  ])('%s: pergunta uma vez, a tela não muda e o histórico fica igual', async (_name, n) => {
    const s = await setup(false);
    const before = s.dump();
    s.win.history.go(n);
    await tick(100);
    expect(s.ask).toHaveBeenCalledTimes(1);
    expect(s.shown()).toBe('/cofre');
    expect(s.win.location.pathname).toBe('/cofre');
    expect(s.dump()).toBe(before);
    s.win.history.go(-1); // a guarda continua valendo
    await tick(100);
    expect(s.ask).toHaveBeenCalledTimes(2);
    expect(s.shown()).toBe('/cofre');
  });

  it('dois Voltar seguidos terminam na mesma página, com uma pergunta só', async () => {
    const s = await setup(false);
    s.win.history.go(-1);
    s.win.history.go(-1);
    await tick(400);
    expect(s.ask).toHaveBeenCalledTimes(1);
    expect(s.win.location.pathname).toBe('/cofre');
    expect(s.shown()).toBe('/cofre');
    expect(s.paths()).toEqual(ALL);
  });

  it('link e navigate (push e replace) não saem', async () => {
    const s = await setup(false);
    s.router.push('/habitos');
    s.router.replace({ pathname: '/', search: '', hash: '' } as never);
    expect(s.ask).toHaveBeenCalledTimes(2);
    expect(s.shown()).toBe('/cofre');
    expect(s.paths()).toEqual(ALL);
  });
});

describe('confirmar a saída', () => {
  it('Voltar: navega uma vez, sem entrada sobrando, e não pergunta de novo', async () => {
    const s = await setup(true);
    s.win.history.go(-1);
    await tick(40);
    expect(s.shown()).toBe('/rotina');
    s.stop(); // a tela dos códigos desmontou
    s.win.history.go(-1);
    await tick(40);
    expect(s.shown()).toBe('/');
    s.win.history.go(2);
    await tick(40);
    expect(s.shown()).toBe('/cofre');
    expect(s.ask).toHaveBeenCalledTimes(1);
    expect(s.paths()).toEqual(ALL);
  });

  it('link: uma entrada nova, como sempre', async () => {
    const s = await setup(true);
    s.router.push('/habitos');
    expect(s.shown()).toBe('/habitos');
    expect(s.paths()).toEqual(['/', '/rotina', '/cofre', '/habitos']);
    expect(s.ask).toHaveBeenCalledTimes(1);
  });
});

it('navegar para a própria página não pergunta, e recusar depois volta para a entrada certa', async () => {
  const s = await setup(false);
  s.router.push('/cofre');
  expect(s.ask).not.toHaveBeenCalled();
  s.win.history.go(-1); // /cofre → /cofre
  await tick(100);
  expect(s.ask).not.toHaveBeenCalled();
  s.win.history.go(-1);
  await tick(100);
  expect(s.ask).toHaveBeenCalledTimes(1);
  expect([s.at(), s.shown()]).toEqual([2, '/cofre']);
});

describe('desligar ("Guardei", logout, sessão expirada)', () => {
  it('navegação volta ao normal, sem função trocada no roteador', async () => {
    const s = await setup(false);
    const { push, replace } = s.router;
    s.stop();
    expect(s.router.push).not.toBe(push);
    expect(s.router.replace).not.toBe(replace);
    s.win.history.go(-1);
    await tick(40);
    expect(s.shown()).toBe('/rotina');
    s.router.push('/habitos');
    expect(s.shown()).toBe('/habitos');
    expect(s.ask).not.toHaveBeenCalled();
  });

  it('no meio da volta: roteador e URL terminam iguais', async () => {
    const s = await setup(false);
    s.ask.mockImplementation(() => {
      queueMicrotask(s.stop); // desmonta logo depois da recusa, antes de o `go` terminar
      return false;
    });
    s.win.history.go(-1);
    await tick(150);
    expect(s.shown()).toBe(s.win.location.pathname);
    s.win.history.go(-1);
    await tick(40);
    expect(s.shown()).toBe('/rotina');
  });
});
