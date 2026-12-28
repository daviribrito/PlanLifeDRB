import { Ellipsis, Moon, Sun } from 'lucide-react';
import { useEffect, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { useApi } from '../api/hooks';
import { useTheme } from '../lib/theme';
import { DOCS_NAV, isActive, NOTIFICATIONS_NAV, PRIMARY_NAV, SETTINGS_NAV, type NavItem } from './nav';
import { Sheet } from './ui';

/** Avisos não lidos (o dock e, no menu superior, a barra de cima leem a mesma chave de cache). */
export function useUnread() {
  const count = useApi<{ unread: number; critical: number }>('/notifications/count', { refetchInterval: 30_000 });
  return count.data?.unread ?? 0;
}

/**
 * Navegação fixa. ≥ 1024px, com o menu "lateral" (padrão; Ajustes → Aparência): pílula de tinta vertical na borda esquerda (ícones de 44px, dica ao lado
 * no hover/foco, ponto na página atual, sino com bolinha e tema por último). < 1024px: barra
 * horizontal flutuante no rodapé com "Mais" (folha com as demais páginas). O CSS mostra uma ou outra; com o
 * menu "superior" o dock some e a barra de cima assume (shell.css, [data-nav]).
 */
export function Dock() {
  const unread = useUnread();
  const { theme, toggle } = useTheme();
  const bellLabel = `Avisos${unread ? `, ${unread} não lidos` : ''}`;
  const themeLabel = theme === 'dark' ? 'Usar tema claro' : 'Usar tema escuro';
  return (
    <>
      <nav className="dock" aria-label="Navegação principal">
        {PRIMARY_NAV.map((i) => (
          <DockLink key={i.to} item={i} />
        ))}
        <span className="dock-sep" aria-hidden />
        <DockLink item={NOTIFICATIONS_NAV} label={bellLabel} dot={unread > 0} />
        <DockLink item={SETTINGS_NAV} />
        <button type="button" className="dock-btn" onClick={toggle} aria-label={themeLabel}>
          {theme === 'dark' ? <Sun size={20} aria-hidden /> : <Moon size={20} aria-hidden />}
          <span className="dock-tip" aria-hidden>
            {themeLabel}
          </span>
        </button>
      </nav>
      <TabBar unread={unread} />
    </>
  );
}

function DockLink({ item, label, dot }: { item: NavItem; label?: string; dot?: boolean }) {
  const Icon = item.icon;
  return (
    <NavLink to={item.to} end={item.end} className="dock-btn" aria-label={label ?? item.label}>
      <Icon size={20} aria-hidden />
      {dot && <span className="dock-dot" aria-hidden />}
      <span className="dock-tip" aria-hidden>
        {item.label}
      </span>
    </NavLink>
  );
}

const BAR_ITEMS = PRIMARY_NAV.slice(0, 4);
const MORE_ITEMS = [...PRIMARY_NAV.slice(4), NOTIFICATIONS_NAV, SETTINGS_NAV, ...DOCS_NAV];

function TabBar({ unread }: { unread: number }) {
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const { theme, toggle } = useTheme();
  useEffect(() => setOpen(false), [pathname]);
  const moreActive = MORE_ITEMS.some((i) => isActive(i, pathname));
  return (
    <nav className="tabbar" aria-label="Navegação principal">
      {BAR_ITEMS.map(({ to, label, icon: Icon, end }) => (
        <NavLink key={to} to={to} end={end} className="tabbar-btn">
          <Icon size={22} aria-hidden />
          <span>{label}</span>
        </NavLink>
      ))}
      <button
        type="button"
        className={`tabbar-btn${moreActive ? ' active' : ''}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`Mais${unread ? `, ${unread} avisos não lidos` : ''}`}
        onClick={() => setOpen(true)}
      >
        <Ellipsis size={22} aria-hidden />
        {unread > 0 && <span className="dock-dot" aria-hidden />}
        <span aria-hidden>Mais</span>
      </button>
      {open && (
        // Foco no primeiro link (Cofre), não no botão de tema que a folha escolheria por padrão (BUG-QA-L4).
        <Sheet title="Mais" className="nav-sheet" initialFocus=".more-list a" onClose={() => setOpen(false)}>
          <ul className="more-list">
            {MORE_ITEMS.map(({ to, label, icon: Icon, end }) => (
              <li key={to}>
                <NavLink to={to} end={end} onClick={() => setOpen(false)}>
                  <Icon size={20} aria-hidden />
                  <span className="grow">{label}</span>
                  {to === NOTIFICATIONS_NAV.to && unread > 0 && (
                    <span className="badge num" aria-label={`${unread} não lidos`}>
                      {unread > 99 ? '99+' : unread}
                    </span>
                  )}
                </NavLink>
              </li>
            ))}
            <li>
              <button type="button" onClick={toggle}>
                {theme === 'dark' ? <Sun size={20} aria-hidden /> : <Moon size={20} aria-hidden />}
                <span className="grow">{theme === 'dark' ? 'Usar tema claro' : 'Usar tema escuro'}</span>
              </button>
            </li>
          </ul>
        </Sheet>
      )}
    </nav>
  );
}
