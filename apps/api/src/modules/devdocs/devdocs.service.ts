import { readFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { z } from 'zod';
import { PROJECT_ROOT } from '../../config.js';
import { DEFAULT_SCHEMA } from '../../db/schema.js';
import { badRequest, notFound, parse } from '../../lib/errors.js';
import { ALLOWED_FILES, ALWAYS_TABLES, type CodeRef, type DocScreen, SCREENS, TABLES, type TableAccess, type TableUse } from './manifest.js';

const DEFAULT_LINES = 14;

export interface Snippet {
  file: string;
  role: CodeRef['role'];
  anchor: string;
  /** false quando a âncora não existe mais no arquivo (o teste do manifesto deve pegar antes). */
  found: boolean;
  startLine: number;
  endLine: number;
  code: string;
}

/** Tabela pronta para a tela: nome com o schema do ambiente e o que ela guarda. */
export interface ResolvedTable {
  /** Nome como aparece no banco deste ambiente (ex.: planlifedrb_dev.events no preview do dev). */
  table: string;
  access: TableAccess;
  note?: string;
  what: string;
  /** Colunas da tabela (as do app conferidas com as migrations pelo teste). */
  columns: readonly string[];
}

/** Uma tabela com todos os campos de todas as telas que a usam: para achar onde um dado é lido ou gravado. */
export interface TableIndexEntry {
  table: string;
  what: string;
  columns: readonly string[];
  /** true para as que toda chamada logada usa (perfis, rate_limits). */
  always: boolean;
  usedBy: { screenId: string; screenTitle: string; fieldId: string; fieldLabel: string; access: TableAccess; note?: string }[];
}

const screenIdSchema = z.object({ id: z.string().regex(/^[a-z0-9-]{1,40}$/, 'Tela inválida') });
// rquivo, não path: o rewrite da Vercel (/api/:path*) injeta um path próprio na query e sobrescreveria o nosso.
const fileQuerySchema = z.object({ arquivo: z.string().min(1).max(200) });

/**
 * Lê o código-fonte atual do repositório para a página /docfilescode.
 * Só abre arquivos citados no manifesto (ALLOWED_FILES): nada de .env, chaves ou caminhos arbitrários.
 */
export class DevDocsService {
  constructor(
    private readonly root: string = PROJECT_ROOT,
    /** Schema do app neste ambiente (ADR 0007): os nomes das tabelas saem como estão no banco. */
    private readonly schema: string = DEFAULT_SCHEMA,
  ) {}

  /** Índice leve: telas e campos, sem código. */
  listScreens() {
    return SCREENS.map((s) => ({
      id: s.id,
      title: s.title,
      route: s.route,
      frame: s.frame,
      summary: s.summary,
      fieldCount: s.fields.length,
      files: [...new Set(s.fields.flatMap((f) => f.code.map((c) => c.file)))],
      tables: this.screenTables(s).map((t) => t.table),
    }));
  }

  /** Índice por tabela: o que cada uma guarda, as colunas e onde é lida ou gravada. */
  listTables(): TableIndexEntry[] {
    return (Object.keys(TABLES) as (keyof typeof TABLES)[]).map((name) => {
      const r = this.resolve({ table: name, access: 'lê' });
      const usedBy = SCREENS.flatMap((s) =>
        s.fields.flatMap((f) =>
          (f.tables ?? [])
            .filter((t) => t.table === name)
            .map((t) => ({ screenId: s.id, screenTitle: s.title, fieldId: f.id, fieldLabel: f.label, access: t.access, ...(t.note ? { note: t.note } : {}) })),
        ),
      );
      return { table: r.table, what: r.what, columns: r.columns, always: ALWAYS_TABLES.some((t) => t.table === name), usedBy };
    });
  }

  /** Tela com os trechos de código resolvidos a partir do arquivo atual. */
  async getScreen(params: unknown) {
    const { id } = parse(screenIdSchema, params);
    const screen = SCREENS.find((s) => s.id === id);
    if (!screen) throw notFound('Tela');
    const cache = new Map<string, string[]>();
    const fields = await Promise.all(
      screen.fields.map(async (f) => ({
        ...f,
        tables: f.tables?.map((t) => this.resolve(t)),
        code: await Promise.all(f.code.map((c) => this.snippet(c, cache))),
      })),
    );
    return { ...screen, fields, tables: this.screenTables(screen), alwaysTables: ALWAYS_TABLES.map((t) => this.resolve(t)) };
  }

  /** Todas as tabelas da tela, uma vez cada: "lê e grava" se algum campo lê e outro grava. */
  private screenTables(screen: DocScreen): ResolvedTable[] {
    const byName = new Map<TableUse['table'], { reads: boolean; writes: boolean }>();
    for (const f of screen.fields) {
      for (const t of f.tables ?? []) {
        const cur = byName.get(t.table) ?? { reads: false, writes: false };
        if (t.access !== 'grava') cur.reads = true;
        if (t.access !== 'lê') cur.writes = true;
        byName.set(t.table, cur);
      }
    }
    return [...byName].map(([table, { reads, writes }]) =>
      this.resolve({ table, access: reads && writes ? 'lê e grava' : writes ? 'grava' : 'lê' }),
    );
  }

  private resolve(t: TableUse): ResolvedTable {
    const info = TABLES[t.table];
    const table = info.schema === 'app' ? `${this.schema}.${t.table}` : t.table;
    return { table, access: t.access, ...(t.note ? { note: t.note } : {}), what: info.what, columns: info.columns };
  }

  /** Arquivo inteiro (só os permitidos). */
  async getFile(query: unknown) {
    const { arquivo: path } = parse(fileQuerySchema, query);
    if (!ALLOWED_FILES.has(path)) throw badRequest('Arquivo fora da documentação');
    const lines = await this.lines(path);
    return { file: path, lineCount: lines.length, code: lines.join('\n') };
  }

  private async snippet(ref: CodeRef, cache: Map<string, string[]>): Promise<Snippet> {
    let lines = cache.get(ref.file);
    if (!lines) {
      lines = await this.lines(ref.file);
      cache.set(ref.file, lines);
    }
    const idx = lines.findIndex((l) => l.includes(ref.anchor));
    if (idx < 0) return { file: ref.file, role: ref.role, anchor: ref.anchor, found: false, startLine: 0, endLine: 0, code: '' };
    const end = Math.min(lines.length, idx + (ref.lines ?? DEFAULT_LINES));
    return {
      file: ref.file,
      role: ref.role,
      anchor: ref.anchor,
      found: true,
      startLine: idx + 1,
      endLine: end,
      code: lines.slice(idx, end).join('\n'),
    };
  }

  private async lines(file: string): Promise<string[]> {
    const abs = resolve(this.root, file);
    if (!abs.startsWith(this.root + sep)) throw badRequest('Caminho inválido');
    try {
      return (await readFile(abs, 'utf8')).replace(/\r\n/g, '\n').split('\n');
    } catch {
      throw notFound('Arquivo');
    }
  }
}
