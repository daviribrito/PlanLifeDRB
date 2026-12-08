import { describe, expect, it } from 'vitest';
import { decodeLayout, validateLayout } from './home-layout';
import {
  DEFAULT_ORDER,
  HOME_WIDGETS,
  NEW_WIDGETS_V2,
  applyOrder,
  clampSize,
  defaultLayout,
  hiddenCodes,
  hideWidget,
  moveWidget,
  parseLayout,
  resizeWidget,
  serializeLayout,
  showWidget,
} from './home-widgets';

const codes = (l: { code: string }[]) => l.map((i) => i.code).join('');

describe('layout padrão', () => {
  it('tem todos os widgets, no tamanho padrão e nunca abaixo do mínimo', () => {
    const l = defaultLayout();
    expect(codes(l)).toBe(DEFAULT_ORDER.join(''));
    for (const w of l) {
      const def = HOME_WIDGETS[w.code]!;
      expect(w).toMatchObject(def.def);
      expect(w.w).toBeGreaterThanOrEqual(def.min.w);
      expect(w.h).toBeGreaterThanOrEqual(def.min.h);
    }
  });
  it('serializa para uma string válida na API', () => {
    expect(validateLayout(serializeLayout(defaultLayout()))).toBe(true);
  });
});

describe('widgets <-> string', () => {
  it('faz round-trip preservando ordem e tamanho', () => {
    const l = [
      { code: 'F', w: 4, h: 1 },
      { code: 'A', w: 2, h: 3 },
    ];
    const s = serializeLayout(l);
    expect(s).toBe('1:F3A9');
    expect(parseLayout(s)).toEqual(l);
  });
  it('null, inválido ou versão desconhecida caem no padrão sem lançar', () => {
    for (const bad of [null, undefined, '', 'abc', '2:A0', '1:A', '1:a0', '1:A0A1', '1:A0B']) {
      expect(parseLayout(bad)).toEqual(defaultLayout());
    }
  });
  it('"1:" significa tudo oculto (não é o padrão)', () => {
    expect(parseLayout('1:')).toEqual([]);
    expect(hiddenCodes([])).toEqual([...DEFAULT_ORDER]);
  });
  it('preserva letras desconhecidas ao re-salvar', () => {
    const l = parseLayout('1:A9Z5F0');
    expect(codes(l)).toBe('AZF');
    const moved = moveWidget(l, 'F', 0);
    expect(codes(moved)).toBe('FZA'); // Z (desconhecido) continua no mesmo slot
    expect(serializeLayout(moved)).toBe('1:F0Z5A9');
    expect(serializeLayout(hideWidget(l, 'A'))).toBe('1:Z5F0');
  });
});

describe('tamanho mínimo', () => {
  it('clampSize sobe para o mínimo e limita a 4', () => {
    expect(clampSize('A', 1, 1)).toEqual({ w: 2, h: 3 });
    expect(clampSize('A', 9, 9)).toEqual({ w: 4, h: 4 });
    expect(clampSize('F', 1, 1)).toEqual({ w: 1, h: 1 });
    expect(clampSize('Z', 1, 1)).toEqual({ w: 1, h: 1 });
  });
  it('resizeWidget não deixa reduzir abaixo do mínimo', () => {
    const l = resizeWidget(defaultLayout(), 'C', 1, 1);
    expect(l.find((i) => i.code === 'C')).toMatchObject(HOME_WIDGETS.C!.min);
  });
  it('layout salvo com tamanho abaixo do mínimo é corrigido ao carregar e ao salvar', () => {
    const l = parseLayout('1:A0'); // 1×1 < mín 2×3
    expect(l[0]).toEqual({ code: 'A', w: 2, h: 3 });
    expect(decodeLayout(serializeLayout([{ code: 'A', w: 1, h: 1 }]))[0]).toEqual({ code: 'A', w: 2, h: 3 });
  });
});

describe('mover, ocultar e mostrar', () => {
  it('moveWidget reordena', () => {
    expect(codes(moveWidget(defaultLayout(), 'F', 0))).toBe('FAGBHJCIDE');
    expect(codes(moveWidget(defaultLayout(), 'A', 99))).toBe('GBHJCIFDEA');
  });
  it('applyOrder segue a ordem informada', () => {
    expect(codes(applyOrder(defaultLayout(), ['F', 'E', 'D', 'C', 'B', 'A', 'G', 'H', 'I', 'J']))).toBe('FEDCBAGHIJ');
  });
  it('ocultar remove e mostrar devolve no fim com o tamanho padrão', () => {
    const hidden = hideWidget(defaultLayout(), 'D');
    expect(hiddenCodes(hidden)).toEqual(['D']);
    const back = showWidget(hidden, 'D');
    expect(codes(back)).toBe('AGBHJCIFED');
    expect(back[back.length - 1]).toMatchObject(HOME_WIDGETS.D!.def);
    expect(showWidget(back, 'D')).toEqual(back);
  });
});

describe('widgets da reformulação visual (G–J)', () => {
  it('entram no layout padrão e respeitam o próprio mínimo', () => {
    const l = defaultLayout();
    for (const c of NEW_WIDGETS_V2) expect(codes(l)).toContain(c);
    for (const def of Object.values(HOME_WIDGETS)) {
      expect(def.def.w).toBeGreaterThanOrEqual(def.min.w);
      expect(def.def.h).toBeGreaterThanOrEqual(def.min.h);
    }
  });
  it('layout salvo antes deles continua igual (ficam ocultos até o usuário adicionar)', () => {
    const old = parseLayout('1:A5C9');
    expect(codes(old)).toBe('AC');
    expect(hiddenCodes(old)).toEqual(['G', 'B', 'H', 'J', 'I', 'F', 'D', 'E']);
    const added = NEW_WIDGETS_V2.reduce((acc, c) => showWidget(acc, c), old);
    expect(codes(added)).toBe('ACGHIJ');
    expect(validateLayout(serializeLayout(added))).toBe(true);
  });
});
