import { describe, expect, it } from 'vitest';
import { editedLabel, noteExcerpt, noteTitle, saveLabel, wordCount } from './notebook';

describe('Caderno Preto: textos da lista', () => {
  it('título: usa o título, senão a primeira linha do texto, senão "Página em branco"', () => {
    expect(noteTitle('  Ideia de app ', 'qualquer')).toBe('Ideia de app');
    expect(noteTitle('', '\n\n  Ligar para a Ana \nsobre o site')).toBe('Ligar para a Ana');
    expect(noteTitle('', '')).toBe('Página em branco');
    expect(noteTitle('', 'a'.repeat(80))).toHaveLength(60);
  });

  it('trecho: pula a linha que virou título e corta com reticências', () => {
    expect(noteExcerpt('', 'Primeira\nsegunda   linha\nterceira')).toBe('segunda linha terceira');
    expect(noteExcerpt('Título', 'Primeira\nsegunda')).toBe('Primeira segunda');
    const long = noteExcerpt('T', 'x '.repeat(200), 20);
    expect(long.length).toBeLessThanOrEqual(20);
    expect(long.endsWith('…')).toBe(true);
  });

  it('conta palavras', () => {
    expect(wordCount('')).toBe(0);
    expect(wordCount('  uma  duas\ntrês ')).toBe(3);
  });

  it('data de edição relativa', () => {
    const now = new Date(2026, 11, 29, 15, 0);
    expect(editedLabel(new Date(2026, 11, 29, 14, 59, 40).toISOString(), now)).toBe('agora');
    expect(editedLabel(new Date(2026, 11, 29, 14, 50).toISOString(), now)).toBe('há 10 min');
    expect(editedLabel(new Date(2026, 11, 29, 9, 5).toISOString(), now)).toBe('09:05');
    expect(editedLabel(new Date(2026, 11, 28, 22, 0).toISOString(), now)).toBe('ontem');
    expect(editedLabel(new Date(2026, 11, 12, 10, 0).toISOString(), now)).toMatch(/^12 dez/);
    expect(editedLabel(new Date(2025, 11, 12, 10, 0).toISOString(), now)).toMatch(/2025$/);
  });

  it('estado do salvamento', () => {
    expect(saveLabel('saved')).toBe('Salvo');
    expect(saveLabel('pending')).toBe('Salvando…');
    expect(saveLabel('error')).toMatch(/Não salvou/);
  });
});
