import { describe, expect, it } from 'vitest';
import {
  HOME_LAYOUT_MAX_LENGTH,
  HomeLayoutError,
  decodeLayout,
  decodeSize,
  encodeLayout,
  encodeSize,
  layoutError,
  validateLayout,
  type HomeWidget,
} from '../src/lib/home-layout.js';

const ALL_SIZES: { w: number; h: number; hex: string }[] = [];
for (let h = 1; h <= 4; h++) for (let w = 1; w <= 4; w++) ALL_SIZES.push({ w, h, hex: ((w - 1) | ((h - 1) << 2)).toString(16) });

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

describe('home-layout — tamanhos', () => {
  it('os 16 tamanhos codificam e decodificam (bits 0–1 = colunas extras, 2–3 = linhas extras)', () => {
    expect(ALL_SIZES).toHaveLength(16);
    expect(new Set(ALL_SIZES.map((s) => s.hex)).size).toBe(16);
    for (const { w, h, hex } of ALL_SIZES) {
      const v = encodeSize(w, h);
      expect(v.toString(16)).toBe(hex);
      expect(decodeSize(v)).toEqual({ w, h });
      expect(decodeLayout(`1:A${hex}`)).toEqual([{ code: 'A', w, h }]);
      expect(encodeLayout([{ code: 'A', w, h }])).toBe(`1:A${hex}`);
    }
  });

  it('valores de referência do formato', () => {
    expect(encodeSize(1, 1)).toBe(0x0);
    expect(encodeSize(2, 1)).toBe(0x1);
    expect(encodeSize(1, 2)).toBe(0x4);
    expect(encodeSize(2, 2)).toBe(0x5);
    expect(encodeSize(4, 4)).toBe(0xf);
  });

  it('rejeita tamanhos fora de 1..4 ou não inteiros', () => {
    for (const [w, h] of [[0, 1], [1, 0], [5, 1], [1, 5], [1.5, 1], [Number.NaN, 1]] as const) {
      expect(() => encodeSize(w, h)).toThrow(HomeLayoutError);
    }
    for (const v of [-1, 16, 2.5]) expect(() => decodeSize(v)).toThrow(HomeLayoutError);
  });
});

describe('home-layout — ida e volta', () => {
  it('exemplo do formato: 1:A0B5C1D4', () => {
    const widgets: HomeWidget[] = [
      { code: 'A', w: 1, h: 1 },
      { code: 'B', w: 2, h: 2 },
      { code: 'C', w: 2, h: 1 },
      { code: 'D', w: 1, h: 2 },
    ];
    expect(encodeLayout(widgets)).toBe('1:A0B5C1D4');
    expect(decodeLayout('1:A0B5C1D4')).toEqual(widgets);
  });

  it('preserva a ordem da tela', () => {
    const s = '1:Z0A5M3';
    expect(decodeLayout(s).map((w) => w.code)).toEqual(['Z', 'A', 'M']);
    expect(encodeLayout(decodeLayout(s))).toBe(s);
  });

  it('lista vazia = todos ocultos ("1:")', () => {
    expect(encodeLayout([])).toBe('1:');
    expect(decodeLayout('1:')).toEqual([]);
    expect(validateLayout('1:')).toBe(true);
  });

  it('26 widgets distintos, com tamanhos variados, no limite de tamanho', () => {
    const widgets = [...ALPHABET].map((code, i) => ({ code, w: ALL_SIZES[i % 16]!.w, h: ALL_SIZES[i % 16]!.h }));
    const s = encodeLayout(widgets);
    expect(s).toHaveLength(HOME_LAYOUT_MAX_LENGTH);
    expect(validateLayout(s)).toBe(true);
    expect(decodeLayout(s)).toEqual(widgets);
  });

  it('letras que o front não conhece são válidas e preservadas', () => {
    // Ex.: o front atual só conhece A–D; "Q" veio de uma versão futura em outra máquina.
    const s = '1:A0Q5B1';
    expect(validateLayout(s)).toBe(true);
    const decoded = decodeLayout(s);
    expect(decoded).toContainEqual({ code: 'Q', w: 2, h: 2 });
    expect(encodeLayout(decoded)).toBe(s);
  });
});

describe('home-layout — entradas inválidas', () => {
  const invalid: [string, unknown][] = [
    ['versão desconhecida', '2:A0'],
    ['versão com zero à esquerda', '01:A0'],
    ['sem versão', ':A0'],
    ['sem separador', 'A0B5'],
    ['letra repetida (vizinha)', '1:A0A5'],
    ['letra repetida (distante)', '1:A0B5C1A4'],
    ['hex maiúsculo', '1:A0BF'],
    ['comprimento ímpar', '1:A0B'],
    ['só a letra', '1:A'],
    ['código minúsculo', '1:a0'],
    ['código não-letra', '1:10'],
    ['tamanho fora do hex', '1:Ag'],
    ['espaços', '1: A0'],
    ['quebra de linha no fim', '1:A0\n'],
    ['acima do limite', `1:${'A0'.repeat(27)}`],
    ['string vazia', ''],
    ['não-string', 42],
    ['null', null],
  ];

  for (const [label, value] of invalid) {
    it(`rejeita ${label}`, () => {
      expect(validateLayout(value)).toBe(false);
      expect(layoutError(value)).toEqual(expect.any(String));
      if (typeof value === 'string') expect(() => decodeLayout(value)).toThrow(HomeLayoutError);
    });
  }

  it('mensagens específicas para os erros mais comuns', () => {
    expect(layoutError('2:A0')).toMatch(/versão/i);
    expect(layoutError('1:A0A5')).toMatch(/mais de uma vez/);
    expect(layoutError('1:A0B')).toMatch(/2 caracteres/);
    expect(layoutError('1:AF')).toMatch(/minúsculo/);
    expect(layoutError('1:A0B5')).toBeNull();
  });

  it('encodeLayout rejeita código inválido e widget repetido', () => {
    expect(() => encodeLayout([{ code: 'a', w: 1, h: 1 }])).toThrow(HomeLayoutError);
    expect(() => encodeLayout([{ code: 'AB', w: 1, h: 1 }])).toThrow(HomeLayoutError);
    expect(() => encodeLayout([{ code: '', w: 1, h: 1 }])).toThrow(HomeLayoutError);
    expect(() => encodeLayout([{ code: 'A', w: 1, h: 1 }, { code: 'A', w: 2, h: 2 }])).toThrow(/repetido/);
    expect(() => encodeLayout([{ code: 'A', w: 5, h: 1 }])).toThrow(HomeLayoutError);
  });
});
