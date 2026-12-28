import { ArrowRight, Code2, Database, FileCode2, Pause, Play, Server, SquareMousePointer, Wrench } from 'lucide-react';
import { type CSSProperties, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useApi } from '../api/hooks';
import type { DocCodeRole, DocField, DocFile, DocScreen, DocScreenSummary, DocSnippet, DocTable, DocTableAccess, DocTableIndexEntry } from '../api/types';
import { PageHeader } from '../components/PageHeader';
import { Sheet, Skeleton } from '../components/ui';
import { fileName, tokenizeLine } from '../lib/code-tokens';
import '../styles/docfiles.css';

/**
 * /docfilescode — tela por tela, campo por campo, com o arquivo e o código atual de cada parte.
 * Conteúdo vem de /api/devdocs (manifesto em apps/api/src/modules/devdocs/manifest.ts), que só
 * responde a quem tem a permissão `docs_codigo` (ADR 0008).
 */

const iv = (i: number) => ({ ['--i' as string]: i }) as CSSProperties;
const TOUR_MS = 2800;
const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

const ROLE: Record<DocCodeRole, { label: string; icon: typeof Code2 }> = {
  tela: { label: 'Tela', icon: SquareMousePointer },
  rota: { label: 'Rota', icon: Server },
  serviço: { label: 'Serviço', icon: Wrench },
  apoio: { label: 'Apoio', icon: FileCode2 },
};

const FRAME_LABEL = { page: 'Página', panel: 'Painel', sheet: 'Folha' } as const;

const ACCESS: Record<DocTableAccess, { label: string; cls: string }> = {
  lê: { label: 'Lê', cls: 'a-read' },
  grava: { label: 'Grava', cls: 'a-write' },
  'lê e grava': { label: 'Lê e grava', cls: 'a-both' },
};

/** "planlifedrb_dev.events" → "events"; "auth.users" fica como está (é de outro schema). */
const tableName = (t: string) => (t.startsWith('planlifedrb') ? t.slice(t.indexOf('.') + 1) : t);
const schemaOf = (tables: DocTable[]) => tables.find((t) => t.table.startsWith('planlifedrb'))?.table.split('.')[0];

export function DocFilesCodePage() {
  const [params, setParams] = useSearchParams();
  const screens = useApi<DocScreenSummary[]>('/devdocs/screens');
  const byTable = params.get('visao') === 'tabelas';
  const screenId = byTable ? null : (params.get('tela') ?? screens.data?.[0]?.id ?? null);
  const pick = (id: string) => setParams({ tela: id }, { replace: true });

  return (
    <main className="page dfc">
      <PageHeader title="Código por tela" sub="Tela por tela, campo por campo: o arquivo de cada parte e o código como está agora." />
      {screens.isError ? (
        <section className="card rt-error" role="alert">
          <span className="grow">Não deu para carregar a documentação. Confira se o seu usuário tem a permissão.</span>
          <button className="btn sm" onClick={() => void screens.refetch()}>
            Tentar de novo
          </button>
        </section>
      ) : (
        <div className="dfc-layout">
          <nav className="dfc-nav card" aria-label="Telas">
            <button className={`dfc-nav-item dfc-nav-tables${byTable ? ' on' : ''}`} onClick={() => setParams({ visao: 'tabelas' }, { replace: true })} aria-current={byTable ? 'page' : undefined}>
              <span className="dfc-nav-title">
                <Database size={14} aria-hidden /> Tabelas do banco
              </span>
              <span className="caption secondary">onde cada dado fica e quem lê ou grava</span>
            </button>
            {!screens.data
              ? [0, 1, 2, 3, 4].map((i) => <Skeleton key={i} h={44} r={12} />)
              : screens.data.map((s, i) => (
                  <button key={s.id} className={`dfc-nav-item${s.id === screenId ? ' on' : ''}`} style={iv(i)} onClick={() => pick(s.id)} aria-current={s.id === screenId ? 'page' : undefined}>
                    <span className="dfc-nav-title">{s.title}</span>
                    <span className="caption secondary">
                      {s.route} · {s.fieldCount} campos{s.tables.length > 0 && ` · ${s.tables.length} tabelas`}
                    </span>
                  </button>
                ))}
          </nav>
          {byTable ? <TablesView /> : screenId && <ScreenView key={screenId} id={screenId} summary={screens.data?.find((s) => s.id === screenId)} />}
        </div>
      )}
    </main>
  );
}

function ScreenView({ id, summary }: { id: string; summary?: DocScreenSummary }) {
  const [params, setParams] = useSearchParams();
  const screen = useApi<DocScreen>(`/devdocs/screens/${id}`);
  const fields = screen.data?.fields ?? [];
  const fieldId = params.get('campo') ?? fields[0]?.id;
  const field = fields.find((f) => f.id === fieldId) ?? fields[0];
  const [touring, setTouring] = useState(() => !reducedMotion() && !params.get('campo'));

  const select = (fid: string, fromUser = true) => {
    if (fromUser) setTouring(false);
    setParams({ tela: id, campo: fid }, { replace: true });
  };

  // Tour: percorre os campos sozinho até a pessoa clicar em algum.
  useEffect(() => {
    if (!touring || fields.length < 2) return;
    const t = setInterval(() => {
      const i = fields.findIndex((f) => f.id === field?.id);
      select(fields[(i + 1) % fields.length]!.id, false);
    }, TOUR_MS);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [touring, field?.id, fields.length]);

  if (screen.isError) {
    return (
      <section className="card rt-error" role="alert">
        <span className="grow">Não deu para carregar esta tela.</span>
        <button className="btn sm" onClick={() => void screen.refetch()}>
          Tentar de novo
        </button>
      </section>
    );
  }
  if (!screen.data) {
    return (
      <div className="dfc-main" aria-busy="true">
        <Skeleton h={120} r={22} />
        <Skeleton h={360} r={22} />
      </div>
    );
  }
  const s = screen.data;
  return (
    <div className="dfc-main">
      <header className="card dfc-head">
        <div className="grow">
          <h2 className="title2">{s.title}</h2>
          <p className="secondary">{s.summary}</p>
          <div className="dfc-pills">
            <span className="pill">{s.route}</span>
            <span className="pill">{FRAME_LABEL[s.frame]}</span>
            {(summary?.files ?? []).filter((f) => f.startsWith('apps/web')).map((f) => (
              <span key={f} className="pill dfc-file-pill">
                <FileCode2 size={12} aria-hidden /> {fileName(f)}
              </span>
            ))}
          </div>
          <ScreenTables tables={s.tables} />
        </div>
        <button className={`btn glass sm${touring ? ' on' : ''}`} onClick={() => setTouring(!touring)} aria-pressed={touring}>
          {touring ? <Pause size={14} /> : <Play size={14} />} {touring ? 'Pausar tour' : 'Tour pelos campos'}
        </button>
      </header>

      <section className="dfc-stage">
        <Wireframe screen={s} selected={field?.id} onSelect={select} />
        <ol className="dfc-fields card" aria-label="Campos da tela">
          {s.fields.map((f, i) => (
            <li key={f.id}>
              <button className={`dfc-field${f.id === field?.id ? ' on' : ''}`} style={iv(i)} onClick={() => select(f.id)} aria-current={f.id === field?.id ? 'true' : undefined}>
                <span className="dfc-field-n num">{i + 1}</span>
                <span className="grow">
                  <span className="dfc-field-label">{f.label}</span>
                  <span className="caption secondary">{fileName(f.code[0]?.file ?? '')}</span>
                </span>
                {f.api && <span className={`dfc-method m-${f.api.method.toLowerCase()}`}>{f.api.method}</span>}
              </button>
            </li>
          ))}
        </ol>
      </section>

      {field && <FieldCode key={field.id} field={field} index={s.fields.indexOf(field)} always={s.alwaysTables} />}
    </div>
  );
}

/** Resumo no cabeçalho: cada tabela que a tela usa, uma vez, com o que ela faz nela. */
function ScreenTables({ tables }: { tables: DocTable[] }) {
  if (tables.length === 0) return null;
  const schema = schemaOf(tables);
  return (
    <div className="dfc-tables-head">
      <span className="caption secondary">
        <Database size={12} aria-hidden /> Tabelas desta tela{schema && <> · schema <code>{schema}</code></>}
      </span>
      <ul className="dfc-pills" aria-label="Tabelas desta tela">
        {tables.map((t) => (
          <li key={t.table} className="pill dfc-table-pill" title={t.what}>
            <code>{tableName(t.table)}</code>
            <span className={`dfc-access ${ACCESS[t.access].cls}`}>{ACCESS[t.access].label}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Desenho animado da tela: um bloco por campo, na ordem do manifesto; o selecionado pulsa. */
function Wireframe({ screen, selected, onSelect }: { screen: DocScreen; selected?: string; onSelect: (id: string) => void }) {
  return (
    <div className={`dfc-frame frame-${screen.frame}`} aria-label={`Desenho da tela ${screen.title}`} role="group">
      <div className="dfc-device">
        <div className="dfc-device-bar">
          <i />
          <i />
          <i />
          <span className="caption">{screen.route}</span>
        </div>
        <div className="dfc-canvas">
          {screen.frame !== 'page' && <div className="dfc-ghost" aria-hidden />}
          <div className="dfc-surface">
            <div className="dfc-surface-title">{screen.title}</div>
            {screen.fields.map((f, i) => (
              <button
                key={f.id}
                type="button"
                className={`dfc-block k-${f.kind}${f.id === selected ? ' on' : ''}`}
                style={iv(i)}
                onClick={() => onSelect(f.id)}
                aria-label={`${i + 1}. ${f.label}`}
                aria-pressed={f.id === selected}
              >
                <span className="dfc-block-n num">{i + 1}</span>
                <BlockBody field={f} />
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function BlockBody({ field: f }: { field: DocField }) {
  switch (f.kind) {
    case 'button':
      return <span className="b-btn">{f.label}</span>;
    case 'input':
    case 'select':
    case 'textarea':
      return (
        <span className="b-field">
          <span className="b-label">{f.label}</span>
          <span className="b-box">
            <span className="b-caret" />
            {f.kind === 'select' && <span className="b-chev">▾</span>}
          </span>
        </span>
      );
    case 'toggle':
      return (
        <span className="b-toggle">
          <span className="b-switch" />
          {f.label}
        </span>
      );
    case 'list':
      return (
        <span className="b-list">
          <span className="b-label">{f.label}</span>
          {[0, 1, 2].map((r) => (
            <span key={r} className="b-row" style={iv(r)} />
          ))}
        </span>
      );
    case 'chart':
      return (
        <span className="b-chart">
          <span className="b-label">{f.label}</span>
          <span className="b-bars">
            {[40, 70, 55, 90, 65, 80].map((h, r) => (
              <span key={r} style={{ ...iv(r), ['--h' as string]: `${h}%` } as CSSProperties} />
            ))}
          </span>
        </span>
      );
    case 'kpi':
      return (
        <span className="b-kpis">
          {[0, 1, 2].map((r) => (
            <span key={r} className="b-kpi" style={iv(r)}>
              <b />
              <i />
            </span>
          ))}
          <span className="b-label">{f.label}</span>
        </span>
      );
    case 'nav':
      return (
        <span className="b-nav">
          {[0, 1, 2, 3, 4].map((r) => (
            <span key={r} style={iv(r)} />
          ))}
          <span className="b-label">{f.label}</span>
        </span>
      );
    case 'title':
      return <span className="b-title">{f.label}</span>;
    case 'card':
      return (
        <span className="b-card">
          <span className="b-label">{f.label}</span>
          <span className="b-line" />
          <span className="b-line short" />
        </span>
      );
    default:
      return <span className="b-text">{f.label}</span>;
  }
}

/** Campo selecionado: o que faz, a chamada à API e o código de cada arquivo envolvido. */
function FieldCode({ field, index, always }: { field: DocField; index: number; always: DocTable[] }) {
  const [tab, setTab] = useState(0);
  const [fullFile, setFullFile] = useState<DocSnippet | null>(null);
  const snip = field.code[tab] ?? field.code[0];
  return (
    <section className="card dfc-code" aria-label={`Código do campo ${field.label}`}>
      <header className="dfc-code-head">
        <span className="dfc-field-n num">{index + 1}</span>
        <div className="grow">
          <h3 className="headline">{field.label}</h3>
          <p className="secondary callout">{field.what}</p>
        </div>
      </header>

      <ol className="dfc-flow" aria-label="Caminho do campo até o banco">
        {field.code.map((c, i) => {
          const R = ROLE[c.role];
          return (
            <li key={`${c.file}:${c.anchor}`} style={iv(i)}>
              {i > 0 && <ArrowRight size={14} className="dfc-flow-arrow" aria-hidden />}
              <button className={`dfc-flow-step${i === tab ? ' on' : ''}`} onClick={() => setTab(i)} aria-pressed={i === tab}>
                <R.icon size={14} aria-hidden />
                <span>
                  <span className="caption secondary">{R.label}</span>
                  <span className="dfc-flow-file">{fileName(c.file)}</span>
                </span>
              </button>
              {i === 0 && field.api && (
                <>
                  <ArrowRight size={14} className="dfc-flow-arrow" aria-hidden />
                  <span className="dfc-flow-api">
                    <span className={`dfc-method m-${field.api.method.toLowerCase()}`}>{field.api.method}</span>
                    <code>{field.api.path}</code>
                  </span>
                </>
              )}
            </li>
          );
        })}
      </ol>

      {field.tables && <FieldTables tables={field.tables} always={field.api ? always : []} />}

      {snip && (
        <div className="dfc-snippet">
          <div className="dfc-snippet-bar">
            <code className="grow">
              {snip.file}
              {snip.found && <span className="secondary">:{snip.startLine}</span>}
            </code>
            <button className="btn plain sm" onClick={() => setFullFile(snip)} disabled={!snip.found}>
              Arquivo inteiro
            </button>
          </div>
          {snip.found ? (
            <CodeBlock code={snip.code} startLine={snip.startLine} highlight={snip.startLine} />
          ) : (
            <p className="form-error dfc-missing">O trecho “{snip.anchor}” não foi encontrado no arquivo atual.</p>
          )}
        </div>
      )}

      {fullFile && <FileSheet snippet={fullFile} onClose={() => setFullFile(null)} />}
    </section>
  );
}

/** Tabelas do banco que o campo lê e grava, com o que cada uma guarda: para ajustar e dar suporte. */
function FieldTables({ tables, always }: { tables: DocTable[]; always: DocTable[] }) {
  return (
    <section className="dfc-tables" aria-label="Tabelas no banco">
      <h4 className="caption secondary dfc-tables-title">
        <Database size={14} aria-hidden /> Tabelas no banco
      </h4>
      {tables.length === 0 ? (
        <p className="secondary callout">Não usa o banco: o resultado é calculado na hora ou fica guardado no aparelho.</p>
      ) : (
        <ul className="dfc-table-list">
          {tables.map((t, i) => (
            <li key={`${t.table}:${t.access}`} style={iv(i)}>
              <code className="dfc-table-name">{t.table}</code>
              <span className={`dfc-access ${ACCESS[t.access].cls}`}>{ACCESS[t.access].label}</span>
              <span className="caption secondary grow">
                {t.note && <b>{t.note}. </b>}
                {t.what}
              </span>
              <Columns columns={t.columns} />
            </li>
          ))}
        </ul>
      )}
      {always.length > 0 && (
        <p className="caption secondary">
          Toda chamada logada também usa{' '}
          {always.map((t, i) => (
            <span key={t.table}>
              {i > 0 && ' e '}
              <code>{tableName(t.table)}</code> ({t.note})
            </span>
          ))}
          .
        </p>
      )}
    </section>
  );
}

/** Colunas da tabela, fechadas por padrão para não pesar a lista. */
function Columns({ columns }: { columns: string[] }) {
  if (columns.length === 0) return null;
  return (
    <details className="dfc-cols">
      <summary className="caption secondary">Colunas ({columns.length})</summary>
      <code>{columns.join(', ')}</code>
    </details>
  );
}

/** Visão por tabela: o que cada uma guarda, as colunas e todos os campos que leem ou gravam nela. */
function TablesView() {
  const [params, setParams] = useSearchParams();
  const index = useApi<DocTableIndexEntry[]>('/devdocs/tables');
  const [q, setQ] = useState(params.get('tabela') ?? '');
  const term = q.trim().toLowerCase();
  const list = (index.data ?? []).filter(
    (t) => !term || t.table.toLowerCase().includes(term) || t.columns.some((c) => c.toLowerCase().includes(term)) || t.what.toLowerCase().includes(term),
  );
  const schema = schemaOf((index.data ?? []).map((t) => ({ ...t, access: 'lê' as const })));
  if (index.isError) {
    return (
      <section className="card rt-error" role="alert">
        <span className="grow">Não deu para carregar as tabelas.</span>
        <button className="btn sm" onClick={() => void index.refetch()}>
          Tentar de novo
        </button>
      </section>
    );
  }
  return (
    <div className="dfc-main">
      <header className="card dfc-head">
        <div className="grow">
          <h2 className="title2">Tabelas do banco</h2>
          <p className="secondary">
            O que cada tabela guarda, as colunas e cada campo de tela que lê ou grava nela{schema && <> (schema <code>{schema}</code>)</>}. Busque pelo nome da tabela ou de uma coluna.
          </p>
          <label className="field dfc-table-search">
            <span className="caption secondary">Buscar tabela ou coluna</span>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ex.: api_keys, key_hash, fuso" />
          </label>
        </div>
      </header>
      {!index.data ? (
        <Skeleton h={360} r={22} />
      ) : list.length === 0 ? (
        <p className="secondary">Nenhuma tabela com “{q}”.</p>
      ) : (
        <ul className="dfc-index">
          {list.map((t, i) => (
            <li key={t.table} className="card dfc-index-item" style={iv(i)}>
              <h3 className="headline">
                <code>{t.table}</code>
              </h3>
              <p className="secondary callout">{t.what}</p>
              <p className="caption secondary">
                Colunas: <code>{t.columns.join(', ')}</code>
              </p>
              {t.always && <p className="caption secondary">Usada em toda chamada logada à API.</p>}
              {t.usedBy.length > 0 && (
                <ul className="dfc-table-list" aria-label={`Onde ${tableName(t.table)} é usada`}>
                  {t.usedBy.map((u) => (
                    <li key={`${u.screenId}.${u.fieldId}`}>
                      <button className="btn plain sm" onClick={() => setParams({ tela: u.screenId, campo: u.fieldId }, { replace: true })}>
                        {u.screenTitle} › {u.fieldLabel}
                      </button>
                      <span className={`dfc-access ${ACCESS[u.access].cls}`}>{ACCESS[u.access].label}</span>
                      {u.note && <span className="caption secondary grow">{u.note}</span>}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function FileSheet({ snippet, onClose }: { snippet: DocSnippet; onClose: () => void }) {
  const file = useApi<DocFile>(`/devdocs/file?arquivo=${encodeURIComponent(snippet.file)}`);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!file.data) return;
    box.current?.querySelector(`[data-line="${snippet.startLine}"]`)?.scrollIntoView({ block: 'center' });
  }, [file.data, snippet.startLine]);
  return (
    <Sheet title={fileName(snippet.file)} onClose={onClose} wide>
      <p className="caption secondary dfc-sheet-path">
        <code>{snippet.file}</code> · {file.data ? `${file.data.lineCount} linhas` : 'carregando…'}
      </p>
      <div ref={box} className="dfc-file">
        {file.data ? (
          <CodeBlock code={file.data.code} startLine={1} highlight={snippet.startLine} highlightTo={snippet.endLine} />
        ) : file.isError ? (
          <p className="form-error">Não deu para abrir o arquivo.</p>
        ) : (
          <Skeleton h={300} r={12} />
        )}
      </div>
    </Sheet>
  );
}

function CodeBlock({ code, startLine, highlight, highlightTo }: { code: string; startLine: number; highlight?: number; highlightTo?: number }) {
  const lines = useMemo(() => code.split('\n').map(tokenizeLine), [code]);
  return (
    <pre className="dfc-pre" tabIndex={0}>
      <code>
        {lines.map((tokens, i) => {
          const n = startLine + i;
          const hot = highlight !== undefined && n >= highlight && n <= (highlightTo ?? highlight);
          return (
            <span key={i} className={`dfc-line${hot ? ' hot' : ''}`} data-line={n}>
              <span className="dfc-ln" aria-hidden>
                {n}
              </span>
              <span className="dfc-lc">
                {tokens.map((t, j) =>
                  t.kind === 'plain' ? (
                    t.text
                  ) : (
                    <span key={j} className={`tk-${t.kind}`}>
                      {t.text}
                    </span>
                  ),
                )}
                {'\n'}
              </span>
            </span>
          );
        })}
      </code>
    </pre>
  );
}
