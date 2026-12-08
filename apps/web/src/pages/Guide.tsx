import {
  Bell,
  CalendarDays,
  ChevronDown,
  CircleHelp,
  Compass,
  House,
  Keyboard,
  LockKeyhole,
  type LucideIcon,
  Search,
  Settings,
  Sparkles,
  Wallet,
  X,
} from 'lucide-react';
import { type KeyboardEvent, useCallback, useMemo, useState } from 'react';
import GUIA_MD from '../../../../docs/produto/guia.md?raw';
import { HabitsIcon, tile } from '../components/icons';
import { Blocks, type MdOptions } from '../components/Markdown';
import { DocsPageLoading } from '../components/PageLoading';
import { PageHeader } from '../components/PageHeader';
import { PdSection, Toc, useAnchorNav } from '../components/ProdutoLayout';
import type { FlagState } from '../lib/flags';
import { type FaqItem, buildDoc, formatBuiltAt, normalizeSearch, splitByH3 } from '../lib/produto-md';
import { useAppInfo, useFlags } from '../lib/useAppInfo';
import '../styles/produto.css';

const SECTION_ICON: Record<string, [LucideIcon, string]> = {
  'primeiros-passos': [Compass, 'var(--tint)'],
  atalhos: [Keyboard, 'var(--label-2)'],
  inicio: [House, 'var(--tint)'],
  rotina: [CalendarDays, 'var(--c-routine)'],
  habitos: [HabitsIcon, 'var(--c-habits-ring)'],
  financas: [Wallet, 'var(--c-finance-ring)'],
  cofre: [LockKeyhole, 'var(--c-vault-ring)'],
  avisos: [Bell, 'var(--c-red-ring)'],
  'assistente-de-ia': [Sparkles, 'var(--tint-fill)'],
  ajustes: [Settings, 'var(--label-2)'],
  faq: [CircleHelp, 'var(--c-recurring-ring)'],
};

/** Dúvidas de acesso rápido no topo (as que mais travam o uso). Ids = âncoras do FAQ. */
const QUICK = [
  'por-que-o-cofre-trancou-sozinho',
  'esqueci-a-palavra-mestre-do-cofre-como-recupero',
  'perdi-ou-troquei-de-celular-como-abro-o-cofre',
  'o-assistente-de-ia-ve-minhas-senhas',
  'como-funciona-a-meta-semanal-em-porcentagem',
  'minha-sequencia-zerou-por-que',
];

const FAQ_ID = 'faq';

function sectionIcon(id: string) {
  const entry = SECTION_ICON[id];
  if (!entry) return null;
  const [Icon, color] = entry;
  return (
    <span className="icon-tile" style={tile(color)}>
      <Icon size={16} />
    </span>
  );
}

/** Página /guide: guia do usuário com FAQ (docs/produto/guia.md). */
export function GuidePage() {
  // Trechos marcados com `<!-- flag: x -->` dependem do estado das flags: espera a API responder (ou
  // cair no padrão do canal) para não mostrar e depois esconder a seção do assistente, por exemplo.
  const flags = useFlags();
  if (!flags) return <DocsPageLoading title="Guia de uso" />;
  return <GuideContent flags={flags} />;
}

function GuideContent({ flags }: { flags: FlagState }) {
  const { server, front } = useAppInfo();
  const info = server ?? front;
  const doc = useMemo(
    () => buildDoc(GUIA_MD, { version: info.version, build: info.build, channel: info.channel, date: formatBuiltAt(info.builtAt) }, flags),
    [info.version, info.build, info.channel, info.builtAt, flags],
  );
  const faqSection = doc.sections.find((s) => s.id === FAQ_ID);
  const faq = useMemo(() => (faqSection ? splitByH3(faqSection.blocks) : { intro: [], items: [] as FaqItem[] }), [faqSection]);

  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const [query, setQuery] = useState('');
  const toggle = (id: string) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  // Âncora de um item do FAQ na URL: limpa a busca (para ele aparecer) e expande.
  const onTarget = useCallback(
    (id: string) => {
      if (!faq.items.some((i) => i.id === id)) return;
      setQuery('');
      setOpen((s) => (s.has(id) ? s : new Set(s).add(id)));
    },
    [faq.items],
  );
  const go = useAnchorNav(onTarget);
  const opts: MdOptions = { onAnchor: go };
  const quick = QUICK.map((id) => faq.items.find((i) => i.id === id)).filter((x): x is FaqItem => !!x);
  const toc = doc.sections.map((s) => ({ id: s.id, title: s.id === FAQ_ID ? 'Perguntas frequentes' : s.title }));

  return (
    <main className="page pd-page">
      <PageHeader title={doc.title || 'Guia de uso'} sub="Como usar cada área do PlanLifeDRB e respostas rápidas" />

      <section className="card pd-section pd-hero" aria-label="Apresentação">
        <Blocks blocks={doc.intro} opts={opts} />
        {quick.length > 0 && (
          <div className="pd-quick">
            <p className="pd-toc-label">Dúvidas rápidas</p>
            <ul>
              {quick.map((q) => (
                <li key={q.id}>
                  <a
                    href={`#${q.id}`}
                    onClick={(e) => {
                      e.preventDefault();
                      go(q.id);
                    }}
                  >
                    <CircleHelp size={14} aria-hidden />
                    {q.question}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <div className="pd-layout">
        <Toc entries={toc} onGo={go} />
        <div className="pd-content">
          {doc.sections.map((s) =>
            s.id === FAQ_ID ? (
              <PdSection key={s.id} id={s.id} title="Perguntas frequentes" icon={sectionIcon(s.id)}>
                <Blocks blocks={faq.intro} opts={opts} />
                <Faq items={faq.items} open={open} toggle={toggle} query={query} setQuery={setQuery} opts={opts} />
              </PdSection>
            ) : (
              <PdSection key={s.id} id={s.id} title={s.title} icon={sectionIcon(s.id)}>
                <Blocks blocks={s.blocks} opts={opts} label={s.title} />
              </PdSection>
            ),
          )}
        </div>
      </div>
    </main>
  );
}

/** FAQ em acordeão acessível: button + aria-expanded, setas/Home/End entre perguntas, busca por texto. */
function Faq({
  items,
  open,
  toggle,
  query,
  setQuery,
  opts,
}: {
  items: FaqItem[];
  open: Set<string>;
  toggle: (id: string) => void;
  query: string;
  setQuery: (q: string) => void;
  opts: MdOptions;
}) {
  const words = normalizeSearch(query).split(' ').filter(Boolean);
  const shown = words.length ? items.filter((i) => words.every((w) => i.search.includes(w))) : items;

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    const buttons = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('.pd-faq-q')];
    const idx = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (idx < 0) return;
    e.preventDefault();
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? buttons.length - 1 : (idx + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
    buttons[next]?.focus();
  };

  return (
    <>
      <label className="pd-search">
        <Search size={16} aria-hidden />
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar nas perguntas (ex.: cofre, sequência)" aria-label="Buscar nas perguntas frequentes" />
        {query && (
          <button type="button" className="icon-btn sm" aria-label="Limpar busca" onClick={() => setQuery('')}>
            <X size={14} />
          </button>
        )}
      </label>
      <p className="sr-only" role="status" aria-live="polite">
        {words.length ? `${shown.length} ${shown.length === 1 ? 'pergunta encontrada' : 'perguntas encontradas'}` : ''}
      </p>
      {shown.length === 0 ? (
        <p className="secondary callout pd-faq-empty">Nenhuma pergunta encontrada para “{query}”. Tente outra palavra.</p>
      ) : (
        <div className="pd-faq" onKeyDown={onKeyDown}>
          {shown.map((it) => {
            const isOpen = open.has(it.id);
            return (
              <div key={it.id} id={it.id} className={`pd-faq-item${isOpen ? ' open' : ''}`} tabIndex={-1}>
                <h3>
                  <button type="button" className="pd-faq-q" id={`${it.id}-q`} aria-expanded={isOpen} aria-controls={`${it.id}-r`} onClick={() => toggle(it.id)}>
                    <span>{it.question}</span>
                    <ChevronDown size={16} aria-hidden />
                  </button>
                </h3>
                <div className="pd-faq-panel" id={`${it.id}-r`} role="region" aria-labelledby={`${it.id}-q`} inert={!isOpen || undefined}>
                  <div className="pd-faq-a">
                    <Blocks blocks={it.blocks} opts={opts} label={it.question} />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
