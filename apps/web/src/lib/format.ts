/** Formatação pt-BR. Datas civis (YYYY-MM-DD) são tratadas em UTC para não deslocar o dia. */

export const WEEKDAYS_SHORT = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
export const WEEKDAYS_LONG = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
export const WEEKDAY_INITIALS = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];
const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const MONTHS_SHORT = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

const parts = (d: string) => d.split('-').map(Number) as [number, number, number];
const utc = (d: string) => {
  const [y, m, day] = parts(d);
  return new Date(Date.UTC(y, m - 1, day));
};

export const weekdayOf = (d: string) => utc(d).getUTCDay();
export function addDays(d: string, n: number) {
  return new Date(utc(d).getTime() + n * 86_400_000).toISOString().slice(0, 10);
}
export function addMonths(d: string, n: number) {
  const dt = utc(d);
  dt.setUTCDate(1);
  dt.setUTCMonth(dt.getUTCMonth() + n);
  return dt.toISOString().slice(0, 10);
}
export function startOfWeek(d: string) {
  return addDays(d, -((weekdayOf(d) + 6) % 7));
}
export const diffDays = (a: string, b: string) => Math.round((utc(b).getTime() - utc(a).getTime()) / 86_400_000);

/** "3 de dezembro" */
export const dayMonth = (d: string) => {
  const [, m, day] = parts(d);
  return `${day} de ${MONTHS[m - 1]}`;
};
/** "qua, 3 dez" */
export const shortDate = (d: string) => {
  const [, m, day] = parts(d);
  return `${WEEKDAYS_SHORT[weekdayOf(d)]}, ${day} ${MONTHS_SHORT[m - 1]}`;
};
/** "quarta-feira, 3 de dezembro" */
export const longDate = (d: string) => `${WEEKDAYS_LONG[weekdayOf(d)]}, ${dayMonth(d)}`;
/** "03/12/2026" */
export const brDate = (d: string) => {
  const [y, m, day] = parts(d);
  return `${String(day).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`;
};
export const monthName = (m: string) => {
  const [y, mm] = m.split('-').map(Number) as [number, number];
  return `${MONTHS[mm - 1]} de ${y}`;
};
export const monthShort = (m: string) => MONTHS_SHORT[Number(m.slice(5, 7)) - 1] ?? m;

export const toMinutes = (t: string) => {
  const [h, m] = t.split(':').map(Number) as [number, number];
  return h * 60 + m;
};

export function relativeDay(d: string, today: string) {
  const n = diffDays(today, d);
  if (n === 0) return 'Hoje';
  if (n === 1) return 'Amanhã';
  if (n === -1) return 'Ontem';
  return shortDate(d);
}

/** "em 25 min", "em 2 h 10", "agora" */
export function countdown(minutes: number) {
  if (minutes <= 0) return 'agora';
  if (minutes < 60) return `em ${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `em ${h} h ${String(m).padStart(2, '0')}` : `em ${h} h`;
}

export const duration = (minutes: number) => {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${m}` : `${h} h`;
};

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const brlCompact = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
export const money = (cents: number) => brl.format(cents / 100);
export const moneyRound = (cents: number) => brlCompact.format(Math.round(cents / 100));

/** Converte "1.234,56" ou "1234.56" em centavos. */
export function parseMoney(input: string): number | null {
  const clean = input.replace(/[^\d,.-]/g, '');
  if (!clean) return null;
  const normalized = clean.includes(',') ? clean.replace(/\./g, '').replace(',', '.') : clean;
  const n = Number(normalized);
  return Number.isFinite(n) ? Math.round(n * 100) : null;
}

export const centsToInput = (cents: number) => (cents / 100).toFixed(2).replace('.', ',');

export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
