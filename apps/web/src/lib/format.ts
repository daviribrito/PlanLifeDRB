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

/**
 * Converte um valor em reais digitado no formato brasileiro em centavos.
 *
 * Ponto é separador de milhar e vírgula é decimal: "1500", "1.500", "1.500,00" e "R$ 1.500"
 * viram 150000; "1.500.000" vira 150000000; "0,50" vira 50. Quando só há ponto, ele é milhar
 * se vier seguido de 3 dígitos ("1.500") e decimal nos outros casos ("12.5", "1234.56").
 * Com ponto e vírgula juntos, o último separador é o decimal ("1,500.00" também vale 1500).
 * Grupos de milhar fora do padrão ("1.50.0") ou texto sem número devolvem `null`.
 */
export function parseMoney(input: string): number | null {
  const clean = input.replace(/[^\d,.-]/g, '');
  if (!/\d/.test(clean) || clean.lastIndexOf('-') > 0) return null;
  const negative = clean.startsWith('-');
  const body = negative ? clean.slice(1) : clean;
  const lastComma = body.lastIndexOf(',');
  const lastDot = body.lastIndexOf('.');
  const dots = body.split('.').length - 1;
  const commas = body.split(',').length - 1;

  let decimalSep: ',' | '.' | null = null;
  if (lastComma >= 0 && lastDot >= 0) decimalSep = lastComma > lastDot ? ',' : '.';
  else if (commas === 1) decimalSep = ',';
  else if (dots === 1) {
    const [int, dec] = body.split('.') as [string, string];
    const looksLikeThousands = dec.length === 3 && int.length > 0 && int.length <= 3 && Number(int) > 0;
    decimalSep = looksLikeThousands ? null : '.';
  }
  const thousandsSep = decimalSep === '.' || (!decimalSep && !dots) ? ',' : '.';

  const cut = decimalSep ? body.lastIndexOf(decimalSep) : -1;
  const intRaw = cut >= 0 ? body.slice(0, cut) : body;
  const decRaw = cut >= 0 ? body.slice(cut + 1) : '';
  if (decimalSep && decRaw.includes(decimalSep)) return null;
  if (!/^\d*$/.test(decRaw)) return null;

  let intDigits = intRaw;
  if (intRaw.includes(thousandsSep)) {
    const groups = intRaw.split(thousandsSep);
    const [first, ...rest] = groups as [string, ...string[]];
    if (!/^\d{1,3}$/.test(first) || !rest.every((g) => /^\d{3}$/.test(g))) return null;
    intDigits = groups.join('');
  }
  if (!/^\d*$/.test(intDigits) || (!intDigits && !decRaw)) return null;

  const cents = Number(intDigits || '0') * 100 + Math.round(Number(`${decRaw}000`.slice(0, 3)) / 10);
  if (!Number.isSafeInteger(cents)) return null;
  return negative ? -cents : cents;
}

/** Como o valor digitado será gravado, para mostrar embaixo do campo; vazio quando não há o que mostrar. */
export function moneyEcho(input: string): { text: string; invalid: boolean } | null {
  if (!input.trim()) return null;
  const cents = parseMoney(input);
  return cents === null ? { text: 'Valor não reconhecido. Use 1.500 ou 1.500,00.', invalid: true } : { text: `Vai gravar ${money(cents)}`, invalid: false };
}

export const centsToInput = (cents: number) => (cents / 100).toFixed(2).replace('.', ',');

export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
