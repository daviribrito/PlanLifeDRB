/**
 * Widgets da tela de Início: mapa letra → widget, tamanhos mínimo/padrão e operações PURAS sobre a
 * lista de widgets (sem React, sem I/O) — é o que o teste cobre. A string salva na conta é gerada
 * por `home-layout.ts` (cópia da API).
 *
 * Mapa letra → widget (a letra é gravada na conta: NUNCA reutilize nem troque uma letra):
 *   A Hoje · B Hábitos de hoje · C Meta da semana · D Finanças · E Planos ativos · F Cofre de senhas
 *   G Índice do dia · H Saldo mensal · I Ritmo da agenda · J Gastos por categoria (reformulação visual, dez/2026)
 *
 * Os quatro tiles KPI do topo NÃO são widgets (faixa fixa, como o cabeçalho).
 *
 * Tamanhos em células: 1 célula de largura = 1/4 da página (desktop); 1 célula de altura =
 * HOME_ROW_PX (ver `--hrow` em screens.css). O mínimo é o menor w×h em que o conteúdo típico cabe
 * sem cortar; abaixo disso o usuário não consegue reduzir (a UI e `clampSize` impedem).
 */
import { HOME_WIDGET_MAX_SPAN, HomeLayoutError, decodeLayout, encodeLayout, type HomeWidget } from './home-layout';

export interface WidgetDef {
  /** Nome exibido (modo edição, aria). */
  name: string;
  min: { w: number; h: number };
  def: { w: number; h: number };
}

export const HOME_WIDGETS: Readonly<Record<string, WidgetDef>> = {
  A: { name: 'Hoje', min: { w: 2, h: 3 }, def: { w: 2, h: 4 } },
  B: { name: 'Hábitos de hoje', min: { w: 1, h: 2 }, def: { w: 1, h: 4 } },
  C: { name: 'Meta da semana', min: { w: 2, h: 3 }, def: { w: 2, h: 3 } },
  D: { name: 'Finanças', min: { w: 2, h: 2 }, def: { w: 2, h: 3 } },
  E: { name: 'Planos ativos', min: { w: 1, h: 2 }, def: { w: 2, h: 2 } },
  F: { name: 'Cofre de senhas', min: { w: 1, h: 1 }, def: { w: 2, h: 1 } },
  G: { name: 'Índice do dia', min: { w: 1, h: 3 }, def: { w: 1, h: 4 } },
  H: { name: 'Saldo mensal', min: { w: 2, h: 3 }, def: { w: 2, h: 3 } },
  I: { name: 'Ritmo da agenda', min: { w: 2, h: 3 }, def: { w: 2, h: 3 } },
  J: { name: 'Gastos por categoria', min: { w: 2, h: 3 }, def: { w: 2, h: 3 } },
};

/**
 * Ordem do layout padrão (4 colunas): Hoje + Índice + Hábitos na 1ª faixa; Saldo mensal + Gastos;
 * Meta da semana ao lado de Ritmo com o Cofre embaixo (alturas parecidas); Finanças + Planos.
 */
export const DEFAULT_ORDER = ['A', 'G', 'B', 'H', 'J', 'C', 'I', 'F', 'D', 'E'] as const;

/** Widgets criados na reformulação visual: quem já tem layout salvo vê um convite para adicioná-los. */
export const NEW_WIDGETS_V2 = ['G', 'H', 'I', 'J'] as const;

export const isKnown = (code: string) => Object.hasOwn(HOME_WIDGETS, code);
export const widgetName = (code: string) => HOME_WIDGETS[code]?.name ?? code;
export const minSize = (code: string) => HOME_WIDGETS[code]?.min ?? { w: 1, h: 1 };

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** Ajusta (w, h) ao intervalo permitido do widget: [mínimo, 4]. */
export function clampSize(code: string, w: number, h: number): { w: number; h: number } {
  const m = minSize(code);
  return { w: clamp(Math.round(w) || 1, m.w, HOME_WIDGET_MAX_SPAN), h: clamp(Math.round(h) || 1, m.h, HOME_WIDGET_MAX_SPAN) };
}

export function defaultLayout(): HomeWidget[] {
  return DEFAULT_ORDER.map((code) => ({ code, ...HOME_WIDGETS[code]!.def }));
}

/**
 * Valor vindo da conta → widgets. `null`/ausente/inválido → layout padrão (nunca lança).
 * Tamanhos abaixo do mínimo sobem para o mínimo. Letras desconhecidas são mantidas.
 */
export function parseLayout(raw: string | null | undefined): HomeWidget[] {
  if (raw == null) return defaultLayout();
  try {
    return decodeLayout(raw).map((w) => (isKnown(w.code) ? { code: w.code, ...clampSize(w.code, w.w, w.h) } : w));
  } catch (e) {
    if (e instanceof HomeLayoutError) return defaultLayout();
    throw e;
  }
}

/** Widgets → string para salvar (tamanhos já respeitam o mínimo; letras desconhecidas preservadas). */
export function serializeLayout(items: readonly HomeWidget[]): string {
  return encodeLayout(items.map((w) => (isKnown(w.code) ? { code: w.code, ...clampSize(w.code, w.w, w.h) } : w)));
}

/** Widgets conhecidos que não estão no layout (ocultos), na ordem do padrão. */
export const hiddenCodes = (items: readonly HomeWidget[]) => DEFAULT_ORDER.filter((c) => !items.some((i) => i.code === c));

/** Move `code` para a posição `to` (índice entre os widgets CONHECIDOS); letras desconhecidas ficam onde estão. */
export function moveWidget(items: readonly HomeWidget[], code: string, to: number): HomeWidget[] {
  const known = items.filter((i) => isKnown(i.code));
  const from = known.findIndex((i) => i.code === code);
  if (from < 0) return [...items];
  const target = clamp(to, 0, known.length - 1);
  if (target === from) return [...items];
  const [moved] = known.splice(from, 1);
  known.splice(target, 0, moved!);
  let k = 0;
  return items.map((i) => (isKnown(i.code) ? known[k++]! : i));
}

/** Reordena conforme uma lista de códigos (ordem visual do arraste). Códigos ausentes mantêm a posição. */
export function applyOrder(items: readonly HomeWidget[], order: readonly string[]): HomeWidget[] {
  const known = items.filter((i) => isKnown(i.code));
  const sorted = [...known].sort((a, b) => order.indexOf(a.code) - order.indexOf(b.code));
  let k = 0;
  return items.map((i) => (isKnown(i.code) ? sorted[k++]! : i));
}

/** Define o tamanho de um widget, respeitando mínimo e máximo. */
export function resizeWidget(items: readonly HomeWidget[], code: string, w: number, h: number): HomeWidget[] {
  return items.map((i) => (i.code === code ? { code, ...clampSize(code, w, h) } : i));
}

export const hideWidget = (items: readonly HomeWidget[], code: string): HomeWidget[] => items.filter((i) => i.code !== code);

/** Mostra um widget oculto no fim da lista de conhecidos (antes das letras desconhecidas), no tamanho padrão. */
export function showWidget(items: readonly HomeWidget[], code: string): HomeWidget[] {
  if (!isKnown(code) || items.some((i) => i.code === code)) return [...items];
  const firstUnknown = items.findIndex((i) => !isKnown(i.code));
  const at = firstUnknown < 0 ? items.length : firstUnknown;
  return [...items.slice(0, at), { code, ...HOME_WIDGETS[code]!.def }, ...items.slice(at)];
}
