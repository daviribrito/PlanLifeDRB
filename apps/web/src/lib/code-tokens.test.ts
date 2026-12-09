import { describe, expect, it } from 'vitest';
import type { User } from '../api/types';
import { fileName, tokenizeLine } from './code-tokens';
import { canViewCodeDocs } from './docs-access';

const join = (line: string) => tokenizeLine(line).map((t) => t.text).join('');

describe('tokenizeLine', () => {
  it('não perde nem troca nenhum caractere', () => {
    for (const line of [
      "  const r = await api<AiChatResponse>('/ai/chat', { body: { message, conversationId } });",
      '<button className="send" disabled={!text.trim()} aria-label="Enviar">',
      "const s = `a ${b} c`; // comentário com 'aspas'",
      '',
      '    ',
    ]) {
      expect(join(line)).toBe(line);
    }
  });

  it('classifica palavra-chave, string, número, tag e comentário', () => {
    const t = tokenizeLine("export const x = 'oi' + 42; // fim");
    expect(t.find((k) => k.text === 'export')?.kind).toBe('keyword');
    expect(t.find((k) => k.text === "'oi'")?.kind).toBe('string');
    expect(t.find((k) => k.text === '42')?.kind).toBe('number');
    expect(t.at(-1)).toEqual({ kind: 'comment', text: '// fim' });
    expect(tokenizeLine('<Sheet title="x">')[0]).toEqual({ kind: 'tag', text: '<Sheet' });
  });

  it('código com marcação vira texto, não HTML', () => {
    const t = tokenizeLine('const evil = "<script>alert(1)</script>";');
    expect(t.some((k) => k.kind === 'string' && k.text.includes('<script>'))).toBe(true);
  });
});

describe('fileName', () => {
  it('pega só o nome do arquivo', () => {
    expect(fileName('apps/web/src/components/AiAssistant.tsx')).toBe('AiAssistant.tsx');
    expect(fileName('x.ts')).toBe('x.ts');
  });
});

describe('canViewCodeDocs', () => {
  const base: User = { id: 'u', email: 'a@b.c', name: 'A', timezone: 'UTC' };
  it('só com a permissão docs_codigo', () => {
    expect(canViewCodeDocs(undefined)).toBe(false);
    expect(canViewCodeDocs(base)).toBe(false);
    expect(canViewCodeDocs({ ...base, permissions: [] })).toBe(false);
    expect(canViewCodeDocs({ ...base, permissions: ['docs_codigo'] })).toBe(true);
  });
});
