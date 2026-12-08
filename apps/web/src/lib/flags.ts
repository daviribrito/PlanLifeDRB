// cópia de apps/api/src/lib/flags.ts — manter idêntica (teste em apps/api/test/release.test.ts)
/**
 * Feature flags do PlanLifeDRB (ADR 0005 §5–§6). Definição ÚNICA e tipada.
 *
 * Módulo PURO (sem I/O, sem dependências, sem APIs do Node): o front tem uma cópia idêntica em
 * apps/web/src/lib/flags.ts (um teste da API compara os dois arquivos). Mudou aqui, copie lá.
 *
 * Quem decide o estado é o servidor: a API lê uma variável de ambiente NÃO sensível com pares
 * `chave=on|off` separados por vírgula e entrega o resultado em `GET /api/version`. O front só
 * esconde/mostra UI; toda regra protegida por flag também é verificada na API.
 *
 * Padrão por ambiente: `padrao` é o valor de produção; `padraoPorAmbiente` sobrescreve em `dev`
 * (build local/testes) ou `preview`. O que estiver na variável de ambiente vence os dois.
 *
 * Flag NUNCA enfraquece segurança (senha mestre, 2FA, RLS, cifragem, redact de log, isolamento).
 */

export type Ambiente = 'dev' | 'preview' | 'producao';
export type TipoFlag = 'lancamento' | 'interruptor';

export interface DefinicaoFlag {
  /** Texto para quem usa o sistema (aparece na página /version). */
  descricao: string;
  /** Valor em produção quando a variável de ambiente não diz nada. */
  padrao: boolean;
  /** Sobrescreve `padrao` por ambiente (ex.: recurso ligado no dev para testes). */
  padraoPorAmbiente?: Partial<Record<Ambiente, boolean>>;
  /** `lancamento` = temporária (tem prazo para sair) · `interruptor` = permanente (emergência). */
  tipo: TipoFlag;
  adr: string;
  dono: string;
  /** Versão prevista para remover o código condicional (só `lancamento`). */
  remover_em: string | null;
}

export const FLAGS = {
  idempotencia_obrigatoria: {
    descricao:
      'Exige a chave de reenvio seguro nas criações e no chat da IA. Desligada: a chave é respeitada quando enviada, mas não exigida.',
    padrao: false,
    tipo: 'lancamento',
    adr: 'ADR 0004',
    dono: 'dev-senior',
    remover_em: '1.2.0',
  },
  inicio_layout_personalizavel: {
    descricao: 'Widgets móveis no Início e layout salvo na conta.',
    padrao: false,
    // Ligada no ambiente local: o dono está testando o editor do Início.
    padraoPorAmbiente: { dev: true },
    tipo: 'lancamento',
    adr: 'ADR 0005 · PL-023/PL-026',
    dono: 'dev-senior',
    remover_em: 'duas versões MINOR após ligar',
  },
  notificacoes_sob_demanda: {
    descricao: 'Gera avisos quando o app é aberto, em vez de um processo contínuo. Sempre ligada em produção.',
    padrao: true,
    // Na Vercel (preview e produção) não há processo contínuo: precisa estar ligada.
    padraoPorAmbiente: { dev: false },
    tipo: 'lancamento',
    adr: 'ADR 0003',
    dono: 'dev-senior',
    remover_em: 'quando o agendador contínuo for apagado',
  },
  assistente_ia: {
    descricao: 'Liga ou desliga o assistente inteiro (botão, painel e rotas). Suas conversas e configurações são preservadas.',
    padrao: true,
    tipo: 'interruptor',
    adr: 'ADR 0001',
    dono: 'dev-senior',
    remover_em: null,
  },
} as const satisfies Record<string, DefinicaoFlag>;

export type FlagKey = keyof typeof FLAGS;
export type FlagState = Record<FlagKey, boolean>;

export const FLAG_KEYS = Object.keys(FLAGS) as FlagKey[];

export const isFlagKey = (k: string): k is FlagKey => Object.prototype.hasOwnProperty.call(FLAGS, k);

/** Valor padrão de uma flag num ambiente (sem considerar a variável de ambiente). */
export function defaultFor(key: FlagKey, ambiente: Ambiente): boolean {
  const def: DefinicaoFlag = FLAGS[key];
  return def.padraoPorAmbiente?.[ambiente] ?? def.padrao;
}

export function defaultFlags(ambiente: Ambiente): FlagState {
  const out = {} as FlagState;
  for (const k of FLAG_KEYS) out[k] = defaultFor(k, ambiente);
  return out;
}

/**
 * Estado das flags a partir da variável de ambiente (`chave=on|off,chave2=off`).
 * Nunca lança: chave desconhecida ou valor inválido viram aviso e o padrão é mantido.
 */
export function resolveFlags(raw: string | undefined | null, ambiente: Ambiente): { flags: FlagState; warnings: string[] } {
  const flags = defaultFlags(ambiente);
  const warnings: string[] = [];
  if (!raw || !raw.trim()) return { flags, warnings };
  for (const part of raw.split(',')) {
    const item = part.trim();
    if (!item) continue;
    const eq = item.indexOf('=');
    const key = (eq < 0 ? item : item.slice(0, eq)).trim();
    const value = eq < 0 ? '' : item.slice(eq + 1).trim().toLowerCase();
    if (!isFlagKey(key)) {
      warnings.push(`Feature flag desconhecida ignorada: "${key}"`);
      continue;
    }
    if (value === 'on') flags[key] = true;
    else if (value === 'off') flags[key] = false;
    else warnings.push(`Valor inválido para a flag "${key}" (use on ou off); mantido o padrão`);
  }
  return { flags, warnings };
}

/** Rótulo do tipo para exibição. */
export const TIPO_LABEL: Record<TipoFlag, string> = {
  lancamento: 'Lançamento',
  interruptor: 'Interruptor permanente',
};
