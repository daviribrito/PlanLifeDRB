/**
 * Marcador `<!-- anim: descrição -->` → qual ilustração animada desenhar (components/ProdutoAnim.tsx).
 * A descrição é livre (escrita pelo CTO); casamos por palavras-chave. Ordem importa: a primeira vence.
 * Um teste garante que todo marcador dos .md reais tem ilustração.
 */
export type AnimKind =
  | 'selo'
  | 'arquitetura'
  | 'abertura'
  | 'dock'
  | 'atalho'
  | 'aneis'
  | 'arrastar'
  | 'plano'
  | 'heatmap'
  | 'fluxo'
  | 'cofre'
  | 'sino'
  | 'orb';

const RULES: [AnimKind, RegExp][] = [
  ['selo', /selo de vers/],
  ['arquitetura', /diagrama|navegador/],
  ['abertura', /abertura|cinco icones/],
  ['dock', /dock/],
  ['atalho', /teclas|ctrl/],
  ['arrastar', /arrastad/],
  ['aneis', /aneis/],
  ['plano', /plano de estudos|grade da semana/],
  ['heatmap', /mapa de calor/],
  ['fluxo', /fluxo de caixa|reserva/],
  ['cofre', /cadeado|setup/],
  ['sino', /sino/],
  ['orb', /orb|baloes/],
];

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

export function animKind(description: string): AnimKind | null {
  const d = norm(description);
  for (const [kind, re] of RULES) if (re.test(d)) return kind;
  return null;
}
