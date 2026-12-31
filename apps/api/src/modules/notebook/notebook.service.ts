import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { AppContext } from '../../context.js';
import { nowIso } from '../../context.js';
import { notFound } from '../../lib/errors.js';

/**
 * Caderno Preto: páginas pessoais para o que o usuário quer conversar, anotar ou idealizar.
 * Tabela `notebook_notes` (migration 20261229000001_caderno_preto.sql).
 */

export const NOTE_KINDS = ['conversar', 'anotar', 'ideia'] as const;
export type NoteKind = (typeof NOTE_KINDS)[number];

export const TITLE_MAX = 200;
export const BODY_MAX = 100_000;

const kindSchema = z.enum(NOTE_KINDS);

export const createNoteSchema = z
  .object({
    title: z.string().max(TITLE_MAX).default(''),
    body: z.string().max(BODY_MAX).default(''),
    kind: kindSchema.default('anotar'),
    pinned: z.boolean().default(false),
  })
  .strict();

export const updateNoteSchema = z
  .object({
    title: z.string().max(TITLE_MAX),
    body: z.string().max(BODY_MAX),
    kind: kindSchema,
    pinned: z.boolean(),
    archived: z.boolean(),
  })
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'Nada para alterar' });

export const listNotesSchema = z.object({
  q: z.string().trim().max(200).optional(),
  kind: kindSchema.optional(),
  archived: z.enum(['true', 'false']).optional(),
});

interface NoteRow {
  id: string;
  title: string;
  body: string;
  kind: NoteKind;
  pinned: boolean;
  archived: boolean;
  created_at: string;
  updated_at: string;
}

const toNote = (r: NoteRow) => ({
  id: r.id,
  title: r.title,
  body: r.body,
  kind: r.kind,
  pinned: r.pinned,
  archived: r.archived,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export type Note = ReturnType<typeof toNote>;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COLS = 'id, title, body, kind, pinned, archived, created_at, updated_at';
/** Escapa curingas do ILIKE para a busca tratar % e _ como texto. */
const likeEscape = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

export class NotebookService {
  constructor(private readonly ctx: AppContext) {}

  /** Lista as páginas: fixadas primeiro, depois as editadas mais recentemente. */
  async list(userId: string, query: unknown = {}) {
    const q = listNotesSchema.parse(query);
    const params: unknown[] = [userId, q.archived === 'true'];
    let where = 'user_id = $1 AND archived = $2';
    if (q.kind) {
      params.push(q.kind);
      where += ` AND kind = $${params.length}`;
    }
    if (q.q) {
      params.push(`%${likeEscape(q.q)}%`);
      where += ` AND (title ILIKE $${params.length} OR body ILIKE $${params.length})`;
    }
    const rows = await this.ctx.adb.asService((db) =>
      db.all<NoteRow>(`SELECT ${COLS} FROM planlifedrb.notebook_notes WHERE ${where} ORDER BY pinned DESC, updated_at DESC, id LIMIT 500`, params),
    );
    return rows.map(toNote);
  }

  /** Contagem por tipo (só as páginas fora do arquivo), para os filtros da tela. */
  async counts(userId: string) {
    const rows = await this.ctx.adb.asService((db) =>
      db.all<{ kind: NoteKind; archived: boolean; n: number }>(
        'SELECT kind, archived, COUNT(*)::int AS n FROM planlifedrb.notebook_notes WHERE user_id = $1 GROUP BY kind, archived',
        [userId],
      ),
    );
    const out = { total: 0, conversar: 0, anotar: 0, ideia: 0, archived: 0 };
    for (const r of rows) {
      if (r.archived) {
        out.archived += r.n;
        continue;
      }
      out[r.kind] += r.n;
      out.total += r.n;
    }
    return out;
  }

  async get(userId: string, id: string) {
    if (!UUID_RE.test(id)) throw notFound('Registro');
    const row = await this.ctx.adb.asService((db) =>
      db.get<NoteRow>(`SELECT ${COLS} FROM planlifedrb.notebook_notes WHERE id = $1 AND user_id = $2`, [id, userId]),
    );
    if (!row) throw notFound('Registro');
    return toNote(row);
  }

  async create(userId: string, body: unknown) {
    const input = createNoteSchema.parse(body ?? {});
    const now = nowIso(this.ctx);
    const row = await this.ctx.adb.asService((db) =>
      db.get<NoteRow>(
        `INSERT INTO planlifedrb.notebook_notes (id, user_id, title, body, kind, pinned, archived, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, false, $7, $7) RETURNING ${COLS}`,
        [randomUUID(), userId, input.title, input.body, input.kind, input.pinned, now],
      ),
    );
    return toNote(row!);
  }

  async update(userId: string, id: string, body: unknown) {
    const patch = updateNoteSchema.parse(body ?? {});
    if (!UUID_RE.test(id)) throw notFound('Registro');
    const sets: string[] = [];
    const params: unknown[] = [];
    const col = { title: 'title', body: 'body', kind: 'kind', pinned: 'pinned', archived: 'archived' } as const;
    for (const key of Object.keys(col) as (keyof typeof col)[]) {
      if (patch[key] === undefined) continue;
      params.push(patch[key]);
      sets.push(`${col[key]} = $${params.length}`);
    }
    params.push(nowIso(this.ctx));
    sets.push(`updated_at = $${params.length}`);
    params.push(id, userId);
    const row = await this.ctx.adb.asService((db) =>
      db.get<NoteRow>(
        `UPDATE planlifedrb.notebook_notes SET ${sets.join(', ')} WHERE id = $${params.length - 1} AND user_id = $${params.length} RETURNING ${COLS}`,
        params,
      ),
    );
    if (!row) throw notFound('Registro');
    return toNote(row);
  }

  async delete(userId: string, id: string) {
    if (!UUID_RE.test(id)) throw notFound('Registro');
    const rows = await this.ctx.adb.asService((db) =>
      db.all<{ id: string }>('DELETE FROM planlifedrb.notebook_notes WHERE id = $1 AND user_id = $2 RETURNING id', [id, userId]),
    );
    if (!rows.length) throw notFound('Registro');
  }
}
