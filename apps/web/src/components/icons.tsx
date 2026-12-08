import {
  Activity,
  AlarmClock,
  BookOpen,
  Brain,
  CalendarDays,
  CircleCheckBig,
  Code,
  Droplet,
  Dumbbell,
  Footprints,
  GraduationCap,
  Languages,
  ListTodo,
  type LucideIcon,
  Moon,
  NotebookPen,
  Star,
  Wallet,
} from 'lucide-react';
import type { CSSProperties } from 'react';
import type { EventKind } from '../api/types';

/**
 * Regra de ícones (DESIGN.md › Ícones): lucide-react, tamanhos 12/14/16/18/20/22/24/32.
 * O traço é definido no CSS pelo tamanho — não passe strokeWidth no JSX.
 */

/** Ícone do módulo Hábitos (dock, cabeçalhos, avisos). Sparkles fica reservado à IA. */
export const HabitsIcon = CircleCheckBig;

/** Cor de um .icon-tile (tile suave: lavagem + glifo no matiz). */
export const tile = (color: string): CSSProperties => ({ ['--tile' as string]: color }) as CSSProperties;

/** Ícones dos modelos de hábito (o backend envia nomes lucide). */
const HABIT_ICONS: Record<string, LucideIcon> = {
  languages: Languages,
  dumbbell: Dumbbell,
  code: Code,
  'book-open': BookOpen,
  brain: Brain,
  droplet: Droplet,
  moon: Moon,
  footprints: Footprints,
  activity: Activity,
  'notebook-pen': NotebookPen,
  wallet: Wallet,
  star: Star,
};

export const HABIT_ICON_NAMES = Object.keys(HABIT_ICONS);

export function HabitIcon({ name, size = 16 }: { name: string | null | undefined; size?: number }) {
  const Icon = (name && HABIT_ICONS[name]) || Star;
  return <Icon size={size} aria-hidden />;
}

export const KIND_LABEL: Record<EventKind, string> = {
  event: 'Evento',
  task: 'Tarefa',
  study: 'Estudo',
  workout: 'Treino',
  habit: 'Hábito',
  reminder: 'Lembrete',
};

const KIND_ICON: Record<EventKind, LucideIcon> = {
  event: CalendarDays,
  task: ListTodo,
  study: GraduationCap,
  workout: Dumbbell,
  habit: HabitsIcon,
  reminder: AlarmClock,
};

export function KindIcon({ kind, size = 14 }: { kind: EventKind; size?: number }) {
  const Icon = KIND_ICON[kind];
  return <Icon size={size} aria-hidden />;
}

/** Cor padrão por tipo de evento (usada quando o evento não tem cor própria). */
export const KIND_COLOR: Record<EventKind, string> = {
  event: 'var(--c-routine)',
  task: 'var(--c-vault-ring)',
  study: 'var(--c-recurring-ring)',
  workout: 'var(--c-red-ring)',
  habit: 'var(--c-habits-ring)',
  reminder: 'var(--c-pink)',
};

export const eventColor = (o: { color: string | null; kind: EventKind }) => o.color || KIND_COLOR[o.kind];

/** Paleta de cores selecionáveis (cores de sistema da Apple). Dados do usuário: não trocar sem migração. */
export const COLOR_CHOICES = ['#5856d6', '#007aff', '#32ade6', '#00c7be', '#34c759', '#ffcc00', '#ff9500', '#ff3b30', '#ff2d55', '#af52de', '#a2845e', '#8e8e93'];
