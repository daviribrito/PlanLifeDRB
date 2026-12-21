import { Bell, ChevronDown, Moon, Sun } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { useApi } from '../api/hooks';
import type { Dashboard, User } from '../api/types';
import { useNavLayout } from '../lib/nav-layout';
import { useTheme } from '../lib/theme';
import { useUnread } from './Dock';
import { isActive, NOTIFICATIONS_NAV, PRIMARY_NAV, type NavItem } from './nav';

/** Fundo do app: cor base + 3 manchas radiais desfocadas que derivam devagar (paradas com movimento reduzido). */
export function Backdrop() {
  return (
    <div className="backdrop" aria-hidden>
      <i />
      <i />
      <i />
    </div>
  );
}

function useMedia(query: string) {
  const [on, setOn] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const fn = () => setOn(mq.matches);
    mq.addEventListener('change', fn);
    return () => mq.removeEventListener('change', fn);
  }, [query]);
  return on;
}

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');

/** Contadores das abas, a partir do mesmo /dashboard do Início (mesma chave de cache). */
function useTabBadges(): Record<string, { n: number; label: string }> {
  const d = useApi<Dashboard>('/dashboard', { refetchInterval: 60_000 }).data;
  if (!d) return {};
  const habitsLeft = d.habits.items.filter((h) => h.scheduled && !h.done).length;
  const vault = d.vault.expiredCount + d.vault.expiringCount;
  return {
    '/habitos': { n: habitsLeft, label: `${habitsLeft} ${habitsLeft === 1 ? 'hábito falta' : 'hábitos faltam'} hoje` },
    '/cofre': { n: vault, label: `${vault} ${vault === 1 ? 'senha precisa' : 'senhas precisam'} de troca` },
  };
}

/**
 * Barra superior: marca à esquerda, avatar à direita. Com o menu "superior" (Ajustes → Aparência), no computador
 * (≥ 1024px) mostra também as abas em pílula no centro e, ao lado do avatar, o sino e o tema que antes ficavam no
 * dock (que some nesse modo). Abaixo de 1440px as abas mostram as 3 primeiras e um "Mais" com o resto.
 */
export function TopBar() {
  const me = useApi<User>('/auth/me');
  const name = me.data?.name ?? '';
  const [nav] = useNavLayout();
  const top = nav === 'superior';
  return (
    <header className="topbar">
      <Link to="/" className="brand" aria-label="PlanLifeDRB, ir para o Início">
        {/* Monograma tipográfico provisório: o produto ainda não tem logo (PRODUCT.md). */}
        <span className="brand-mark" aria-hidden>
          P
        </span>
        <span className="brand-name" aria-hidden>
          PlanLife<span>DRB</span>
        </span>
      </Link>
      {top && <PillTabs />}
      <div className="topbar-end">
        {top && <TopActions />}
        <Link to="/config" className="avatar" aria-label={name ? `${name}: abrir Ajustes` : 'Abrir Ajustes'} title={name || undefined}>
          {name ? initials(name) : ''}
        </Link>
      </div>
    </header>
  );
}

/** Sino e tema na barra superior (só no modo "superior", ≥ 1024px; no celular ficam em "Mais" do rodapé). */
function TopActions() {
  const unread = useUnread();
  const { theme, toggle } = useTheme();
  const bellLabel = `Avisos${unread ? `, ${unread} não lidos` : ''}`;
  const themeLabel = theme === 'dark' ? 'Usar tema claro' : 'Usar tema escuro';
  return (
    <div className="topbar-actions">
      <NavLink to={NOTIFICATIONS_NAV.to} className="topbar-btn" aria-label={bellLabel} title={bellLabel}>
        <Bell size={18} aria-hidden />
        {unread > 0 && <span className="dock-dot" aria-hidden />}
      </NavLink>
      <button type="button" className="topbar-btn" onClick={toggle} aria-label={themeLabel} title={themeLabel}>
        {theme === 'dark' ? <Sun size={18} aria-hidden /> : <Moon size={18} aria-hidden />}
      </button>
    </div>
  );
}

/**
 * Abas em pílula. A pílula escura tem as bordas esquerda (--pl) e direita (--pr) animadas
 * separadamente: a borda que vai na frente corre mais rápido, a de trás alcança depois (estica e
 * encolhe). O texto claro da aba ativa é uma cópia das abas recortada por clip-path com as MESMAS
 * variáveis, então o texto muda de cor exatamente na borda da pílula.
 */
function PillTabs() {
  const wide = useMedia('(min-width: 1440px)');
  const { pathname } = useLocation();
  const badges = useTabBadges();
  const shown = wide ? PRIMARY_NAV : PRIMARY_NAV.slice(0, 3);
  const overflow = wide ? [] : PRIMARY_NAV.slice(3);
  const activeOverflow = overflow.find((i) => isActive(i, pathname));
  const activeIdx = shown.findIndex((i) => isActive(i, pathname));
  // Índice no DOM do alvo da pílula: uma aba visível, o "Mais" (se a página ativa está nele) ou nenhum.
  const target = activeIdx >= 0 ? activeIdx : activeOverflow ? shown.length : -1;

  const boxRef = useRef<HTMLDivElement>(null);
  const [geo, setGeo] = useState<{ l: number; r: number; dir: 'left' | 'right' } | null>(null);
  const [ready, setReady] = useState(false);
  const [menu, setMenu] = useState(false);

  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box || target < 0) return;
    const measure = () => {
      const el = box.querySelectorAll<HTMLElement>('[data-tab]')[target];
      if (!el) return;
      // Retângulos, não offsetLeft: o "Mais" fica dentro de .tab-more (outro offsetParent).
      const b = box.getBoundingClientRect();
      const e = el.getBoundingClientRect();
      const l = Math.round(e.left - b.left);
      const r = Math.round(b.right - e.right);
      setGeo((g) => (g && g.l === l && g.r === r ? g : { l, r, dir: g && l < g.l ? 'left' : 'right' }));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(box);
    return () => ro.disconnect();
  }, [target, wide, activeOverflow?.label]);

  // Sem animação na primeira medição (a pílula não "voa" do canto ao carregar).
  useEffect(() => {
    if (!geo || ready) return;
    const id = window.setTimeout(() => setReady(true), 60);
    return () => window.clearTimeout(id);
  }, [geo, ready]);

  useEffect(() => setMenu(false), [pathname, wide]);

  const style = geo ? ({ '--pl': `${geo.l}px`, '--pr': `${geo.r}px` } as CSSProperties) : undefined;
  const label = (i: NavItem) => {
    const b = badges[i.to];
    return (
      <>
        {i.label}
        {b && b.n > 0 && (
          <span className="tab-badge num" aria-hidden>
            {b.n > 99 ? '99+' : b.n}
          </span>
        )}
      </>
    );
  };
  const moreLabel = activeOverflow ? activeOverflow.label : 'Mais';

  return (
    <nav className="tabs-wrap" aria-label="Seções">
      <div
        ref={boxRef}
        className={`tabs${ready ? ' ready' : ''}${target < 0 || !geo ? ' no-active' : ''}`}
        data-dir={geo?.dir}
        style={style}
      >
        <span className="tabs-pill" aria-hidden />
        {shown.map((i) => {
          const b = badges[i.to];
          return (
            <NavLink key={i.to} to={i.to} end={i.end} className="tab" data-tab aria-label={b && b.n > 0 ? `${i.label}, ${b.label}` : undefined}>
              {label(i)}
            </NavLink>
          );
        })}
        {overflow.length > 0 && (
          <div className="tab-more">
            <button
              type="button"
              className={`tab${activeOverflow ? ' active' : ''}`}
              data-tab
              aria-expanded={menu}
              aria-controls="tabs-more-menu"
              aria-current={activeOverflow ? 'page' : undefined}
              onClick={() => setMenu((m) => !m)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setMenu(false);
              }}
            >
              {moreLabel}
              <ChevronDown size={14} aria-hidden />
            </button>
            {menu && <MoreMenu items={overflow} badges={badges} onClose={() => setMenu(false)} />}
          </div>
        )}
        {/* Cópia clara das abas, recortada pela pílula (decorativa). */}
        <span className="tabs-ink" aria-hidden>
          {shown.map((i) => (
            <span key={i.to} className="tab">
              {label(i)}
            </span>
          ))}
          {overflow.length > 0 && (
            <span className="tab">
              {moreLabel}
              <ChevronDown size={14} aria-hidden />
            </span>
          )}
        </span>
      </div>
    </nav>
  );
}

function MoreMenu({ items, badges, onClose }: { items: NavItem[]; badges: Record<string, { n: number; label: string }>; onClose: () => void }) {
  const ref = useRef<HTMLUListElement>(null);
  // O pai recria onClose a cada render (o refetch dos contadores re-renderiza): guardado em ref para o efeito
  // rodar só ao abrir. Senão o foco voltava ao primeiro item a cada atualização (BUG-QA-L3).
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('a')?.focus();
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.parentElement?.contains(e.target as Node)) closeRef.current();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const trigger = ref.current?.parentElement?.querySelector<HTMLElement>('button');
      closeRef.current();
      trigger?.focus();
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, []);
  return (
    <ul ref={ref} id="tabs-more-menu" className="tabs-menu">
      {items.map((i) => {
        const b = badges[i.to];
        return (
          <li key={i.to}>
            <NavLink to={i.to} end={i.end} aria-label={b && b.n > 0 ? `${i.label}, ${b.label}` : undefined}>
              <i.icon size={16} aria-hidden />
              <span className="grow">{i.label}</span>
              {b && b.n > 0 && <span className="tab-badge num">{b.n > 99 ? '99+' : b.n}</span>}
            </NavLink>
          </li>
        );
      })}
    </ul>
  );
}
