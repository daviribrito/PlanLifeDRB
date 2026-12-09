import { readFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { z } from 'zod';
import { PROJECT_ROOT } from '../../config.js';
import { badRequest, notFound, parse } from '../../lib/errors.js';
import { ALLOWED_FILES, type CodeRef, SCREENS } from './manifest.js';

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

const screenIdSchema = z.object({ id: z.string().regex(/^[a-z0-9-]{1,40}$/, 'Tela inválida') });
// rquivo, não path: o rewrite da Vercel (/api/:path*) injeta um path próprio na query e sobrescreveria o nosso.
const fileQuerySchema = z.object({ arquivo: z.string().min(1).max(200) });

/**
 * Lê o código-fonte atual do repositório para a página /docfilescode.
 * Só abre arquivos citados no manifesto (ALLOWED_FILES): nada de .env, chaves ou caminhos arbitrários.
 */
export class DevDocsService {
  constructor(private readonly root: string = PROJECT_ROOT) {}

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
    }));
  }

  /** Tela com os trechos de código resolvidos a partir do arquivo atual. */
  async getScreen(params: unknown) {
    const { id } = parse(screenIdSchema, params);
    const screen = SCREENS.find((s) => s.id === id);
    if (!screen) throw notFound('Tela');
    const cache = new Map<string, string[]>();
    const fields = await Promise.all(
      screen.fields.map(async (f) => ({ ...f, code: await Promise.all(f.code.map((c) => this.snippet(c, cache))) })),
    );
    return { ...screen, fields };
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
