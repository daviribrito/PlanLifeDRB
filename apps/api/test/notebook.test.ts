import { afterEach, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp } from './helpers.js';

let t: TestApp;
afterEach(async () => t?.close());

interface Note {
  id: string;
  title: string;
  body: string;
  kind: 'conversar' | 'anotar' | 'ideia';
  pinned: boolean;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}

const create = async (payload: Record<string, unknown> = {}, token?: string) =>
  t.req({ method: 'POST', url: '/api/notebook/notes', payload, token });
const list = async (qs = '', token?: string) => (await t.req({ method: 'GET', url: `/api/notebook/notes${qs}`, token })).json() as Promise<Note[]>;

describe('Caderno Preto', () => {
  it('cria uma página vazia com os padrões (tipo anotar, sem fixar, fora do arquivo)', async () => {
    t = await createTestApp();
    const res = await create();
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ title: '', body: '', kind: 'anotar', pinned: false, archived: false });
    expect(await list()).toHaveLength(1);
  });

  it('cria, lê, edita e exclui', async () => {
    t = await createTestApp();
    const n = (await create({ title: 'Falar com a Ana', body: 'Sobre o orçamento do site', kind: 'conversar' })).json() as Note;
    const got = (await t.req({ method: 'GET', url: `/api/notebook/notes/${n.id}` })).json() as Note;
    expect(got).toMatchObject({ title: 'Falar com a Ana', kind: 'conversar' });

    const upd = await t.req({ method: 'PATCH', url: `/api/notebook/notes/${n.id}`, payload: { body: 'Orçamento e prazo', pinned: true } });
    expect(upd.statusCode).toBe(200);
    expect(upd.json()).toMatchObject({ title: 'Falar com a Ana', body: 'Orçamento e prazo', pinned: true });

    const del = await t.req({ method: 'DELETE', url: `/api/notebook/notes/${n.id}` });
    expect(del.statusCode).toBe(204);
    expect((await t.req({ method: 'GET', url: `/api/notebook/notes/${n.id}` })).statusCode).toBe(404);
  });

  it('lista fixadas primeiro e depois as editadas por último', async () => {
    t = await createTestApp();
    const a = (await create({ title: 'A' })).json() as Note;
    const b = (await create({ title: 'B' })).json() as Note;
    const c = (await create({ title: 'C' })).json() as Note;
    t.clock.advance(60_000);
    await t.req({ method: 'PATCH', url: `/api/notebook/notes/${a.id}`, payload: { body: 'editada' } });
    await t.req({ method: 'PATCH', url: `/api/notebook/notes/${c.id}`, payload: { pinned: true } });
    const titles = (await list()).map((n) => n.title);
    expect(titles[0]).toBe('C');
    expect(titles.indexOf('A')).toBeLessThan(titles.indexOf('B'));
    expect(b.id).toBeTruthy();
  });

  it('filtra por tipo, busca no título e no texto (curingas viram texto) e separa o arquivo', async () => {
    t = await createTestApp();
    await create({ title: 'App de clínicas', body: 'agenda + WhatsApp', kind: 'ideia' });
    await create({ title: 'Reunião', body: 'levar 50% do sinal', kind: 'conversar' });
    const arq = (await create({ title: 'Velha ideia', kind: 'ideia' })).json() as Note;
    await t.req({ method: 'PATCH', url: `/api/notebook/notes/${arq.id}`, payload: { archived: true } });

    expect((await list('?kind=ideia')).map((n) => n.title)).toEqual(['App de clínicas']);
    expect((await list('?q=whatsapp')).map((n) => n.title)).toEqual(['App de clínicas']);
    expect((await list('?q=50%25')).map((n) => n.title)).toEqual(['Reunião']);
    expect(await list('?q=_')).toHaveLength(0);
    expect((await list('?archived=true')).map((n) => n.title)).toEqual(['Velha ideia']);

    const counts = (await t.req({ method: 'GET', url: '/api/notebook/counts' })).json();
    expect(counts).toEqual({ total: 2, conversar: 1, anotar: 0, ideia: 1, archived: 1 });
  });

  it('valida a entrada (400): tipo inválido, título longo, campo desconhecido e PATCH vazio', async () => {
    t = await createTestApp();
    expect((await create({ kind: 'segredo' })).statusCode).toBe(400);
    expect((await create({ title: 'x'.repeat(201) })).statusCode).toBe(400);
    expect((await create({ title: 'ok', user_id: 'outro' })).statusCode).toBe(400);
    const n = (await create({ title: 'ok' })).json() as Note;
    expect((await t.req({ method: 'PATCH', url: `/api/notebook/notes/${n.id}`, payload: {} })).statusCode).toBe(400);
    expect((await t.req({ method: 'GET', url: '/api/notebook/notes?kind=outro' })).statusCode).toBe(400);
  });

  it('id que não é UUID responde 404, não 500', async () => {
    t = await createTestApp();
    expect((await t.req({ method: 'GET', url: '/api/notebook/notes/abc' })).statusCode).toBe(404);
    expect((await t.req({ method: 'PATCH', url: '/api/notebook/notes/abc', payload: { title: 'x' } })).statusCode).toBe(404);
    expect((await t.req({ method: 'DELETE', url: '/api/notebook/notes/abc' })).statusCode).toBe(404);
  });

  it('um usuário não vê nem mexe nas páginas de outro', async () => {
    t = await createTestApp();
    const mine = (await create({ title: 'Minha' })).json() as Note;
    const other = await t.createOtherUser({ email: 'ana@example.com', name: 'Ana' });
    expect(await list('', other.token)).toHaveLength(0);
    expect((await t.req({ method: 'GET', url: `/api/notebook/notes/${mine.id}`, token: other.token })).statusCode).toBe(404);
    expect((await t.req({ method: 'PATCH', url: `/api/notebook/notes/${mine.id}`, payload: { title: 'x' }, token: other.token })).statusCode).toBe(404);
    expect((await t.req({ method: 'DELETE', url: `/api/notebook/notes/${mine.id}`, token: other.token })).statusCode).toBe(404);
    expect((await list()).map((n) => n.title)).toEqual(['Minha']);
  });

  it('RLS: pelo papel authenticated, cada um só enxerga as próprias páginas', async () => {
    t = await createTestApp();
    await create({ title: 'Minha' });
    const other = await t.createOtherUser({ email: 'ana@example.com', name: 'Ana' });
    const seen = await t.ctx.adb.asUser(other.claims, (db) => db.all<{ title: string }>('SELECT title FROM planlifedrb.notebook_notes', []));
    expect(seen).toHaveLength(0);
  });

  it('sem sessão: 401', async () => {
    t = await createTestApp();
    expect((await t.req({ method: 'GET', url: '/api/notebook/notes', token: null })).statusCode).toBe(401);
  });

  it('funciona no schema de homologação (planlifedrb_dev)', async () => {
    t = await createTestApp({ schema: 'planlifedrb_dev' });
    expect((await create({ title: 'No dev' })).statusCode).toBe(201);
    expect((await list()).map((n) => n.title)).toEqual(['No dev']);
  });
});
