import { describe, expect, it } from 'vitest';
import { centsToInput, moneyEcho, parseMoney } from './format';

describe('parseMoney (formato brasileiro, em centavos)', () => {
  it.each([
    ['1500', 150_000],
    ['1.500', 150_000],
    ['1.500,00', 150_000],
    ['1.500.000', 150_000_000],
    ['1.500.000,99', 150_000_099],
    ['1500,5', 150_050],
    ['1500,50', 150_050],
    ['0,50', 50],
    [',5', 50],
    ['R$ 1.500', 150_000],
    ['R$ 1.500,00', 150_000],
    ['1 500,00', 150_000],
    ['12,34', 1234],
    ['12.5', 1250],
    ['1234.56', 123_456],
    ['0.500', 50],
    ['1,500.00', 150_000],
    ['10', 1000],
    ['-1.500', -150_000],
    ['1500,005', 150_001],
  ])('"%s" vira %d centavos', (input, cents) => {
    expect(parseMoney(input)).toBe(cents);
  });

  it.each(['', '   ', 'abc', 'R$', '-', '1.50.0', '1.5000.000', '1,500,00', '15.00,00', '1-500'])('"%s" é recusado', (input) => {
    expect(parseMoney(input)).toBeNull();
  });

  it('o valor que a tela mostra ao editar volta igual', () => {
    for (const cents of [0, 50, 150_000, 150_000_000, 123_456]) expect(parseMoney(centsToInput(cents))).toBe(cents);
  });
});

describe('moneyEcho (aviso embaixo do campo)', () => {
  it('mostra como vai gravar', () => {
    expect(moneyEcho('1.500')).toEqual({ text: `Vai gravar ${new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(1500)}`, invalid: false });
  });
  it('avisa quando não entende', () => {
    expect(moneyEcho('1.50.0')?.invalid).toBe(true);
  });
  it('fica quieto com o campo vazio', () => {
    expect(moneyEcho('')).toBeNull();
  });
});
