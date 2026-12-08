// cópia de apps/api/src/lib/home-layout.ts — manter idêntica
/**
 * Layout da tela de Início (widgets móveis e redimensionáveis) num formato compacto, salvo na conta.
 *
 * Formato: `"<versão>:<pares>"`, ex.: `1:A0B5C1D4`.
 *  - Cada par = código do widget (1 letra A–Z) + tamanho (1 dígito hex minúsculo, 4 bits).
 *  - Tamanho: bits 0–1 = colunas extras, bits 2–3 = linhas extras.
 *      largura = 1 + (v & 3)   altura = 1 + ((v >> 2) & 3)
 *      1×1 = 0 · 2×1 = 1 · 1×2 = 4 · 2×2 = 5 · 4×4 = f
 *  - Ordem dos pares = ordem na tela. Widget ausente = oculto. Sem letras repetidas.
 *  - `"1:"` (nenhum par) = todos os widgets ocultos. Já o "layout padrão" é representado por
 *    `null` na API/banco, nunca por uma string.
 *
 * Letras que o front atual não conhece (ex.: widget criado numa versão futura) são válidas e
 * preservadas pelo decode — o front deve mantê-las ao salvar, para não apagar o widget.
 *
 * Módulo PURO (sem I/O, sem dependências, sem APIs do Node): pode ser copiado ou importado pelo
 * front tal como está. A mesma regra existe no banco como CHECK em `planlifedrb.perfis.layout_inicio`
 * (supabase/migrations/20261201000001_perfis_layout_inicio.sql) — mudou aqui, mude lá.
 */

export const HOME_LAYOUT_VERSION = 1;
/** Tamanho máximo de uma string válida: "1:" + 26 pares. */
export const HOME_LAYOUT_MAX_LENGTH = 2 + 26 * 2;
/** Estrutura da versão 1 (não checa letras repetidas — ver `layoutError`). */
export const HOME_LAYOUT_REGEX = /^1:([A-Z][0-9a-f]){0,26}$/;
/** Lado máximo de um widget, em células (2 bits → 1..4). */
export const HOME_WIDGET_MAX_SPAN = 4;

export interface HomeWidget {
  /** Letra maiúscula A–Z que identifica o widget. */
  code: string;
  /** Largura em colunas, 1..4. */
  w: number;
  /** Altura em linhas, 1..4. */
  h: number;
}

export class HomeLayoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'HomeLayoutError';
  }
}

// Como os dígitos hex são minúsculos, uma maiúscula repetida em qualquer posição = código repetido.
const DUPLICATE_CODE = /([A-Z]).*\1/;
const CODE = /^[A-Z]$/;

const isSpan = (n: number) => Number.isInteger(n) && n >= 1 && n <= HOME_WIDGET_MAX_SPAN;

/** Tamanho (w, h) → valor de 4 bits (0..15). */
export function encodeSize(w: number, h: number): number {
  if (!isSpan(w) || !isSpan(h)) throw new HomeLayoutError(`Tamanho inválido: ${w}×${h} (cada lado deve ser 1..4)`);
  return (w - 1) | ((h - 1) << 2);
}

/** Valor de 4 bits (0..15) → tamanho (w, h). */
export function decodeSize(v: number): { w: number; h: number } {
  if (!Number.isInteger(v) || v < 0 || v > 15) throw new HomeLayoutError(`Valor de tamanho inválido: ${v}`);
  return { w: 1 + (v & 3), h: 1 + ((v >> 2) & 3) };
}

/** Motivo pelo qual `value` não é um layout válido, ou `null` se for válido. */
export function layoutError(value: unknown): string | null {
  if (typeof value !== 'string') return 'O layout deve ser uma string';
  if (value.length > HOME_LAYOUT_MAX_LENGTH) return `O layout deve ter no máximo ${HOME_LAYOUT_MAX_LENGTH} caracteres`;
  const sep = value.indexOf(':');
  if (sep < 0) return 'Formato esperado: "<versão>:<pares>"';
  if (value.slice(0, sep) !== String(HOME_LAYOUT_VERSION)) return `Versão de layout desconhecida (suportada: ${HOME_LAYOUT_VERSION})`;
  if ((value.length - sep - 1) % 2 !== 0) return 'Cada widget deve ter exatamente 2 caracteres (letra + tamanho)';
  if (!HOME_LAYOUT_REGEX.test(value)) return 'Cada widget deve ser uma letra A–Z seguida de um dígito hex minúsculo (0–9, a–f)';
  if (DUPLICATE_CODE.test(value)) return 'O mesmo widget aparece mais de uma vez';
  return null;
}

/** `true` se `value` é um layout válido da versão atual. Serve direto em `z.string().refine(...)`. */
export function validateLayout(value: unknown): value is string {
  return layoutError(value) === null;
}

/** Lista de widgets (na ordem da tela) → string compacta. Lança `HomeLayoutError` se inválida. */
export function encodeLayout(widgets: readonly HomeWidget[]): string {
  const seen = new Set<string>();
  let pairs = '';
  for (const { code, w, h } of widgets) {
    if (typeof code !== 'string' || !CODE.test(code)) throw new HomeLayoutError(`Código de widget inválido: ${String(code)}`);
    if (seen.has(code)) throw new HomeLayoutError(`Widget repetido: ${code}`);
    seen.add(code);
    pairs += code + encodeSize(w, h).toString(16);
  }
  return `${HOME_LAYOUT_VERSION}:${pairs}`;
}

/** String compacta → lista de widgets na ordem da tela. Lança `HomeLayoutError` se inválida. */
export function decodeLayout(value: string): HomeWidget[] {
  const err = layoutError(value);
  if (err) throw new HomeLayoutError(err);
  const pairs = value.slice(value.indexOf(':') + 1);
  const widgets: HomeWidget[] = [];
  for (let i = 0; i < pairs.length; i += 2) {
    widgets.push({ code: pairs[i]!, ...decodeSize(parseInt(pairs[i + 1]!, 16)) });
  }
  return widgets;
}
