import { useContext, useLayoutEffect, useRef } from 'react';
import { UNSAFE_NavigationContext } from 'react-router-dom';
import { type GuardedNavigator, guardLeaving } from './leave-guard';

/**
 * Enquanto `message` não for nula, sair da página pede confirmação: Voltar/Avançar, links, `navigate()`
 * (guarda do roteador) e fechar ou recarregar a aba (`beforeunload`). Some junto com o componente, então
 * logout e sessão expirada não ficam presos. Trocar só o texto não desliga a guarda: religá-la no meio de uma volta
 * (saída recusada logo antes de a resposta chegar) entregaria a navegação ao roteador (BUG-QA-H2).
 */
export function useLeaveGuard(message: string | null) {
  // Único acesso ao `navigator` do <BrowserRouter>; conferir ao trocar de versão maior do react-router.
  const navigator = useContext(UNSAFE_NavigationContext)?.navigator as unknown as GuardedNavigator | undefined;
  const text = useRef(message);
  text.current = message;
  const active = !!message;
  // Layout: ligada no mesmo commit em que a tela mostra o envio.
  useLayoutEffect(() => {
    if (!active) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    const stop = navigator && guardLeaving(window, navigator, () => window.confirm(text.current ?? ''));
    return () => {
      window.removeEventListener('beforeunload', warn);
      stop?.();
    };
  }, [active, navigator]);
}
