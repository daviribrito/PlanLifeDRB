import { describe, expect, it } from 'vitest';
import { initialDragState, nextDragState, type DragState, type Rect } from './home-drag';

/**
 * Simula a grade do Início em tela larga: 4 colunas, `grid-auto-flow: row dense`, células de 100×100 (sem gap).
 * Suficiente para reproduzir o refluxo que causava o ciclo do BUG-QA-B1.
 */
const SIZES: Record<string, [number, number]> = { A: [2, 4], C: [2, 3], B: [2, 3], D: [2, 3], E: [2, 2], F: [2, 1] };
function layout(order: string[], cols = 4): Record<string, Rect> {
  const used = new Set<string>();
  const out: Record<string, Rect> = {};
  for (const code of order) {
    const [w, h] = SIZES[code]!;
    place: for (let r = 0; ; r++) {
      for (let c = 0; c + w <= cols; c++) {
        let fits = true;
        for (let dr = 0; dr < h && fits; dr++) for (let dc = 0; dc < w && fits; dc++) if (used.has(`${r + dr},${c + dc}`)) fits = false;
        if (!fits) continue;
        for (let dr = 0; dr < h; dr++) for (let dc = 0; dc < w; dc++) used.add(`${r + dr},${c + dc}`);
        out[code] = { left: c * 100, top: r * 100, right: (c + w) * 100, bottom: (r + h) * 100 };
        break place;
      }
    }
  }
  return out;
}
function hit(order: string[], x: number, y: number) {
  const rects = layout(order);
  for (const code of order) {
    const r = rects[code]!;
    if (x >= r.left && x < r.right && y >= r.top && y < r.bottom) return { code, rect: r };
  }
  return null;
}
/** Um pointermove: o DOM já refluiu para a ordem atual (como no navegador, onde há um frame entre eventos). */
function move(s: DragState, dragged: string, x: number, y: number) {
  return nextDragState(s, { dragged, over: hit(s.order, x, y), x, y, reflowed: true });
}
const START = ['A', 'C', 'B', 'D', 'E', 'F'];

describe('simulador de grade', () => {
  it('reproduz o cenário do QA: o ponto embaixo de A cai em C depois de F ir para antes de A', () => {
    expect(hit(START, 100, 360)?.code).toBe('A');
    expect(hit(['F', 'A', 'C', 'B', 'D', 'E'], 100, 360)?.code).toBe('C');
    expect(hit(['A', 'C', 'F', 'B', 'D', 'E'], 100, 360)?.code).toBe('A');
  });
});

describe('arraste com histerese (BUG-QA-B1)', () => {
  it('F parado sobre a parte de baixo de A: troca uma vez e fica estável (12 eventos no mesmo ponto)', () => {
    let s = initialDragState(START);
    const seen: string[] = [];
    for (let i = 0; i < 12; i++) {
      s = move(s, 'F', 100, 360);
      seen.push(s.order.join(''));
    }
    expect(new Set(seen.slice(1)).size).toBe(1);
    expect(s.order.join('')).toBe('FACBDE');
  });

  it('com tremor de ±2 px por 30 eventos: no máximo uma troca', () => {
    let s = initialDragState(START);
    let swaps = 0;
    for (let i = 0; i < 30; i++) {
      const before = s.order.join('');
      s = move(s, 'F', 100 + ((i % 5) - 2), 360 + (((i * 3) % 5) - 2));
      if (s.order.join('') !== before) swaps++;
    }
    expect(swaps).toBe(1);
  });

  it('eventos antes do refluxo são ignorados (não decidem com a geometria velha)', () => {
    let s = move(initialDragState(START), 'F', 100, 360);
    const after = s.order.join('');
    // Mesmo ponto, DOM ainda na ordem antiga: o alvo aparente é A de novo, mas não pode trocar.
    s = nextDragState(s, { dragged: 'F', over: hit(START, 100, 360), x: 100, y: 360, reflowed: false });
    expect(s.order.join('')).toBe(after);
  });

  it('sair do retângulo fixado e entrar em outro widget troca normalmente', () => {
    let s = move(initialDragState(START), 'F', 100, 360); // FACBDE, cursor sobre C (fixado)
    s = move(s, 'F', 100, 360); // assenta: fixa C
    expect(s.order.join('')).toBe('FACBDE');
    s = move(s, 'F', 300, 50); // sobre A (colunas 3–4)
    expect(s.order.join('')).toBe('AFCBDE');
  });

  it('widgets do mesmo tamanho continuam trocando uma vez só (D sobre B)', () => {
    let s = initialDragState(START);
    const b = layout(START).B!;
    const x = (b.left + b.right) / 2;
    const y = (b.top + b.bottom) / 2;
    for (let i = 0; i < 10; i++) s = move(s, 'D', x + (i % 2), y);
    expect(s.order.join('')).toBe('ACDBEF');
  });

  it('ponteiro sobre o próprio widget arrastado não troca', () => {
    const f = layout(START).F!;
    const s = move(initialDragState(START), 'F', f.left + 5, f.top + 5);
    expect(s.order).toEqual(START);
  });
});
