import { Bell, BookOpen, CalendarDays, House, Info, LockKeyhole, Notebook, Settings, Wallet, type LucideIcon } from 'lucide-react';
import { matchPath } from 'react-router-dom';
import { HabitsIcon } from './icons';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
}

/** Páginas principais (abas da barra superior, dock e barra inferior), nesta ordem. */
export const PRIMARY_NAV: NavItem[] = [
  { to: '/', label: 'Início', icon: House, end: true },
  { to: '/rotina', label: 'Rotina', icon: CalendarDays },
  { to: '/habitos', label: 'Hábitos', icon: HabitsIcon },
  { to: '/financas', label: 'Finanças', icon: Wallet },
  { to: '/cofre', label: 'Cofre', icon: LockKeyhole },
  { to: '/caderno', label: 'Caderno', icon: Notebook },
];

export const NOTIFICATIONS_NAV: NavItem = { to: '/notificacoes', label: 'Avisos', icon: Bell };
export const SETTINGS_NAV: NavItem = { to: '/config', label: 'Ajustes', icon: Settings };
export const DOCS_NAV: NavItem[] = [
  { to: '/guide', label: 'Guia de uso', icon: BookOpen },
  { to: '/version', label: 'Versão do sistema', icon: Info },
];

export const isActive = (item: NavItem, pathname: string) => !!matchPath({ path: item.to, end: item.end ?? false }, pathname);
