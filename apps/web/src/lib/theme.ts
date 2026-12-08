import { useEffect, useSyncExternalStore } from 'react';

export type Theme = 'light' | 'dark';
export type Palette = 'mono' | 'pastel' | 'ocean' | 'sage';

const THEME_KEY = 'plan.theme';
const PALETTE_KEY = 'plan.palette';

export const PALETTES: { value: Palette; label: string; hint: string }[] = [
  { value: 'mono', label: 'Mono', hint: 'Preto e branco' },
  { value: 'pastel', label: 'Pastel', hint: 'Índigo e tons suaves' },
  { value: 'ocean', label: 'Ocean', hint: 'Azul profundo' },
  { value: 'sage', label: 'Sage', hint: 'Verde sálvia' },
];

const isPalette = (v: unknown): v is Palette => PALETTES.some((p) => p.value === v);

/** Paleta salva neste aparelho (localStorage; não há campo na conta — ver docs/design/reformulacao-visual.md). */
export function storedPalette(): Palette {
  try {
    const v = localStorage.getItem(PALETTE_KEY);
    return isPalette(v) ? v : 'mono';
  } catch {
    return 'mono';
  }
}

// Store mínimo: o dock, a barra superior e os Ajustes leem o mesmo estado (antes cada useTheme tinha o seu).
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const readTheme = (): Theme => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');
const readPalette = (): Palette => {
  const p = document.documentElement.dataset.palette;
  return isPalette(p) ? p : 'mono';
};

function applyTheme(t: Theme) {
  const root = document.documentElement;
  root.classList.add('theme-switching'); // transição curta só durante a troca
  root.dataset.theme = t;
  setTimeout(() => root.classList.remove('theme-switching'), 400);
  emit();
}

export function setPalette(p: Palette) {
  document.documentElement.dataset.palette = p;
  try {
    localStorage.setItem(PALETTE_KEY, p);
  } catch {
    /* modo privado: vale só nesta aba */
  }
  emit();
}

/** Tema claro/escuro: segue o sistema até o usuário escolher; a escolha fica salva. */
export function useTheme() {
  const theme = useSyncExternalStore(subscribe, readTheme);

  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => {
      if (!localStorage.getItem(THEME_KEY)) applyTheme(mq.matches ? 'dark' : 'light');
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return {
    theme,
    toggle: () => {
      const next = readTheme() === 'dark' ? 'light' : 'dark';
      localStorage.setItem(THEME_KEY, next);
      applyTheme(next);
    },
    set: (t: Theme) => {
      localStorage.setItem(THEME_KEY, t);
      if (t !== readTheme()) applyTheme(t);
      else emit();
    },
    setSystem: () => {
      localStorage.removeItem(THEME_KEY);
      applyTheme(matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    },
    isSystem: () => !localStorage.getItem(THEME_KEY),
  };
}

export function usePalette(): [Palette, (p: Palette) => void] {
  return [useSyncExternalStore(subscribe, readPalette), setPalette];
}
