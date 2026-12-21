import { describe, expect, it } from 'vitest';
import { speakable, spokenModelNote, voiceError } from './voice';

describe('voz do assistente', () => {
  it('limpa Markdown e endereços antes de ler em voz alta', () => {
    expect(speakable('**Pronto!** Veja [o guia](https://x.com/a) em https://exemplo.com\n\n`código`')).toBe('Pronto! Veja o guia em código');
  });

  it('fala qual IA foi usada sem o nome técnico do modelo', () => {
    expect(spokenModelNote({ providerName: 'Gemini', auto: true, reason: 'é uma tarefa simples e direta' })).toBe('Usei o Gemini porque é uma tarefa simples e direta.');
    expect(spokenModelNote({ providerName: 'Claude', auto: false, reason: 'você pediu esta IA' })).toBe('Respondi com o Claude.');
    expect(spokenModelNote(null)).toBe('');
  });

  it('erros do microfone viram avisos legíveis; silêncio não avisa', () => {
    expect(voiceError('no-speech')).toBeNull();
    expect(voiceError('not-allowed')).toContain('microfone');
    expect(voiceError('network')).toContain('internet');
  });
});
