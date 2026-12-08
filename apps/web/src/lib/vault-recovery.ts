/** Regras e textos puros do reset do Cofre e dos códigos de recuperação (docs/design/cofre-reset-e-codigos.md). */

export const RECOVERY_CODE_COUNT = 8;
export const RESET_PHRASE = 'APAGAR COFRE';
/** Igual ao `z.literal` da API: sem trim e sem mudar caixa. */
export const phraseMatches = (value: string) => value === RESET_PHRASE;

export const canSubmitReset = (s: { password: string; phrase: string; locked: boolean; busy: boolean }) =>
  s.password !== '' && phraseMatches(s.phrase) && !s.locked && !s.busy;

export const canSubmitRegen = (s: { master: string; code: string; recovery: boolean; busy: boolean }) =>
  s.master !== '' && (s.recovery ? s.code.trim().length >= 8 : /^\d{6}$/.test(s.code)) && !s.busy;

/** Nunca envia os dois códigos juntos (a API recusa). */
export const regenBody = (s: { master: string; code: string; recovery: boolean }) =>
  s.recovery ? { masterPassword: s.master, recoveryCode: s.code.trim() } : { masterPassword: s.master, totpCode: s.code };

/** "14:32" ou "amanhã às 00:05". */
export function lockTime(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const time = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === now.toDateString() ? time : `amanhã às ${time}`;
}

export const attemptsSuffix = (left: number | null | undefined) =>
  left ? ` · ${left} ${left === 1 ? 'tentativa restante' : 'tentativas restantes'}.` : '.';

export interface ApiFailure {
  status: number;
  code: string;
  details?: unknown;
}

interface LockDetails {
  attemptsLeft: number | null;
  lockedUntil: string | null;
}

/** Números do bloqueio num erro do Cofre (nulos quando a API não informa). */
export function lockDetails(e: ApiFailure): LockDetails {
  const d = (e.details && !Array.isArray(e.details) ? e.details : {}) as Partial<LockDetails>;
  return { attemptsLeft: d.attemptsLeft ?? null, lockedUntil: d.lockedUntil ?? null };
}

/** Bloqueio temporário: 423 próprio ou o 401 que acabou de bloquear. */
export const isTempLock = (e: ApiFailure) => e.code === 'VAULT_TEMP_LOCKED' || (e.status === 401 && lockDetails(e).lockedUntil !== null);

/**
 * Não dá para saber se a API executou o pedido: sem rede, ou 5xx de um intermediário (proxy/hospedagem),
 * que não traz o formato de erro da API. O 5xx da própria API tem código e desfez a transação.
 */
export const isUnconfirmed = (e: ApiFailure) => e.status === 0 || (e.status >= 500 && e.code === 'ERROR');

export const TEXT = {
  resetNetwork:
    'Não conseguimos falar com o servidor e não sabemos se o Cofre foi apagado. Confira sua conexão e tente de novo — repetir é seguro.',
  resetGeneric: 'Não foi possível apagar o Cofre agora. Nada foi alterado. Tente de novo em instantes.',
  resetValidation: 'Confira a frase: digite exatamente APAGAR COFRE.',
  tooMany: 'Muitas tentativas. Tente de novo em alguns minutos.',
  setupTooMany:
    'Muitas tentativas. Espere até 15 minutos para continuar a configuração. Nesse período, entrar e trocar a senha de login também ficam bloqueados.',
  setupChanged:
    'A configuração do Cofre foi refeita em outra aba ou aparelho, e este código não vale mais. Recomece: confirme a palavra mestre e escaneie o QR code novo.',
  regenNetwork:
    'Não confirmamos a geração. Os códigos anteriores podem ter deixado de valer — gere de novo com um código novo do app.',
  regenGeneric: 'Não foi possível gerar os códigos agora. Seus códigos atuais continuam valendo. Tente de novo em instantes.',
  regenValidation: 'Preencha a palavra mestre e um código (do app ou de recuperação).',
  regenSession: 'Sua sessão do Cofre expirou. Destranque e gere os códigos de novo. Nada foi alterado.',
  codesLeave: 'Você ainda não confirmou que guardou os códigos de recuperação. Se sair agora, eles não serão mostrados de novo. Sair mesmo assim?',
  regenSendingLeave:
    'Os novos códigos de recuperação ainda estão sendo gerados. Se sair agora, você pode não vê-los, e os atuais podem deixar de valer. Sair mesmo assim?',
  setupSendingLeave:
    'O Cofre está sendo ativado e os códigos de recuperação ainda não apareceram. Se sair agora, você pode não vê-los. Sair mesmo assim?',
  deletedElsewhere: 'Este Cofre foi apagado em outra aba ou aparelho.',
  locked: 'Cofre trancado. Destranque para continuar.',
  idle: 'Cofre trancado por inatividade',
} as const;

/**
 * Pergunta ao sair da página, do início do envio até "Guardei" (BUG-QA-H2); nula = pode sair. Sem códigos e sem
 * envio (inclusive depois de uma falha) não prende ninguém.
 */
export function codesLeaveText(s: { variant: 'setup' | 'regenerate'; sending: boolean; shown: boolean; ack: boolean }): string | null {
  if (s.shown) return s.ack ? null : TEXT.codesLeave;
  if (!s.sending) return null;
  return s.variant === 'setup' ? TEXT.setupSendingLeave : TEXT.regenSendingLeave;
}

export const lockedText = (until: string) =>
  `Muitas tentativas. Por segurança, o Cofre está bloqueado até ${lockTime(until)}. Tente de novo depois desse horário.`;
export const regenLockedText = (until: string | null) =>
  `Muitas tentativas. O Cofre ficou bloqueado${until ? ` até ${lockTime(until)}` : ' por alguns minutos'}. Seus códigos atuais continuam valendo.`;

/** Texto do erro do reset que fica na folha (bloqueio, sessão e rede têm tratamento próprio). */
export function resetErrorText(e: ApiFailure): string {
  if (e.code === 'INVALID_LOGIN_PASSWORD') return `Senha de login incorreta${attemptsSuffix(lockDetails(e).attemptsLeft)}`;
  if (e.status === 400) return TEXT.resetValidation;
  if (e.status === 429) return TEXT.tooMany;
  if (isUnconfirmed(e)) return TEXT.resetNetwork;
  return TEXT.resetGeneric;
}

/** Etapa 1 da configuração: o 429 da API fala em "senha de login", que a tela não pede. Nulo = usar o texto da API. */
export const setupErrorText = (e: ApiFailure): string | null => (e.status === 429 ? TEXT.setupTooMany : null);

/** A configuração pendente foi trocada em outra aba enquanto o código era conferido: a tela volta à etapa 1. */
export const isSetupChanged = (e: ApiFailure) => e.code === 'VAULT_SETUP_CHANGED';

/** Etapa 2 da configuração (PL-038). Nulo = usar o texto da API. */
export function confirmErrorText(e: ApiFailure): string | null {
  if (isSetupChanged(e)) return TEXT.setupChanged;
  const { lockedUntil, attemptsLeft } = lockDetails(e);
  if (isTempLock(e) && lockedUntil) return lockedText(lockedUntil);
  if (e.code === 'VAULT_INVALID_CREDENTIALS') return `Palavra mestre ou código inválidos${attemptsSuffix(attemptsLeft)}`;
  return null;
}

/** Texto do erro da regeneração que fica na folha. */
export function regenErrorText(e: ApiFailure): string {
  if (e.code === 'VAULT_INVALID_CREDENTIALS') return `Palavra mestre ou código inválidos${attemptsSuffix(lockDetails(e).attemptsLeft)}`;
  if (e.status === 400) return TEXT.regenValidation;
  if (isUnconfirmed(e)) return TEXT.regenNetwork;
  return TEXT.regenGeneric;
}

export const entryCountText = (n: number) => `${n} ${n === 1 ? 'senha guardada' : 'senhas guardadas'}`;

// ------------------------------------------------------------ códigos: copiar e baixar

export const codesAsText = (codes: string[]) => codes.join('\n');

export function codesFile(codes: string[], now = new Date()): { name: string; content: string } {
  const p = (n: number) => String(n).padStart(2, '0');
  const [y, m, d] = [now.getFullYear(), p(now.getMonth() + 1), p(now.getDate())];
  return {
    name: `planlifedrb-codigos-recuperacao-${y}-${m}-${d}.txt`,
    content: [
      'PlanLifeDRB — códigos de recuperação do Cofre',
      `Gerados em ${d}/${m}/${y} às ${p(now.getHours())}:${p(now.getMinutes())}`,
      'Cada código destranca o Cofre uma única vez.',
      'Códigos gerados antes desta data não valem mais.',
      '',
      ...codes.map((c, i) => `${i + 1}. ${c}`),
      '',
    ].join('\n'),
  };
}
