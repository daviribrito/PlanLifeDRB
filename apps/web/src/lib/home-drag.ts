/**
 * Lógica pura de decisão de troca durante o arraste de widgets do Início (testável sem DOM).
 *
 * Histerese (BUG-QA-B1): com widgets de tamanhos diferentes, uma troca faz a grade refluir e o ponto sob o
 * cursor passa a ser OUTRO widget; trocar com ele refluiria de volta, num ciclo a cada pointermove.
 * Por isso, depois de cada troca:
 *  1. espera o DOM refletir a nova ordem (`reflowed`); eventos antes disso são ignorados;
 *  2. "fixa" o widget que ficou sob o cursor no novo layout, com o retângulo dele;
 *  3. enquanto o ponteiro continuar dentro desse retângulo, não troca (o layout não muda sem troca,
 *     então o retângulo continua válido). Só ao sair dele e entrar em outro widget há nova troca.
 */

export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface DragState {
  /** Ordem visual atual (códigos). */
  order: string[];
  /** Widget fixado depois da última troca (pode ser o próprio arrastado); null = nenhum. */
  pin: { code: string; rect: Rect } | null;
  /** false logo após uma troca, até o DOM refluir para `order`. */
  settled: boolean;
}

export interface DragInput {
  dragged: string;
  /** Widget sob o ponteiro (e o retângulo dele agora), ou null se o ponteiro está fora de qualquer widget. */
  over: { code: string; rect: Rect } | null;
  x: number;
  y: number;
  /** O DOM já reflete `state.order` (a troca anterior já foi renderizada e a grade refluiu). */
  reflowed: boolean;
}

export function initialDragState(order: string[]): DragState {
  return { order, pin: null, settled: true };
}

const inside = (r: Rect, x: number, y: number) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;

export function nextDragState(s: DragState, input: DragInput): DragState {
  const { dragged, over, x, y } = input;
  if (!s.settled) {
    if (!input.reflowed) return s;
    // Primeiro evento com o layout novo: fixa o que ficou sob o cursor, sem trocar.
    return { ...s, settled: true, pin: over };
  }
  if (s.pin && inside(s.pin.rect, x, y)) return s;
  if (!over || over.code === dragged) return s.pin ? { ...s, pin: null } : s;
  const next = s.order.filter((c) => c !== dragged);
  next.splice(s.order.indexOf(over.code), 0, dragged);
  return { order: next, pin: null, settled: false };
}
