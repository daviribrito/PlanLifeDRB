import { describe, expect, it } from 'vitest';
import { DEFAULT_NAV_LAYOUT, NAV_LAYOUTS, parseNavLayout } from './nav-layout';

describe('parseNavLayout', () => {
  it('aceita os dois menus', () => {
    expect(parseNavLayout('lateral')).toBe('lateral');
    expect(parseNavLayout('superior')).toBe('superior');
  });
  it('valor ausente ou estranho volta ao padrão (só o dock lateral)', () => {
    expect(DEFAULT_NAV_LAYOUT).toBe('lateral');
    for (const v of [null, undefined, '', 'ambos', 'Superior', 1]) expect(parseNavLayout(v)).toBe('lateral');
  });
  it('Ajustes oferece exatamente as duas opções, lateral primeiro', () => {
    expect(NAV_LAYOUTS.map((o) => o.value)).toEqual(['lateral', 'superior']);
  });
});
