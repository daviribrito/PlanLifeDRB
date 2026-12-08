/**
 * Conteúdo das páginas /version e /guide (docs/produto/*.md, importado no build — ADR 0005 §7).
 *
 * Parser PURO de um subconjunto de Markdown (títulos #/##/###, parágrafos, listas com um nível de
 * aninhamento, tabelas, **negrito**, *itálico*, `código`, [links](#ancora)). Gera uma árvore de dados
 * que o React renderiza como elementos: HTML cru do Markdown NUNCA vira HTML — aparece como texto.
 * Sem dependência nova (ADR 0005 › Consequências): o conteúdo é nosso e usa poucos recursos.
 *
 * Marcadores (comentários HTML) interpretados e removidos da saída:
 *  - `<!-- anchor: x -->` logo abaixo de um título → id estável do título;
 *  - `<!-- anim: descrição -->` → bloco de animação/ilustração;
 *  - `<!-- flag: chave -->…<!-- /flag -->` → trecho só aparece com a flag ligada;
 *  - qualquer outro comentário é descartado.
 * Placeholders: `{{version}}`, `{{build}}`, `{{channel}}`, `{{date}}`; `{{flags}}` sozinho numa linha vira
 * bloco de tabela de flags. Placeholder desconhecido é removido (nenhum `{{` sobra).
 */

export type Inline =
  | { t: 'text'; v: string }
  | { t: 'strong'; c: Inline[] }
  | { t: 'em'; c: Inline[] }
  | { t: 'code'; v: string }
  | { t: 'link'; href: string; c: Inline[] };

export interface ListItem {
  inl: Inline[];
  sub?: ListBlock;
}
export interface ListBlock {
  t: 'list';
  ordered: boolean;
  items: ListItem[];
}
export interface HeadingBlock {
  t: 'h';
  level: 1 | 2 | 3;
  id: string;
  text: string;
  inl: Inline[];
}
export type Block =
  | HeadingBlock
  | { t: 'p'; inl: Inline[] }
  | ListBlock
  | { t: 'table'; head: Inline[][] | null; rows: Inline[][][] }
  | { t: 'anim'; name: string }
  | { t: 'flags' }
  | { t: 'hr' };

export interface Placeholders {
  version: string;
  build: string;
  channel: string;
  date: string;
}

export interface ProdutoDoc {
  title: string;
  /** Blocos antes do primeiro `##`. */
  intro: Block[];
  sections: Section[];
}
export interface Section {
  id: string;
  title: string;
  heading: HeadingBlock;
  blocks: Block[];
}
export interface FaqItem {
  id: string;
  question: string;
  blocks: Block[];
  /** Texto plano (pergunta + resposta) para a busca. */
  search: string;
}

const MARK = '\u0000';

// ─── utilidades ─────────────────────────────────────────────────────────────

/** Texto → âncora estável: minúsculas, sem acento, só [a-z0-9-]. */
export function slugify(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Normaliza para busca: sem acento, minúsculas, espaços simples. */
export const normalizeSearch = (s: string) => slugify(s).replace(/-/g, ' ');

export function plainText(inl: readonly Inline[]): string {
  return inl.map((n) => (n.t === 'text' || n.t === 'code' ? n.v : plainText(n.c))).join('');
}

export function blocksText(blocks: readonly Block[]): string {
  const parts: string[] = [];
  const list = (l: ListBlock) => l.items.forEach((i) => (parts.push(plainText(i.inl)), i.sub && list(i.sub)));
  for (const b of blocks) {
    if (b.t === 'h' || b.t === 'p') parts.push(plainText(b.inl));
    else if (b.t === 'list') list(b);
    else if (b.t === 'table') [...(b.head ? [b.head] : []), ...b.rows].forEach((r) => r.forEach((c) => parts.push(plainText(c))));
  }
  return parts.join(' ');
}

/** Só links internos (#âncora, /rota) e https abrem; o resto vira texto. */
export function safeHref(href: string): string | null {
  const h = href.trim();
  if (/^#[\w-]+$/.test(h)) return h;
  if (/^\/(?!\/)[\w\-/#?=&.]*$/.test(h)) return h;
  if (/^https:\/\/[^\s"'<>]+$/i.test(h)) return h;
  return null;
}

// ─── pré-processamento ──────────────────────────────────────────────────────

/**
 * Trechos condicionados a feature flag:
 *  - `<!-- flag: x -->…<!-- /flag -->` aparece só com a flag `x` LIGADA;
 *  - `<!-- flag: !x -->…<!-- /flag -->` aparece só com a flag `x` DESLIGADA (texto alternativo).
 * Flag desconhecida ou ainda sem estado = trecho escondido nos dois casos (nunca mostra por engano).
 * Marcador sozinho numa linha some junto com a linha, então funciona entre linhas de tabela e de lista
 * sem deixar linha em branco (que quebraria a tabela/lista). Não há aninhamento.
 */
export function applyFlagBlocks(md: string, flags: Partial<Record<string, boolean>>): string {
  return md
    .replace(/^[ \t]*(<!--\s*\/?flag(?::\s*!?[a-z0-9_]+)?\s*-->)[ \t]*\n/gm, '$1')
    .replace(/<!--\s*flag:\s*(!?)([a-z0-9_]+)\s*-->([\s\S]*?)<!--\s*\/flag\s*-->/g, (_m, neg: string, key: string, body: string) =>
      flags[key] === (neg ? false : true) ? body : '',
    );
}

export function fillPlaceholders(md: string, values: Placeholders): string {
  return md
    .replace(/^[ \t]*\{\{\s*flags\s*\}\}[ \t]*$/gm, `${MARK}flags`)
    .replace(/\{\{\s*(\w+)\s*\}\}/g, (_m, key: string) => (key in values ? values[key as keyof Placeholders] : ''));
}

/**
 * Comentários: anchor/anim viram linhas-marcador; o resto some. Respeita aninhamento, porque o
 * comentário de cabeçalho dos .md cita os próprios marcadores (`"<!-- anim: ... -->"`).
 * Comentário sem fechamento: descarta até o fim (nunca vaza como texto).
 */
export function processComments(md: string): string {
  let out = '';
  let i = 0;
  while (i < md.length) {
    const start = md.indexOf('<!--', i);
    if (start < 0) {
      out += md.slice(i);
      break;
    }
    out += md.slice(i, start);
    let depth = 0;
    let j = start;
    let end = md.length;
    while (j < md.length) {
      if (md.startsWith('<!--', j)) {
        depth++;
        j += 4;
      } else if (md.startsWith('-->', j)) {
        depth--;
        j += 3;
        if (depth === 0) {
          end = j;
          break;
        }
      } else j++;
    }
    const body = md.slice(start + 4, Math.max(start + 4, end - 3)).trim();
    const anchor = /^anchor:\s*([\w-]+)$/.exec(body);
    const anim = /^anim:\s*([^<]+)$/.exec(body);
    if (anchor) out += `\n${MARK}anchor:${anchor[1]}\n`;
    else if (anim) out += `\n${MARK}anim:${anim[1]!.replace(/\s+/g, ' ').trim()}\n`;
    i = end;
  }
  return out;
}

// ─── inline ─────────────────────────────────────────────────────────────────

export function parseInline(s: string): Inline[] {
  const out: Inline[] = [];
  let buf = '';
  const flush = () => {
    if (buf) out.push({ t: 'text', v: buf });
    buf = '';
  };
  let i = 0;
  while (i < s.length) {
    const ch = s[i]!;
    if (ch === '`') {
      const j = s.indexOf('`', i + 1);
      if (j > i) {
        flush();
        out.push({ t: 'code', v: s.slice(i + 1, j) });
        i = j + 1;
        continue;
      }
    }
    if (s.startsWith('**', i)) {
      const j = s.indexOf('**', i + 2);
      if (j > i + 2) {
        flush();
        out.push({ t: 'strong', c: parseInline(s.slice(i + 2, j)) });
        i = j + 2;
        continue;
      }
    }
    if (ch === '*' && s[i + 1] !== ' ' && s[i + 1] !== '*') {
      let j = s.indexOf('*', i + 1);
      while (j > 0 && s[j + 1] === '*') j = s.indexOf('*', j + 2);
      if (j > i + 1 && s[j - 1] !== ' ') {
        flush();
        out.push({ t: 'em', c: parseInline(s.slice(i + 1, j)) });
        i = j + 1;
        continue;
      }
    }
    if (ch === '[') {
      const m = /^\[([^\]]+)\]\(([^)\s]+)\)/.exec(s.slice(i));
      if (m) {
        flush();
        const href = safeHref(m[2]!);
        const c = parseInline(m[1]!);
        if (href) out.push({ t: 'link', href, c });
        else out.push(...c);
        i += m[0].length;
        continue;
      }
    }
    buf += ch;
    i++;
  }
  flush();
  return out;
}

// ─── blocos ─────────────────────────────────────────────────────────────────

const splitRow = (line: string) =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());

const LIST_RE = /^(\s*)([-*]|\d+\.)\s+(.*)$/;

export function parseBlocks(md: string): Block[] {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const blocks: Block[] = [];
  const usedIds = new Set<string>();
  let para: string[] = [];
  let lastHeading: HeadingBlock | null = null;

  const uniqueId = (base: string) => {
    let id = base || 'secao';
    for (let n = 2; usedIds.has(id); n++) id = `${base}-${n}`;
    usedIds.add(id);
    return id;
  };
  const flushPara = () => {
    if (para.length) blocks.push({ t: 'p', inl: parseInline(para.join(' ')) });
    para = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const trimmed = line.trim();

    if (trimmed.startsWith(MARK)) {
      flushPara();
      const body = trimmed.slice(1);
      if (body.startsWith('anchor:')) {
        // Âncora explícita: substitui o id do título imediatamente anterior.
        if (lastHeading) {
          usedIds.delete(lastHeading.id);
          lastHeading.id = uniqueId(slugify(body.slice(7)));
        }
      } else if (body.startsWith('anim:')) blocks.push({ t: 'anim', name: body.slice(5) });
      else if (body === 'flags') blocks.push({ t: 'flags' });
      continue;
    }
    if (!trimmed) {
      flushPara();
      continue;
    }
    const h = /^(#{1,3})\s+(.+?)\s*#*$/.exec(trimmed);
    if (h) {
      flushPara();
      const inl = parseInline(h[2]!);
      const text = plainText(inl);
      lastHeading = { t: 'h', level: h[1]!.length as 1 | 2 | 3, id: uniqueId(slugify(text)), text, inl };
      blocks.push(lastHeading);
      continue;
    }
    lastHeading = null;
    if (/^(-{3,}|\*{3,})$/.test(trimmed)) {
      flushPara();
      blocks.push({ t: 'hr' });
      continue;
    }
    if (trimmed.startsWith('|')) {
      flushPara();
      const rows: string[][] = [];
      let sep = -1;
      while (i < lines.length && lines[i]!.trim().startsWith('|')) {
        const cells = splitRow(lines[i]!);
        if (cells.every((c) => /^:?-{2,}:?$/.test(c))) sep = rows.length;
        else rows.push(cells);
        i++;
      }
      i--;
      const toInl = (r: string[]) => r.map(parseInline);
      const hasHead = sep === 1 && rows[0]!.some((c) => c !== '');
      blocks.push({ t: 'table', head: hasHead ? toInl(rows[0]!) : null, rows: (sep === 1 ? rows.slice(1) : rows).map(toInl) });
      continue;
    }
    const li = LIST_RE.exec(line);
    if (li) {
      flushPara();
      const base = li[1]!.length;
      const root: ListBlock = { t: 'list', ordered: /\d/.test(li[2]!), items: [] };
      let last: ListItem | null = null;
      let lastSub: ListItem | null = null;
      while (i < lines.length) {
        const cur = lines[i]!;
        if (!cur.trim()) {
          // Linha em branco dentro da lista só continua se a próxima ainda for item.
          const next = lines[i + 1];
          if (next !== undefined && LIST_RE.test(next) && LIST_RE.exec(next)![1]!.length >= base) {
            i++;
            continue;
          }
          break;
        }
        const m = LIST_RE.exec(cur);
        if (m && m[1]!.length <= base + 1) {
          last = { inl: parseInline(m[3]!) };
          lastSub = null;
          root.items.push(last);
        } else if (m && last) {
          last.sub ??= { t: 'list', ordered: /\d/.test(m[2]!), items: [] };
          lastSub = { inl: parseInline(m[3]!) };
          last.sub.items.push(lastSub);
        } else if (/^\s+\S/.test(cur) && last && !cur.trim().startsWith('|') && !cur.trim().startsWith(MARK)) {
          // continuação da linha anterior (texto quebrado e recuado)
          const target = lastSub ?? last;
          target.inl = parseInline(`${plainSource(target)} ${cur.trim()}`);
        } else break;
        i++;
      }
      i--;
      blocks.push(root);
      continue;
    }
    para.push(trimmed);
  }
  flushPara();
  return blocks;
}

/** Reconstrói a fonte inline de um item (para concatenar linhas de continuação). */
function plainSource(item: ListItem): string {
  const src = (inl: Inline[]): string =>
    inl
      .map((n) =>
        n.t === 'text' ? n.v : n.t === 'code' ? `\`${n.v}\`` : n.t === 'strong' ? `**${src(n.c)}**` : n.t === 'em' ? `*${src(n.c)}*` : `[${src(n.c)}](${n.href})`,
      )
      .join('');
  return src(item.inl);
}

// ─── documento ──────────────────────────────────────────────────────────────

export function buildDoc(md: string, values: Placeholders, flags: Partial<Record<string, boolean>>): ProdutoDoc {
  // Ordem: flags → comentários → placeholders (valores nunca são interpretados como marcador).
  const blocks = parseBlocks(fillPlaceholders(processComments(applyFlagBlocks(md.replace(/\r\n/g, '\n'), flags)), values));
  let title = '';
  const intro: Block[] = [];
  const sections: Section[] = [];
  for (const b of blocks) {
    if (b.t === 'h' && b.level === 1 && !title) {
      title = b.text;
      continue;
    }
    if (b.t === 'h' && b.level === 2) {
      sections.push({ id: b.id, title: b.text, heading: b, blocks: [] });
      continue;
    }
    (sections.length ? sections[sections.length - 1]!.blocks : intro).push(b);
  }
  return { title, intro, sections };
}

/** Divide os blocos de uma seção pelos `###`: texto antes do primeiro vira `intro`. */
export function splitByH3(blocks: readonly Block[]): { intro: Block[]; items: FaqItem[] } {
  const intro: Block[] = [];
  const items: FaqItem[] = [];
  for (const b of blocks) {
    if (b.t === 'h' && b.level === 3) items.push({ id: b.id, question: b.text, blocks: [], search: '' });
    else (items.length ? items[items.length - 1]!.blocks : intro).push(b);
  }
  for (const it of items) it.search = normalizeSearch(`${it.question} ${blocksText(it.blocks)}`);
  return { intro, items };
}

/** Todos os ids de título do documento (para validar links internos). */
export function allIds(doc: ProdutoDoc): Set<string> {
  const ids = new Set<string>();
  const walk = (bs: readonly Block[]) => bs.forEach((b) => b.t === 'h' && ids.add(b.id));
  walk(doc.intro);
  doc.sections.forEach((s) => (ids.add(s.id), walk(s.blocks)));
  return ids;
}

/** Todos os hrefs internos (#x) usados no documento. */
export function internalLinks(doc: ProdutoDoc): string[] {
  const out: string[] = [];
  const inl = (ns: readonly Inline[]) =>
    ns.forEach((n) => {
      if (n.t === 'link' && n.href.startsWith('#')) out.push(n.href.slice(1));
      if (n.t === 'strong' || n.t === 'em' || n.t === 'link') inl(n.c);
    });
  const list = (l: ListBlock) => l.items.forEach((i) => (inl(i.inl), i.sub && list(i.sub)));
  const walk = (bs: readonly Block[]) =>
    bs.forEach((b) => {
      if (b.t === 'p' || b.t === 'h') inl(b.inl);
      else if (b.t === 'list') list(b);
      else if (b.t === 'table') [...(b.head ? [b.head] : []), ...b.rows].forEach((r) => r.forEach(inl));
    });
  walk(doc.intro);
  doc.sections.forEach((s) => walk(s.blocks));
  return out;
}

/** `builtAt` (ISO) → data em pt-BR para `{{date}}`. */
export function formatBuiltAt(iso: string, timeZone?: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'long', timeStyle: 'short', timeZone }).format(d);
}
