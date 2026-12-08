/**
 * Pede confirmação antes de qualquer navegação interna (BUG-QA-F1). O app usa `<BrowserRouter>`, em que o
 * `useBlocker` do react-router não funciona. Não cria entradas no histórico nem grava nada nele: só decide se
 * o roteador fica sabendo da navegação. Trocas dentro da mesma página (mesmo caminho) passam direto.
 */

type Navigate = (to: string | { pathname?: string }, ...rest: never[]) => void;
/** As partes do `navigator` do react-router que mudam de página. */
export interface GuardedNavigator {
  push: Navigate;
  replace: Navigate;
}
type GuardedWindow = Pick<Window, 'history' | 'location' | 'dispatchEvent'>;

/** Espera entre um Voltar repetido durante a volta e a nova correção de posição. */
const SETTLE_MS = 50;

/** Guarda ligada no momento (uma tela por vez). */
let current: ((e: Event) => void) | null = null;

/**
 * Chamar em `main.tsx` ANTES de montar o roteador: o `popstate` chega aos ouvintes da janela em ordem de registro
 * (o Chrome ignora a fase de captura aqui), e só quem vem primeiro consegue esconder o evento do roteador.
 */
export function installLeaveGuard(win: Pick<Window, 'addEventListener'>): void {
  win.addEventListener('popstate', (e) => current?.(e));
}

/** Liga a guarda; devolve a função que desliga. `mayLeave` é síncrona (`window.confirm`). */
export function guardLeaving(win: GuardedWindow, navigator: GuardedNavigator, mayLeave: () => boolean): () => void {
  // Posição da entrada, gravada pelo próprio react-router em `history.state`.
  const position = () => (win.history.state as { idx?: number } | null)?.idx ?? null;
  const path = win.location.pathname;
  let home = position();
  let released = false; // a pessoa confirmou a saída: não pergunta de novo
  let returning = false; // saída recusada: voltando para a entrada da página
  let timer: ReturnType<typeof setTimeout> | undefined;

  const goHome = () => {
    const at = position();
    win.history.go(at === null || home === null ? 1 : home - at);
  };

  const onPop = (e: Event) => {
    if (released) return;
    if (win.location.pathname === path) {
      if (!returning) {
        home = position();
        return; // mesma página: o roteador acompanha
      }
      if (position() === home) {
        clearTimeout(timer);
        returning = false;
        e.stopImmediatePropagation(); // o roteador nunca soube que saímos daqui
        return;
      }
    }
    if (returning) {
      // Outro Voltar chegou no meio da volta: corrige quando a posição sossegar.
      e.stopImmediatePropagation();
      clearTimeout(timer);
      timer = setTimeout(goHome, SETTLE_MS);
      return;
    }
    if (mayLeave()) {
      released = true;
      return;
    }
    e.stopImmediatePropagation();
    returning = true;
    goHome();
  };

  const { push, replace } = navigator;
  const guarded =
    (original: Navigate): Navigate =>
    (to, ...rest) => {
      const target = typeof to === 'string' ? new URL(to, win.location.href).pathname : (to.pathname ?? path);
      if (!released && target !== path) {
        if (!mayLeave()) return;
        released = true;
      }
      original(to, ...rest);
      if (!released) home = position();
    };
  navigator.push = guarded(push);
  navigator.replace = guarded(replace);
  current = onPop;

  return () => {
    clearTimeout(timer);
    if (current === onPop) current = null;
    navigator.push = push;
    navigator.replace = replace;
    // Desligada no meio da volta (ex.: sessão de login expirou): o roteador relê a posição atual.
    if (returning) win.dispatchEvent(new Event('popstate'));
  };
}
