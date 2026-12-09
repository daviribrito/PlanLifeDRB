/**
 * Realce mínimo de TS/TSX para a página /docfilescode. Devolve pedaços tipados (nunca HTML):
 * o React escapa o texto, então código com `<script>` ou aspas não vira marcação.
 */
export type TokenKind = 'plain' | 'comment' | 'string' | 'keyword' | 'number' | 'tag';

export interface Token {
  kind: TokenKind;
  text: string;
}

const KEYWORDS = new Set([
  'async', 'await', 'break', 'case', 'catch', 'class', 'const', 'continue', 'default', 'else', 'export', 'extends',
  'false', 'finally', 'for', 'from', 'function', 'if', 'implements', 'import', 'in', 'instanceof', 'interface', 'let',
  'new', 'null', 'of', 'private', 'readonly', 'return', 'satisfies', 'static', 'switch', 'this', 'throw', 'true', 'try',
  'type', 'typeof', 'undefined', 'void', 'while',
]);

// ordem importa: comentário e string antes de palavras
const RE = /(\/\/.*$|\/\*.*?\*\/)|('(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`)|(<\/?[A-Za-z][\w.]*)|\b(\d+(?:[._]\d+)*)\b|([A-Za-z_$][\w$]*)/g;

/** Tokeniza uma linha. Concatenar os `text` devolve a linha original. */
export function tokenizeLine(line: string): Token[] {
  const out: Token[] = [];
  let last = 0;
  const push = (kind: TokenKind, text: string) => {
    if (!text) return;
    const prev = out[out.length - 1];
    if (prev && prev.kind === kind) prev.text += text;
    else out.push({ kind, text });
  };
  for (const m of line.matchAll(RE)) {
    const at = m.index ?? 0;
    push('plain', line.slice(last, at));
    if (m[1]) push('comment', m[1]);
    else if (m[2]) push('string', m[2]);
    else if (m[3]) push('tag', m[3]);
    else if (m[4]) push('number', m[4]);
    else push(KEYWORDS.has(m[5]!) ? 'keyword' : 'plain', m[5]!);
    last = at + m[0].length;
  }
  push('plain', line.slice(last));
  return out;
}

/** Nome curto do arquivo para abas e rótulos (ex.: `AiAssistant.tsx`). */
export function fileName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}
