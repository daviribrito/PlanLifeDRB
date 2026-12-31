import type { NoteKind } from '../api/types';

/** Rótulos dos tipos de página do Caderno Preto (mesma ordem dos filtros). */
export const KIND_LABEL: Record<NoteKind, string> = { conversar: 'Conversar', anotar: 'Anotação', ideia: 'Ideia' };
export const KIND_FILTER_LABEL: Record<NoteKind, string> = { conversar: 'Conversar', anotar: 'Anotações', ideia: 'Ideias' };
export const KINDS: NoteKind[] = ['conversar', 'anotar', 'ideia'];

/** Limites iguais aos da API (notebook.service.ts). */
export const TITLE_MAX = 200;
export const BODY_MAX = 100_000;

/** Título exibido na lista: o título, ou a primeira linha do texto, ou "Página em branco". */
export function noteTitle(title: string, body: string): string {
  const t = title.trim();
  if (t) return t;
  const first = body.split('\n').find((l) => l.trim())?.trim();
  if (first) return first.length > 60 ? `${first.slice(0, 59).trimEnd()}…` : first;
  return 'Página em branco';
}

/** Trecho do texto para a lista: sem a linha que já virou título, espaços colapsados, até `max` caracteres. */
export function noteExcerpt(title: string, body: string, max = 110): string {
  let lines = body.split('\n').map((l) => l.trim()).filter(Boolean);
  if (!title.trim()) lines = lines.slice(1);
  const text = lines.join(' ').replace(/\s+/g, ' ');
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

/** Palavras do texto (título fora). */
export function wordCount(body: string): number {
  const m = body.trim().match(/\S+/g);
  return m ? m.length : 0;
}

/** "agora", "há 5 min", "14:32" (hoje), "ontem", "12 dez" ou "12 dez 2025" (outro ano). */
export function editedLabel(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  const mins = Math.floor((now.getTime() - d.getTime()) / 60_000);
  if (mins < 1) return 'agora';
  if (mins < 60) return `há ${mins} min`;
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((day(now) - day(d)) / 86_400_000);
  if (days <= 0) return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  if (days === 1) return 'ontem';
  const opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' };
  if (d.getFullYear() !== now.getFullYear()) opts.year = 'numeric';
  return d.toLocaleDateString('pt-BR', opts).replace(/\./g, '').replace(/ de /g, ' ');
}

export type SaveState = 'saved' | 'pending' | 'saving' | 'error';

/** Texto curto do estado do salvamento automático. */
export function saveLabel(s: SaveState): string {
  return s === 'saved' ? 'Salvo' : s === 'error' ? 'Não salvou. Tentando de novo…' : 'Salvando…';
}
