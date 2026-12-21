import { useSyncExternalStore } from 'react';

/**
 * Menu no computador (≥ 1024px): só o dock à esquerda ('lateral') ou só as abas no topo ('superior').
 * Fica salvo neste aparelho, como o tema e a paleta. No celular a barra do rodapé não muda.
 * O index.html aplica o valor salvo em <html data-nav> antes do primeiro paint (mesma chave e padrão daqui).
 */
export type NavLayout = 'lateral' | 'superior';

export const NAV_LAYOUT_KEY = 'plan.nav';
export const DEFAULT_NAV_LAYOUT: NavLayout = 'lateral';

export const NAV_LAYOUTS: { value: NavLayout; label: string }[] = [
  { value: 'lateral', label: 'Lateral' },
  { value: 'superior', label: 'Superior' },
];

export const parseNavLayout = (v: unknown): NavLayout => (v === 'lateral' || v === 'superior' ? v : DEFAULT_NAV_LAYOUT);

const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const readNavLayout = (): NavLayout => parseNavLayout(document.documentElement.dataset.nav);

export function setNavLayout(n: NavLayout) {
  document.documentElement.dataset.nav = n;
  try {
    localStorage.setItem(NAV_LAYOUT_KEY, n);
  } catch {
    /* modo privado: vale só nesta aba */
  }
  listeners.forEach((l) => l());
}

export function useNavLayout(): [NavLayout, (n: NavLayout) => void] {
  return [useSyncExternalStore(subscribe, readNavLayout), setNavLayout];
}
