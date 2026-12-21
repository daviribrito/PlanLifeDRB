/**
 * Escolha automática da IA (ADR 0011).
 *
 * Sem chamar modelo nenhum (rápido e de graça), classifica o pedido em:
 * - simples: uma ação direta e curta (criar/mover/apagar um evento, marcar um hábito, lançar um gasto,
 *   consultar a agenda) → IA de pedidos simples (padrão: Gemini gratuito);
 * - complexo: planejar, organizar vários itens, analisar, roadmap, texto longo → IA de pedidos
 *   complexos (padrão: Claude).
 * Também reconhece quando o usuário pede uma IA pelo nome ("usa o Claude", "com o Opus", "volta pro Gemini").
 */

export type ProviderId = 'gemini' | 'openai' | 'anthropic';
export type Tier = 'simples' | 'complexo';

export interface Classification {
  tier: Tier;
  /** Motivo curto em português, mostrado ao usuário. */
  reason: string;
}

export interface NamedChoice {
  /** 'auto' = voltar à escolha automática */
  provider: ProviderId | 'auto';
  /** Modelo pedido pelo nome (ex.: "opus" → claude-opus-5-5); ausente = o modelo salvo. */
  model?: string;
}

const strip = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

/** Palavras que indicam trabalho de várias etapas ou que pede raciocínio. */
const COMPLEX_PATTERNS: [RegExp, string][] = [
  [/\bplano(s)? de estudo|\bplanej|\broadmap|\bcronograma|\bcurriculo|\btrilha\b/, 'é um planejamento com várias etapas'],
  [/\borganiz(a|e|ar)\b.*\b(semana|mes|rotina|vida|agenda|dia)\b|\breorganiz|\bmonte (a|uma|minha) rotina|\bmontar (a|uma|minha) rotina/, 'é para organizar vários itens da rotina'],
  [/\banalis|\bcompar|\bestrateg|\bprioriz|\brevis(a|e|ar)\b|\bdiagnost|\bavali(a|e|ar)\b|\bpor que\b|\bporque\b.*\?/, 'pede análise'],
  [/\bsimul|\binvest|\bjuntar\b.*\b(mil|reais|r\$)|\bquanto (preciso|devo) (guardar|poupar)|\borcamento (do|de) mes/, 'envolve contas e simulação financeira'],
  [/\btodos os\b|\btodas as\b|\bvarios\b|\bvarias\b|\bcada (dia|semana)\b/, 'mexe em vários itens de uma vez'],
];

/** Sinais de ação direta e curta. */
const SIMPLE_PATTERNS: RegExp[] = [
  /\b(cri|marc|agend|coloc|adicion|bot|lanc|registr|anot)(a|e|ar|ou)\b/,
  /\b(apag|exclu|remov|cancel|mov|mud|alter|troc|adi)(a|e|ar|ou)\b/,
  /\b(o que|quais?|qual|quando)\b.*\b(agenda|hoje|amanha|semana|evento|compromisso)/,
  /\b(gastei|paguei|recebi|comprei|fiz|terminei|conclui)\b/,
  /\b(evento|lembrete|compromisso|reuniao|consulta|habito|gasto|despesa|receita)\b/,
];

export function classify(message: string): Classification {
  const m = strip(message);
  const words = m.split(/\s+/).filter(Boolean).length;
  const lines = message.split('\n').filter((l) => l.trim()).length;

  if (words > 60 || lines > 3) return { tier: 'complexo', reason: 'o pedido é longo e tem várias partes' };
  for (const [re, reason] of COMPLEX_PATTERNS) if (re.test(m)) return { tier: 'complexo', reason };
  // duas ou mais ações ligadas por "e depois", "também" ou lista separada por vírgulas
  const actions = SIMPLE_PATTERNS[0]!.test(m) || SIMPLE_PATTERNS[1]!.test(m);
  if (actions && /\b(e depois|tambem|alem disso)\b|;/.test(m)) return { tier: 'complexo', reason: 'tem mais de uma ação encadeada' };
  if (SIMPLE_PATTERNS.some((re) => re.test(m)) && words <= 40) return { tier: 'simples', reason: 'é uma tarefa simples e direta' };
  if (words <= 12) return { tier: 'simples', reason: 'é um pedido curto' };
  return { tier: 'complexo', reason: 'o pedido pede mais raciocínio' };
}

const PROVIDER_WORDS: [RegExp, NamedChoice][] = [
  [/\b(automatico|automatica|modo auto)\b/, { provider: 'auto' }],
  [/\bopus\b/, { provider: 'anthropic', model: 'claude-opus-5-5' }],
  [/\bsonnet\b/, { provider: 'anthropic', model: 'claude-sonnet-5-5' }],
  [/\bhaiku\b/, { provider: 'anthropic', model: 'claude-haiku-5-5' }],
  [/\b(claude|cloud|clode|anthropic)\b/, { provider: 'anthropic' }],
  [/\bgemini\b|\bgoogle\b/, { provider: 'gemini' }],
  [/\b(openai|chatgpt|gpt)\b/, { provider: 'openai' }],
];

/**
 * IA pedida pelo nome na própria mensagem. Só vale com um verbo de escolha por perto
 * ("usa o Claude", "muda para o Opus", "faz com o Gemini", "troca pro Claude"),
 * para "o que o Gemini acha?" não trocar a IA sem querer.
 */
export function namedChoice(message: string): NamedChoice | null {
  const m = strip(message);
  if (!/\b(us[ae]r?|utiliz[ae]r?|mud[ae]r?|troc[ae]r?|pass[ae]r?|volt[ae]r?|com o|com a|pelo|pela|no|na|via)\b/.test(m)) return null;
  for (const [re, choice] of PROVIDER_WORDS) if (re.test(m)) return choice;
  return null;
}

/** Palavras de tarefa: se aparecem, a mensagem traz um pedido além da troca de IA. */
const TASK_WORDS =
  /\b(evento|lembrete|compromisso|reuniao|consulta|habito|gasto|despesa|receita|agenda|plano|meta|orcamento|hoje|amanha|semana|segunda|terca|quarta|quinta|sexta|sabado|domingo|\d{1,2}h|\d{1,2}:\d{2})\b/;

/** A mensagem é só o pedido de troca ("usa o Claude", "muda pro Opus"), sem tarefa junto? */
export function isOnlySwitch(message: string): boolean {
  const m = strip(message).replace(/[.!?,]/g, ' ').trim();
  return !!namedChoice(message) && m.split(/\s+/).length <= 8 && !TASK_WORDS.test(m);
}
