export type FrequencyType = 'daily' | 'weekdays' | 'times_per_week';

export interface HabitTemplate {
  key: string;
  name: string;
  description: string;
  category: string;
  /** nome de ícone (lucide) — o front decide como renderizar */
  icon: string;
  color: string;
  frequencyType: FrequencyType;
  weekdays?: number[];
  timesPerWeek?: number;
  targetMinutes?: number;
  suggestedTime?: string;
}

/** Catálogo de hábitos pré-estabelecidos que o usuário pode adicionar com um clique. */
export const HABIT_TEMPLATES: HabitTemplate[] = [
  { key: 'english', name: 'Estudar Inglês', description: 'Vocabulário, listening ou conversação', category: 'Estudos', icon: 'languages', color: '#3b82f6', frequencyType: 'weekdays', weekdays: [1, 2, 3, 4, 5], targetMinutes: 30, suggestedTime: '07:30' },
  { key: 'gym', name: 'Academia', description: 'Treino de força/musculação', category: 'Saúde', icon: 'dumbbell', color: '#ef4444', frequencyType: 'weekdays', weekdays: [1, 3, 5], targetMinutes: 60, suggestedTime: '06:30' },
  { key: 'software-dev', name: 'Desenvolvimento de Software', description: 'Projetos, estudo de código, side projects', category: 'Carreira', icon: 'code', color: '#8b5cf6', frequencyType: 'weekdays', weekdays: [1, 2, 3, 4, 5], targetMinutes: 60, suggestedTime: '20:00' },
  { key: 'reading', name: 'Leitura', description: 'Ler ao menos algumas páginas', category: 'Desenvolvimento pessoal', icon: 'book-open', color: '#f59e0b', frequencyType: 'daily', targetMinutes: 20, suggestedTime: '22:00' },
  { key: 'meditation', name: 'Meditação', description: 'Respiração e atenção plena', category: 'Saúde mental', icon: 'brain', color: '#14b8a6', frequencyType: 'daily', targetMinutes: 10, suggestedTime: '07:00' },
  { key: 'water', name: 'Beber 2L de água', description: 'Hidratação ao longo do dia', category: 'Saúde', icon: 'droplet', color: '#0ea5e9', frequencyType: 'daily' },
  { key: 'sleep', name: 'Dormir antes das 23h', description: 'Higiene do sono', category: 'Saúde', icon: 'moon', color: '#6366f1', frequencyType: 'daily' },
  { key: 'walk', name: 'Caminhada', description: 'Caminhar ao ar livre', category: 'Saúde', icon: 'footprints', color: '#22c55e', frequencyType: 'times_per_week', timesPerWeek: 3, targetMinutes: 30 },
  { key: 'run', name: 'Corrida', description: 'Corrida leve ou intervalada', category: 'Saúde', icon: 'activity', color: '#f97316', frequencyType: 'times_per_week', timesPerWeek: 3, targetMinutes: 40 },
  { key: 'journaling', name: 'Diário', description: 'Escrever reflexões do dia', category: 'Desenvolvimento pessoal', icon: 'notebook-pen', color: '#a855f7', frequencyType: 'daily', targetMinutes: 10, suggestedTime: '22:30' },
  { key: 'finance-review', name: 'Revisar finanças', description: 'Lançar gastos e conferir orçamento', category: 'Finanças', icon: 'wallet', color: '#10b981', frequencyType: 'weekdays', weekdays: [0], targetMinutes: 15, suggestedTime: '19:00' },
];

export const findTemplate = (key: string) => HABIT_TEMPLATES.find((t) => t.key === key);
