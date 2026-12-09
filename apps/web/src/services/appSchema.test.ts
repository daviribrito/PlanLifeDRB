import { describe, expect, it } from 'vitest';
import { resolveAppSchema } from './appSchema';

describe('resolveAppSchema (ADR 0007)', () => {
  it('usa planlifedrb quando a variável não existe', () => {
    expect(resolveAppSchema(undefined)).toBe('planlifedrb');
    expect(resolveAppSchema('')).toBe('planlifedrb');
  });

  it('aceita o schema de homologação', () => {
    expect(resolveAppSchema('planlifedrb_dev')).toBe('planlifedrb_dev');
    expect(resolveAppSchema(' planlifedrb_dev ')).toBe('planlifedrb_dev');
  });

  it('valor fora do padrão cai em planlifedrb', () => {
    for (const bad of ['public', 'ecossistema', 'planlifedrb-dev', 'planlifedrb_dev;drop']) {
      expect(resolveAppSchema(bad), bad).toBe('planlifedrb');
    }
  });
});
