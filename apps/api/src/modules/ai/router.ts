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

/** Nomes e apelidos de cada IA. Os de modelo (Opus, Sonnet, Haiku) também escolhem o modelo do Claude. */
const AI_ALIASES: [RegExp, NamedChoice & { provider: ProviderId }][] = [
  [/\bopus\b/, { provider: 'anthropic', model: 'claude-opus-5-5' }],
  [/\bsonnet\b/, { provider: 'anthropic', model: 'claude-sonnet-5-5' }],
  [/\bhaiku\b/, { provider: 'anthropic', model: 'claude-haiku-5-5' }],
  [/\b(claude|cloud|clode|anthropic)\b/, { provider: 'anthropic' }],
  [/\b(gemini|google|bard)\b/, { provider: 'gemini' }],
  [/\b(openai|chatgpt|gpt)\b/, { provider: 'openai' }],
];

const AUTO_WORDS = /\b(automatico|automatica|modo auto|tanto faz|qualquer uma|voce escolhe)\b/;

/** Palavras que não mudam o sentido de uma resposta de escolha ("usa o Claude", "pelo Gemini, por favor"). */
const FILLER = new Set(
  ('us usa use usar utiliza utilize utilizar muda mude mudar troca troque trocar passa passe passar volta volte voltar ' +
    'vai vamos fica fique com pelo pela pro pra para o a os as no na de do da em agora por favor ai entao ok sim ' +
    'modelo ia ias so sempre isso esse essa ele ela me e escolho escolhe prefiro quero faz faca fazer responde').split(' '),
);

export interface AiMention extends NamedChoice {
  provider: ProviderId;
  /** A palavra como apareceu na frase ("Google", "Opus"), para a pergunta citar. */
  word: string;
}

/** Nome ou apelido de uma IA citado na frase, em qualquer contexto ("no Google", "o que o Gemini acha"). */
export function aiMention(message: string): AiMention | null {
  const m = strip(message);
  for (const [re, choice] of AI_ALIASES) {
    const hit = re.exec(m);
    if (hit) {
      // devolve a palavra com a grafia original da mensagem
      const at = hit.index;
      const word = message.normalize('NFD').replace(/[\u0300-\u036f]/g, '').slice(at, at + hit[0].length);
      return { ...choice, word };
    }
  }
  return null;
}

/**
 * A mensagem é só uma escolha de IA ("usa o Claude", "muda pro Opus", "pelo Gemini", "no automático"), sem pedido
 * junto? Só vale quando tudo o que sobra, tirando o nome da IA, são palavras de ligação. "Pesquisa no Google" não é
 * escolha: sobra "pesquisa".
 */
export function choiceOnly(message: string): NamedChoice | null {
  const m = strip(message).replace(/[.!?,;:]/g, ' ').trim();
  const words = m.split(/\s+/).filter(Boolean);
  if (words.length === 0 || words.length > 8) return null;
  let rest = m;
  let choice: NamedChoice | null = null;
  if (AUTO_WORDS.test(m)) {
    choice = { provider: 'auto' };
    rest = rest.replace(new RegExp(AUTO_WORDS.source, 'g'), ' ');
  } else {
    const mention = aiMention(message);
    if (!mention) return null;
    choice = mention.model ? { provider: mention.provider, model: mention.model } : { provider: mention.provider };
    for (const [re] of AI_ALIASES) rest = rest.replace(new RegExp(re.source, 'g'), ' ');
  }
  const left = rest.split(/\s+/).filter((w) => w && !FILLER.has(w));
  return left.length === 0 ? choice : null;
}

/** Compatibilidade: a IA pedida pelo nome, só quando a mensagem é apenas a escolha. */
export const namedChoice = choiceOnly;

/** A mensagem é só o pedido de troca ("usa o Claude", "muda pro Opus"), sem tarefa junto? */
export function isOnlySwitch(message: string): boolean {
  return !!choiceOnly(message);
}
