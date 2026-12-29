import { useQueryClient } from '@tanstack/react-query';
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Lightbulb,
  Maximize2,
  MessageCircle,
  Minimize2,
  Notebook,
  PenLine,
  Pin,
  PinOff,
  Plus,
  Search,
  Trash2,
  type LucideIcon,
} from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import { api, errorMessage } from '../api/client';
import { useApi } from '../api/hooks';
import type { NotebookCounts, NotebookNote, NoteKind } from '../api/types';
import { PageHeader } from '../components/PageHeader';
import { toast } from '../components/Toast';
import { Empty, Segmented, Sheet, Skeleton } from '../components/ui';
import { BODY_MAX, editedLabel, KIND_FILTER_LABEL, KIND_LABEL, KINDS, noteExcerpt, noteTitle, type SaveState, saveLabel, TITLE_MAX, wordCount } from '../lib/notebook';

const KIND_ICON: Record<NoteKind, LucideIcon> = { conversar: MessageCircle, anotar: PenLine, ideia: Lightbulb };
type Filter = 'todas' | NoteKind;

/** Relê só o que é do caderno (lista e contagens): salvar a cada pausa não deve recarregar o app inteiro. */
function useRefreshNotebook() {
  const qc = useQueryClient();
  return useCallback(() => qc.invalidateQueries({ predicate: (q) => typeof q.queryKey[0] === 'string' && q.queryKey[0].startsWith('/notebook') }), [qc]);
}

export function NotebookPage() {
  const [params, setParams] = useSearchParams();
  const openId = params.get('p');
  const [filter, setFilter] = useState<Filter>('todas');
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const refresh = useRefreshNotebook();

  // A busca espera uma pausa curta na digitação antes de ir à API.
  useEffect(() => {
    const id = setTimeout(() => setQuery(q.trim()), 250);
    return () => clearTimeout(id);
  }, [q]);

  const qs = new URLSearchParams();
  if (showArchived) qs.set('archived', 'true');
  if (filter !== 'todas') qs.set('kind', filter);
  if (query) qs.set('q', query);
  const qsText = qs.toString();
  const list = useApi<NotebookNote[]>(`/notebook/notes${qsText ? `?${qsText}` : ''}`);
  const counts = useApi<NotebookCounts>('/notebook/counts');
  const open = useApi<NotebookNote>(openId ? `/notebook/notes/${openId}` : null);

  const select = (id: string | null) => {
    const next = new URLSearchParams(params);
    if (id) next.set('p', id);
    else next.delete('p');
    setParams(next, { replace: !!openId && !!id });
  };

  const [creating, setCreating] = useState(false);
  const createNote = async () => {
    setCreating(true);
    try {
      const n = await api<NotebookNote>('/notebook/notes', { method: 'POST', body: { kind: filter === 'todas' ? 'anotar' : filter } });
      setShowArchived(false);
      await refresh();
      select(n.id);
    } catch (e) {
      toast(errorMessage(e), 'error');
    } finally {
      setCreating(false);
    }
  };

  const c = counts.data;
  const sub = !c
    ? 'Seu caderno pessoal para conversar, anotar e idealizar.'
    : c.total === 0
      ? 'Nada escrito ainda. Comece uma página.'
      : `${c.total} página${c.total > 1 ? 's' : ''}${c.conversar ? ` · ${c.conversar} para conversar` : ''}${c.ideia ? ` · ${c.ideia} ideia${c.ideia > 1 ? 's' : ''}` : ''}`;

  const items = list.data ?? [];
  const filterOptions: { value: Filter; label: string }[] = [
    { value: 'todas', label: 'Todas' },
    ...KINDS.map((k) => ({ value: k as Filter, label: KIND_FILTER_LABEL[k] })),
  ];

  return (
    <main className="page notebook">
      <PageHeader
        title="Caderno Preto"
        sub={sub}
        actions={
          <button className="btn ink" onClick={() => void createNote()} disabled={creating}>
            <Plus size={16} aria-hidden /> Nova página
          </button>
        }
      />

      <div className="nb-layout" data-open={openId ? 'true' : 'false'}>
        <aside className="card nb-side" aria-label="Páginas do caderno">
          <label className="nb-search">
            <Search size={16} aria-hidden />
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar no caderno" aria-label="Buscar no caderno" />
          </label>
          <Segmented<Filter> label="Tipo de página" value={filter} options={filterOptions} onChange={setFilter} />
          {showArchived && <p className="nb-arch-head">Arquivo</p>}

          {list.isLoading ? (
            <div className="nb-skel">
              <Skeleton h={58} r={14} />
              <Skeleton h={58} r={14} />
              <Skeleton h={58} r={14} />
            </div>
          ) : list.isError && !list.data ? (
            <Empty
              icon={<Notebook size={24} />}
              title="Não deu para carregar o caderno agora."
              action={
                <button className="btn glass" onClick={() => list.refetch()}>
                  Tentar de novo
                </button>
              }
            />
          ) : items.length === 0 ? (
            <Empty icon={<Notebook size={24} />} title={query ? 'Nada encontrado' : showArchived ? 'Arquivo vazio' : 'Nenhuma página aqui'}>
              {query ? 'Tente outra palavra.' : showArchived ? 'Páginas arquivadas aparecem aqui.' : 'Use "Nova página" para escrever.'}
            </Empty>
          ) : (
            <ul className="nb-list">
              {items.map((n) => {
                const Icon = KIND_ICON[n.kind];
                const excerpt = noteExcerpt(n.title, n.body);
                return (
                  <li key={n.id}>
                    <button type="button" className="nb-item" aria-current={n.id === openId ? 'true' : undefined} onClick={() => select(n.id)}>
                      <span className={`nb-kind k-${n.kind}`} aria-hidden>
                        <Icon size={14} />
                      </span>
                      <span className="nb-item-text">
                        <span className="nb-item-title">{noteTitle(n.title, n.body)}</span>
                        {excerpt && <span className="nb-item-excerpt">{excerpt}</span>}
                      </span>
                      <span className="nb-item-meta">
                        {n.pinned && <Pin size={12} aria-label="Fixada" />}
                        <span className="caption num">{editedLabel(n.updatedAt)}</span>
                      </span>
                      <span className="sr-only">{KIND_LABEL[n.kind]}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          <button type="button" className="btn ghost sm nb-arch-toggle" onClick={() => setShowArchived((v) => !v)}>
            {showArchived ? (
              <>
                <ArrowLeft size={14} aria-hidden /> Voltar às páginas
              </>
            ) : (
              <>
                <Archive size={14} aria-hidden /> Arquivo{c?.archived ? ` (${c.archived})` : ''}
              </>
            )}
          </button>
        </aside>

        <section className="nb-main" aria-label="Página aberta">
          {!openId ? (
            <div className="nb-paper nb-blank">
              <Notebook size={28} aria-hidden />
              <p className="nb-blank-title">Um lugar quieto para pensar.</p>
              <p>Anote o que quer conversar, guarde ideias e escreva sem distração. Tudo salva sozinho.</p>
              <button className="btn nb-on-paper" onClick={() => void createNote()} disabled={creating}>
                <Plus size={16} aria-hidden /> Começar uma página
              </button>
            </div>
          ) : open.isLoading ? (
            <div className="nb-paper">
              <Skeleton h={36} w="60%" r={10} />
            </div>
          ) : !open.data ? (
            <div className="nb-paper nb-blank">
              <p className="nb-blank-title">Esta página não existe mais.</p>
              <button className="btn nb-on-paper" onClick={() => select(null)}>
                Voltar às páginas
              </button>
            </div>
          ) : (
            <Editor key={open.data.id} note={open.data} onBack={() => select(null)} onGone={() => select(null)} refresh={refresh} />
          )}
        </section>
      </div>
    </main>
  );
}

type Draft = Pick<NotebookNote, 'title' | 'body' | 'kind' | 'pinned' | 'archived'>;

/** Editor de uma página: salvamento automático (pausa de 700 ms), modo foco em tela cheia e exclusão com confirmação. */
function Editor({ note, onBack, onGone, refresh }: { note: NotebookNote; onBack: () => void; onGone: () => void; refresh: () => Promise<void> }) {
  const [draft, setDraft] = useState<Draft>({ title: note.title, body: note.body, kind: note.kind, pinned: note.pinned, archived: note.archived });
  const [state, setState] = useState<SaveState>('saved');
  const [editedAt, setEditedAt] = useState(note.updatedAt);
  const [focus, setFocus] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const pending = useRef<Partial<Draft>>({});
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const caret = useRef<number | null>(null);

  const flush = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const patch = pending.current;
    if (!Object.keys(patch).length) return;
    pending.current = {};
    setState('saving');
    try {
      const saved = await api<NotebookNote>(`/notebook/notes/${note.id}`, { method: 'PATCH', body: patch });
      setEditedAt(saved.updatedAt);
      setState(Object.keys(pending.current).length ? 'pending' : 'saved');
      void refresh();
    } catch {
      // Devolve o que não foi salvo para a próxima tentativa.
      pending.current = { ...patch, ...pending.current };
      setState('error');
      timer.current = setTimeout(() => void flush(), 4000);
    }
  }, [note.id, refresh]);

  const change = (patch: Partial<Draft>, now = false) => {
    setDraft((d) => ({ ...d, ...patch }));
    pending.current = { ...pending.current, ...patch };
    setState('pending');
    if (timer.current) clearTimeout(timer.current);
    if (now) void flush();
    else timer.current = setTimeout(() => void flush(), 700);
  };

  // Ao sair da página (outra nota, outra tela), salva o que ficou pendente.
  const flushRef = useRef(flush);
  flushRef.current = flush;
  useEffect(() => () => void flushRef.current(), []);
  // Fechar a aba com algo por salvar pede confirmação do navegador.
  useEffect(() => {
    if (state === 'saved') return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [state]);

  // Texto cresce com o conteúdo (sem barra de rolagem interna).
  useLayoutEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [draft.body, focus]);

  // Página nova (vazia): o cursor já começa no título.
  const titleRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!note.title && !note.body) titleRef.current?.focus();
  }, [note.title, note.body]);

  // Entrar/sair do modo foco troca o editor de lugar (portal): o cursor volta para onde estava.
  const toggleFocus = () => {
    caret.current = document.activeElement === bodyRef.current ? (bodyRef.current?.selectionStart ?? null) : null;
    setFocus((f) => !f);
  };
  useEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    if (focus || caret.current !== null) {
      el.focus({ preventScroll: !focus });
      const pos = caret.current ?? el.value.length;
      el.setSelectionRange(pos, pos);
    }
    caret.current = null;
  }, [focus]);
  useEffect(() => {
    if (!focus) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        toggleFocus();
      }
    };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [focus]);

  const archive = async () => {
    change({ archived: !draft.archived }, true);
    toast(draft.archived ? 'Página de volta ao caderno' : 'Página arquivada');
  };

  const [deleting, setDeleting] = useState(false);
  const remove = async () => {
    setDeleting(true);
    try {
      if (timer.current) clearTimeout(timer.current);
      pending.current = {};
      await api(`/notebook/notes/${note.id}`, { method: 'DELETE' });
      setState('saved');
      toast('Página excluída');
      await refresh();
      onGone();
    } catch (e) {
      toast(errorMessage(e), 'error');
      setDeleting(false);
    }
  };

  const words = wordCount(draft.body);
  const Icon = KIND_ICON[draft.kind];
  const paper = (
    <div className={`nb-paper nb-editor${focus ? ' is-focus' : ''}`} role={focus ? 'dialog' : undefined} aria-modal={focus || undefined} aria-label={focus ? 'Modo foco' : undefined}>
      <div className="nb-toolbar">
        {!focus && (
          <button type="button" className="icon-btn sm nb-tool nb-back" onClick={onBack} aria-label="Voltar às páginas">
            <ArrowLeft size={16} aria-hidden />
          </button>
        )}
        <div className="nb-kinds" role="group" aria-label="Tipo da página">
          {KINDS.map((k) => {
            const KIcon = KIND_ICON[k];
            return (
              <button key={k} type="button" className={`nb-chip k-${k}`} aria-pressed={draft.kind === k} onClick={() => change({ kind: k }, true)}>
                <KIcon size={14} aria-hidden /> {KIND_LABEL[k]}
              </button>
            );
          })}
        </div>
        <span className="grow" />
        <span className={`nb-save s-${state}`} role="status" aria-live="polite">
          {saveLabel(state)}
        </span>
        {!focus && (
          <>
            <button type="button" className="icon-btn sm nb-tool" onClick={() => change({ pinned: !draft.pinned }, true)} aria-pressed={draft.pinned} aria-label={draft.pinned ? 'Desafixar' : 'Fixar no topo'} title={draft.pinned ? 'Desafixar' : 'Fixar no topo'}>
              {draft.pinned ? <PinOff size={16} aria-hidden /> : <Pin size={16} aria-hidden />}
            </button>
            <button type="button" className="icon-btn sm nb-tool" onClick={() => void archive()} aria-label={draft.archived ? 'Tirar do arquivo' : 'Arquivar'} title={draft.archived ? 'Tirar do arquivo' : 'Arquivar'}>
              {draft.archived ? <ArchiveRestore size={16} aria-hidden /> : <Archive size={16} aria-hidden />}
            </button>
            <button type="button" className="icon-btn sm nb-tool" onClick={() => setConfirmDelete(true)} aria-label="Excluir página" title="Excluir página">
              <Trash2 size={16} aria-hidden />
            </button>
          </>
        )}
        <button type="button" className="icon-btn sm nb-tool" onClick={toggleFocus} aria-label={focus ? 'Sair do modo foco (Esc)' : 'Modo foco'} title={focus ? 'Sair do modo foco (Esc)' : 'Modo foco'}>
          {focus ? <Minimize2 size={16} aria-hidden /> : <Maximize2 size={16} aria-hidden />}
        </button>
      </div>

      <div className="nb-sheet">
        <input
          ref={titleRef}
          className="nb-title"
          value={draft.title}
          maxLength={TITLE_MAX}
          onChange={(e) => change({ title: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              bodyRef.current?.focus();
            }
          }}
          placeholder="Título"
          aria-label="Título da página"
        />
        <p className="nb-meta">
          <Icon size={12} aria-hidden /> {KIND_LABEL[draft.kind]} · editada {editedLabel(editedAt)} · <span className="num">{words}</span> palavra{words === 1 ? '' : 's'}
        </p>
        <textarea
          ref={bodyRef}
          className="nb-body"
          value={draft.body}
          maxLength={BODY_MAX}
          onChange={(e) => change({ body: e.target.value })}
          placeholder={draft.kind === 'conversar' ? 'Com quem e sobre o quê? Os pontos que você quer levar…' : draft.kind === 'ideia' ? 'Solte a ideia. Depois você lapida…' : 'Escreva…'}
          aria-label="Texto da página"
          spellCheck
        />
      </div>
    </div>
  );

  return (
    <>
      {focus ? createPortal(<div className="nb-focus-scrim">{paper}</div>, document.body) : paper}
      {confirmDelete && (
        <Sheet
          title="Excluir esta página?"
          onClose={() => setConfirmDelete(false)}
          dismissible={!deleting}
          initialFocus="[data-cancel]"
          footer={
            <>
              <button className="btn glass" data-cancel onClick={() => setConfirmDelete(false)} disabled={deleting}>
                Cancelar
              </button>
              <button className="btn destructive" onClick={() => void remove()} disabled={deleting}>
                <Trash2 size={16} aria-hidden /> Excluir página
              </button>
            </>
          }
        >
          <p>
            “{noteTitle(draft.title, draft.body)}” sai do caderno de vez. Se quiser só tirar da lista, use Arquivar.
          </p>
        </Sheet>
      )}
    </>
  );
}
