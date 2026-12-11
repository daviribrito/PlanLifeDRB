import { randomBytes, randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { AppContext } from '../../context.js';
import { nowIso } from '../../context.js';
import { parseJson } from '../../lib/json.js';
import {
  DEFAULT_KDF,
  type KdfParams,
  decrypt,
  decryptBuffer,
  deriveKey,
  encrypt,
  encryptBuffer,
  sha256,
} from '../../lib/crypto.js';
import { diffDays } from '../../lib/dates.js';
import { AppError, badRequest, conflict, notFound, parse } from '../../lib/errors.js';
import { DEFAULT_GENERATOR, generatePassword, passwordStrength } from '../../lib/password-generator.js';
import { generateTotpSecret, otpauthUri, verifyTotp } from '../../lib/totp.js';
import { userNow } from '../../lib/user-time.js';
import type { LoginPasswordVerifier, LoginThrottle } from './login-password-verifier.js';
import type { VaultSessionStore } from './vault-session.js';

const master = z.string().min(12, 'A palavra mestre deve ter ao menos 12 caracteres').max(512);
const totpCode = z.string().regex(/^\d{6}$/, 'Código 2FA de 6 dígitos');

export const generatorSchema = z
  .object({
    length: z.number().int().min(8).max(128),
    uppercase: z.boolean(),
    lowercase: z.boolean(),
    digits: z.boolean(),
    symbols: z.boolean(),
    excludeAmbiguous: z.boolean(),
  })
  .partial();

export const setupSchema = z.object({ masterPassword: master });
export const confirmSchema = z.object({ masterPassword: z.string().min(1), code: totpCode });
export const unlockSchema = z
  .object({ masterPassword: z.string().min(1), totpCode: totpCode.optional(), recoveryCode: z.string().min(8).optional() })
  .refine((u) => u.totpCode || u.recoveryCode, { message: 'Informe o código 2FA ou um código de recuperação' });
export const changeMasterSchema = z.object({ currentMasterPassword: z.string().min(1), newMasterPassword: master, totpCode });
export const vaultSettingsSchema = z.object({ rotationDays: z.number().int().min(7).max(730) });

/** Frase digitada que confirma o reset (comparação exata, sem trim nem caixa — ADR 0006 §1). */
export const RESET_CONFIRMATION = 'APAGAR COFRE';
export const resetSchema = z
  .object({ loginPassword: z.string().min(1).max(1024), confirmation: z.literal(RESET_CONFIRMATION) })
  .strict();
export const regenerateCodesSchema = z
  .object({
    masterPassword: z.string().min(1).max(512),
    totpCode: totpCode.optional(),
    recoveryCode: z.string().min(8).max(64).optional(),
  })
  .strict()
  .refine((u) => (u.totpCode ? 1 : 0) + (u.recoveryCode ? 1 : 0) === 1, {
    message: 'Informe exatamente um: o código 2FA ou um código de recuperação',
  });

/** Quantos códigos de recuperação são emitidos por vez. */
export const RECOVERY_CODE_COUNT = 8;

export interface VaultDeps {
  loginVerifier: LoginPasswordVerifier;
  /** Limite de tentativas do login, usado pelo setup e pelo reset enquanto não existe `vault_config`. */
  loginThrottle: LoginThrottle;
}

const entryFields = {
  title: z.string().trim().min(1).max(200),
  username: z.string().max(300).nullish(),
  password: z.string().min(1).max(1024),
  url: z.string().max(2000).nullish(),
  notes: z.string().max(10_000).nullish(),
  category: z.string().max(60).nullish(),
};
export const createEntrySchema = z
  .object({ ...entryFields, password: entryFields.password.optional(), generate: z.union([z.boolean(), generatorSchema]).optional() })
  .refine((e) => e.password || e.generate, { message: 'Informe "password" ou use "generate"', path: ['password'] });
export const updateEntrySchema = z
  .object({ ...entryFields, generate: z.union([z.boolean(), generatorSchema]) })
  .partial();

interface ConfigRow {
  user_id: string;
  salt: string;
  kdf: string;
  wrapped_dek: string;
  totp_secret_enc: string;
  totp_confirmed: boolean;
  last_totp_step: number;
  failed_attempts: number;
  locked_until: string | null;
  rotation_days: number;
}

interface EntryRow {
  id: string;
  data_enc: string;
  created_at: string;
  password_changed_at: string;
  updated_at: string;
}

interface EntryData {
  title: string;
  username: string | null;
  password: string;
  url: string | null;
  notes: string | null;
  category: string | null;
  history: { password: string; changedAt: string }[];
}

export type PasswordStatus = 'ok' | 'expiring' | 'expired';

/** Dias antes do vencimento em que a senha passa a "vencendo". */
export const EXPIRING_WINDOW_DAYS = 14;

export function passwordStatus(ageDays: number, rotationDays: number): PasswordStatus {
  if (ageDays > rotationDays) return 'expired';
  if (ageDays > rotationDays - EXPIRING_WINDOW_DAYS) return 'expiring';
  return 'ok';
}

const aad = {
  dek: (userId: string) => `vault-dek:${userId}`,
  totp: (userId: string) => `vault-totp:${userId}`,
  entry: (id: string) => `vault-entry:${id}`,
};

const locked = () => new AppError(423, 'VAULT_LOCKED', 'Cofre trancado. Destranque com a palavra mestre + 2FA.');
/** A configuração pendente mudou (outro setup) enquanto a confirmação conferia: o front recomeça a configuração. */
const setupChanged = () =>
  new AppError(409, 'VAULT_SETUP_CHANGED', 'A configuração do Cofre mudou em outra aba ou aparelho. Recomece a configuração.');
const tempLocked = (until: string) =>
  new AppError(423, 'VAULT_TEMP_LOCKED', `Cofre bloqueado por excesso de tentativas até ${until}`, { lockedUntil: until });

export class VaultService {
  constructor(
    private readonly ctx: AppContext,
    private readonly sessions: VaultSessionStore,
    private readonly deps: VaultDeps,
    private readonly kdf: KdfParams = DEFAULT_KDF,
  ) {}

  // ------------------------------------------------------------ status / setup

  async status(userId: string, vaultToken?: string) {
    const cfg = await this.config(userId);
    const counts = await this.expiryCounts(userId);
    const session = cfg ? await this.sessions.session(userId, vaultToken) : null;
    return {
      configured: !!cfg && cfg.totp_confirmed,
      pendingConfirmation: !!cfg && !cfg.totp_confirmed,
      unlocked: session !== null,
      sessionExpiresAt: session?.expiresAt ?? null,
      lockedUntil: cfg?.locked_until && cfg.locked_until > nowIso(this.ctx) ? cfg.locked_until : null,
      rotationDays: cfg?.rotation_days ?? 90,
      recoveryCodesLeft: cfg ? await this.recoveryCodesLeft(userId) : 0,
      ...counts,
    };
  }

  /** Passo 1: define a palavra mestre e gera o segredo TOTP (mostrado uma única vez). */
  async setup(userId: string, input: unknown) {
    const { masterPassword } = parse(setupSchema, input);
    const existing = await this.config(userId);
    if (existing?.totp_confirmed) throw conflict('Cofre já configurado');

    const user = await this.ctx.adb.asService((db) =>
      db.get<{ email: string }>('SELECT email FROM auth.users WHERE id = $1', [userId]),
    );
    const salt = randomBytes(16);
    const throttleKey = user!.email.toLowerCase();
    this.deps.loginThrottle.assertLoginAllowed(throttleKey);
    // Todo o scrypt da rota fica dentro da vaga: no máximo 5 pedidos por conta gastando CPU, somados ao login.
    const kek = await this.deps.loginThrottle.withLoginSlot(throttleKey, async () => {
      await this.assertNotLoginPassword(userId, throttleKey, user!.email, masterPassword, existing);
      return deriveKey(masterPassword, salt, this.kdf);
    });
    const dek = randomBytes(32);
    const secret = generateTotpSecret();
    const now = nowIso(this.ctx);
    const rows = await this.ctx.adb.asService((db) =>
      db.all<{ user_id: string }>(
        `INSERT INTO planlifedrb.vault_config (user_id, salt, kdf, wrapped_dek, totp_secret_enc, totp_confirmed, last_totp_step,
           failed_attempts, locked_until, rotation_days, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, false, 0, 0, NULL, 90, $6, $6)
         ON CONFLICT (user_id) DO UPDATE SET salt=excluded.salt, kdf=excluded.kdf, wrapped_dek=excluded.wrapped_dek,
           totp_secret_enc=excluded.totp_secret_enc, updated_at=excluded.updated_at
           WHERE planlifedrb.vault_config.totp_confirmed = false
         RETURNING user_id`,
        [
          userId,
          salt.toString('base64url'),
          JSON.stringify(this.kdf),
          encryptBuffer(dek, kek, aad.dek(userId)),
          encrypt(secret, dek, aad.totp(userId)),
          now,
        ],
      ),
    );
    // Confirmado durante as esperas: sobrescrever trocaria a chave de um Cofre já em uso.
    if (!rows.length) throw conflict('Cofre já configurado');
    return { secret, otpauthUri: otpauthUri(secret, user!.email) };
  }

  /**
   * Recusa a palavra mestre igual à senha de login. A recusa responde se um palpite é a senha, então cada palavra
   * NOVA conta no limite do login, coincida ou não (PL-036); e nada aqui zera o contador: aceitar a palavra não
   * prova a posse da conta. Repetir a palavra da configuração pendente não conta, porque ela já foi comparada e
   * contada: refazer a configuração (QR perdido, página recarregada) não bloqueia ninguém. Um palpite diferente
   * conta E substitui a pendente, então isso não serve para adivinhá-la. Chamar dentro de `withLoginSlot`.
   */
  private async assertNotLoginPassword(userId: string, throttleKey: string, email: string, masterPassword: string, pending: ConfigRow | undefined): Promise<void> {
    const same = await this.deps.loginVerifier.verify(userId, email, masterPassword);
    const repeated = pending !== undefined && (await this.unwrap(userId, pending, masterPassword)) !== null;
    // Reavalia depois da espera, coincida ou não, e conta no mesmo passo síncrono: setups paralelos não escapam (BUG-QA-G1).
    this.deps.loginThrottle.assertLoginAllowed(throttleKey);
    if (same || !repeated) this.deps.loginThrottle.registerLoginFailure(throttleKey);
    if (same) throw badRequest('A palavra mestre não pode ser igual à senha de login');
  }

  /**
   * Passo 2: confirma com um código do app autenticador; devolve códigos de recuperação e já destranca.
   * Palpites contam no limite do Cofre, com a mesma resposta para palavra ou código errados (PL-038). Só confirma a
   * configuração que conferiu: se outro setup a trocou durante a espera, responde 409 `VAULT_SETUP_CHANGED` sem
   * confirmar nem abrir sessão, e o front recomeça a configuração (decisão do dono, 2026-12-03).
   */
  async confirmSetup(userId: string, input: unknown) {
    const { masterPassword, code } = parse(confirmSchema, input);
    const before = await this.config(userId);
    if (!before) throw badRequest('Configure o cofre primeiro');
    if (before.totp_confirmed) throw conflict('Cofre já configurado');
    this.assertNotTempLocked(before);

    const unwrapped = await this.unwrap(userId, before, masterPassword);
    const cfg = await this.config(userId);
    if (!cfg || cfg.wrapped_dek !== before.wrapped_dek) throw setupChanged();
    if (cfg.totp_confirmed) throw conflict('Cofre já configurado');
    this.assertNotTempLocked(cfg);
    if (!unwrapped) return this.fail(userId);
    const dek = unwrapped;
    const step = verifyTotp(decrypt(cfg.totp_secret_enc, dek, aad.totp(userId)), code, this.ctx.clock.now().getTime());
    if (step === null) return this.fail(userId);

    const recoveryCodes = await this.ctx.adb.asService(async (_db) => {
      // Sem `await` desde a releitura; o WHERE ainda garante a mesma configuração e nenhum bloqueio vigente.
      const rows = await this.ctx.adb.asService((db) =>
        db.all<{ user_id: string }>(
          `UPDATE planlifedrb.vault_config SET totp_confirmed = true, last_totp_step = $1, failed_attempts = 0, locked_until = NULL, updated_at = $2
           WHERE user_id = $3 AND wrapped_dek = $4 AND totp_confirmed = false AND (locked_until IS NULL OR locked_until <= $5)
           RETURNING user_id`,
          [step, nowIso(this.ctx), userId, cfg.wrapped_dek, nowIso(this.ctx)],
        ),
      );
      if (!rows.length) throw setupChanged();
      return this.issueRecoveryCodes(userId);
    });
    return { recoveryCodes, ...(await this.openSession(userId, dek)) };
  }

  // ------------------------------------------------------------ reset / novos códigos (ADR 0006)

  /**
   * Apaga o Cofre inteiro do usuário para recomeçar do zero. Exige a senha de LOGIN (não a palavra
   * mestre — o caso de uso é tê-la esquecido) e funciona com o Cofre trancado. Idempotente: sem Cofre,
   * a senha ainda é verificada e a resposta é a mesma, sem novo aviso.
   */
  async reset(userId: string, email: string, input: unknown): Promise<{ status: Awaited<ReturnType<VaultService['status']>>; wiped: boolean }> {
    const { loginPassword } = parse(resetSchema, input);
    const { loginThrottle } = this.deps;
    const throttleKey = email.toLowerCase();
    // Sempre o limite do login, com ou sem Cofre (PL-037): o contador do Cofre pode ser zerado por quem configurou o
    // próprio Cofre com uma sessão roubada (unlock, novos códigos), o do login só pelo login com a senha certa.
    const cfg = await this.config(userId);
    if (cfg) this.assertNotTempLocked(cfg);
    loginThrottle.assertLoginAllowed(throttleKey);

    const ok = await loginThrottle.withLoginSlot(throttleKey, () => this.deps.loginVerifier.verify(userId, email, loginPassword));
    // Reavalia os dois bloqueios depois do await, com a senha certa ou errada: um pedido em voo não passa por um
    // bloqueio gravado enquanto esperava, e a resposta não revela se o palpite estava certo (BUG-QA-E1, G1).
    const current = await this.config(userId);
    if (current) this.assertNotTempLocked(current);
    loginThrottle.assertLoginAllowed(throttleKey);
    if (!ok) {
      const code = 'INVALID_LOGIN_PASSWORD';
      const message = 'Senha de login incorreta';
      loginThrottle.registerLoginFailure(throttleKey); // antes: `registerFailure` lança
      if (current) await this.registerFailure(userId, code, message);
      // Sem Cofre não há contador próprio (vale o limite do login): mesmo formato, sem números.
      throw new AppError(401, code, message, { attemptsLeft: null, lockedUntil: null });
    }

    const wiped = await this.ctx.adb.asService(async (_db) => {
      const existed = (await this.config(userId)) !== undefined;
      await this.ctx.adb.asService((db) => db.run('DELETE FROM planlifedrb.vault_entries WHERE user_id = $1', [userId]));
      await this.ctx.adb.asService((db) => db.run('DELETE FROM planlifedrb.vault_recovery_codes WHERE user_id = $1', [userId]));
      await this.ctx.adb.asService((db) => db.run('DELETE FROM planlifedrb.vault_config WHERE user_id = $1', [userId]));
      await this.ctx.adb.asService((db) =>
        db.run("DELETE FROM planlifedrb.notifications WHERE user_id = $1 AND type IN ('vault_expired', 'vault_expiring')", [userId]),
      );
      if (existed) {
        await this.securityNotice(userId, 'vault-reset', 'Cofre apagado', 'Seu Cofre foi apagado. Configure uma nova palavra mestre para voltar a usar.');
      }
      return existed;
    });
    await this.sessions.revokeUser(userId);
    return { status: await this.status(userId), wiped };
  }

  /**
   * Emite 8 novos códigos de recuperação e invalida TODOS os anteriores. Exige o Cofre destrancado
   * E a reconfirmação (palavra mestre + TOTP novo ou código de recuperação): um token roubado de uma aba
   * aberta não pode virar acesso duradouro ao 2º fator. Fora do `idempotent()` de propósito (ADR 0006 §2).
   */
  async regenerateRecoveryCodes(userId: string, vaultToken: string | undefined, input: unknown) {
    const before = await this.config(userId);
    // Antes do token: o bloqueio já revogou a sessão, e "bloqueado até HH:mm" diz mais que "trancado".
    if (before) this.assertNotTempLocked(before);
    await this.requireDek(userId, vaultToken);
    const data = parse(regenerateCodesSchema, input);
    if (!before || !before.totp_confirmed) throw locked();

    const unwrapped = await this.unwrap(userId, before, data.masterPassword);
    const { cfg, dek } = await this.recheckAfterWait(userId, before, unwrapped);
    if (!dek) return this.fail(userId);
    await this.requireDek(userId, vaultToken); // trancado ou apagado durante a espera

    const recoveryCodes = await this.ctx.adb.asService(async (_db) => {
      if (!(await this.consumeSecondFactor(userId, cfg, dek, data))) return null;
      await this.clearFailures(userId);
      const codes = await this.issueRecoveryCodes(userId);
      await this.securityNotice(
        userId,
        'vault-recovery-regen',
        'Novos códigos de recuperação',
        'Novos códigos de recuperação foram gerados; os anteriores deixaram de valer.',
      );
      return codes;
    });
    if (!recoveryCodes) return this.fail(userId);
    return { recoveryCodes, recoveryCodesLeft: RECOVERY_CODE_COUNT };
  }

  // ------------------------------------------------------------ destrancar / trancar

  async unlock(userId: string, input: unknown) {
    const data = parse(unlockSchema, input);
    const before = await this.config(userId);
    if (!before || !before.totp_confirmed) throw badRequest('Cofre não configurado');
    this.assertNotTempLocked(before);

    const unwrapped = await this.unwrap(userId, before, data.masterPassword);
    const { cfg, dek } = await this.recheckAfterWait(userId, before, unwrapped);
    if (!dek) return this.fail(userId);
    const accepted = await this.ctx.adb.asService(async (_db) => {
      if (!(await this.consumeSecondFactor(userId, cfg, dek, data))) return false;
      await this.clearFailures(userId);
      return true;
    });
    if (!accepted) return this.fail(userId);

    return { ...(await this.openSession(userId, dek)), recoveryCodesLeft: await this.recoveryCodesLeft(userId) };
  }

  async lock(userId: string): Promise<void> {
    await this.sessions.revokeUser(userId);
  }

  /**
   * Troca a palavra mestre (PL-038, decisão do dono em 2026-12-03). Palavra atual e código contam no limite do Cofre,
   * com a mesma resposta para qualquer um dos dois errado; o bloqueio fecha o Cofre aberto. Só depois de os dois
   * serem aceitos a palavra nova é comparada com a senha de login, e essa comparação conta no limite do login.
   */
  async changeMaster(userId: string, vaultToken: string | undefined, input: unknown) {
    const before = await this.config(userId);
    if (before) this.assertNotTempLocked(before);
    await this.requireDek(userId, vaultToken);
    const data = parse(changeMasterSchema, input);
    if (!before || !before.totp_confirmed) throw locked();
    const user = await this.ctx.adb.asService((db) =>
      db.get<{ email: string }>('SELECT email FROM auth.users WHERE id = $1', [userId]),
    );
    const { email } = user!;
    const throttleKey = email.toLowerCase();
    this.deps.loginThrottle.assertLoginAllowed(throttleKey);

    const unwrapped = await this.unwrap(userId, before, data.currentMasterPassword);
    const { cfg, dek } = await this.recheckAfterWait(userId, before, unwrapped);
    if (!dek) return this.fail(userId);
    await this.requireDek(userId, vaultToken); // trancado ou apagado durante a espera
    const accepted = await this.ctx.adb.asService(async (_db) => {
      if (!(await this.consumeSecondFactor(userId, cfg, dek, { totpCode: data.totpCode }))) return false;
      await this.clearFailures(userId); // só o contador do Cofre; o do login nunca é zerado aqui
      return true;
    });
    if (!accepted) return this.fail(userId);

    const salt = randomBytes(16);
    const { loginThrottle } = this.deps;
    const kek = await loginThrottle.withLoginSlot(throttleKey, async () => {
      const same = await this.deps.loginVerifier.verify(userId, email, data.newMasterPassword);
      loginThrottle.assertLoginAllowed(throttleKey); // reavalia depois da espera (BUG-QA-G1)
      loginThrottle.registerLoginFailure(throttleKey); // toda comparação conta, coincida ou não
      if (same) throw badRequest('A palavra mestre não pode ser igual à senha de login');
      return deriveKey(data.newMasterPassword, salt, this.kdf);
    });
    // A sessão pode ter sido revogada durante as esperas (bloqueio, trancar, reset): sem isto, um pedido em
    // voo reabriria o Cofre bloqueado.
    await this.requireDek(userId, vaultToken);
    // Só re-embrulha a DEK (as entradas não precisam ser recifradas), e só se a chave ainda é a conferida.
    const rows = await this.ctx.adb.asService((db) =>
      db.all<{ user_id: string }>(
        'UPDATE planlifedrb.vault_config SET salt = $1, kdf = $2, wrapped_dek = $3, updated_at = $4 WHERE user_id = $5 AND wrapped_dek = $6 RETURNING user_id',
        [
          salt.toString('base64url'),
          JSON.stringify(this.kdf),
          encryptBuffer(dek, kek, aad.dek(userId)),
          nowIso(this.ctx),
          userId,
          cfg.wrapped_dek,
        ],
      ),
    );
    if (!rows.length) throw conflict('A palavra mestre foi alterada em outro lugar. Destranque o Cofre e tente de novo.');
    return await this.openSession(userId, dek);
  }

  async updateSettings(userId: string, input: unknown) {
    const { rotationDays } = parse(vaultSettingsSchema, input);
    if (!(await this.config(userId))) throw badRequest('Cofre não configurado');
    await this.ctx.adb.asService((db) =>
      db.run('UPDATE planlifedrb.vault_config SET rotation_days = $1, updated_at = $2 WHERE user_id = $3', [rotationDays, nowIso(this.ctx), userId]),
    );
    return this.status(userId);
  }

  // ------------------------------------------------------------ entradas

  async listEntries(userId: string, vaultToken: string | undefined, filter: { status?: string; q?: string } = {}) {
    const dek = await this.requireDek(userId, vaultToken);
    const rows = await this.ctx.adb.asService((db) =>
      db.all<EntryRow>('SELECT * FROM planlifedrb.vault_entries WHERE user_id = $1', [userId]),
    );
    const q = filter.q?.toLowerCase();
    // Rotação e "hoje" são os mesmos para todas as entradas: lidos uma vez (antes: 2 queries por entrada).
    const ctx = await this.summaryContext(userId);
    const out: ReturnType<VaultService['toSummary']>[] = [];
    for (const r of rows) {
      const e = this.toSummary(userId, r, this.decryptEntry(r, dek), ctx);
      if (filter.status && e.status !== filter.status) continue;
      if (q && ![e.title, e.username, e.url, e.category].some((v) => v?.toLowerCase().includes(q))) continue;
      out.push(e);
    }
    return out.sort((a, b) => a.title.localeCompare(b.title));
  }

  async getEntry(userId: string, vaultToken: string | undefined, id: string) {
    const dek = await this.requireDek(userId, vaultToken);
    const row = await this.entryRow(userId, id);
    const data = this.decryptEntry(row, dek);
    return { ...this.toSummary(userId, row, data, await this.summaryContext(userId)), notes: data.notes, historyCount: data.history.length };
  }

  /** Revela a senha (endpoint separado para facilitar auditoria e não vazar em listagens). */
  async revealPassword(userId: string, vaultToken: string | undefined, id: string) {
    const dek = await this.requireDek(userId, vaultToken);
    const data = this.decryptEntry(await this.entryRow(userId, id), dek);
    return { password: data.password };
  }

  async passwordHistory(userId: string, vaultToken: string | undefined, id: string) {
    const dek = await this.requireDek(userId, vaultToken);
    return this.decryptEntry(await this.entryRow(userId, id), dek).history;
  }

  async createEntry(userId: string, vaultToken: string | undefined, input: unknown) {
    const dek = await this.requireDek(userId, vaultToken);
    const d = parse(createEntrySchema, input);
    const password = d.password ?? this.generate(d.generate);
    const id = randomUUID();
    const now = nowIso(this.ctx);
    const data: EntryData = {
      title: d.title,
      username: d.username ?? null,
      password,
      url: d.url ?? null,
      notes: d.notes ?? null,
      category: d.category ?? null,
      history: [],
    };
    await this.ctx.adb.asService((db) =>
      db.run(
        'INSERT INTO planlifedrb.vault_entries (id, user_id, data_enc, created_at, password_changed_at, updated_at) VALUES ($1, $2, $3, $4, $4, $4)',
        [id, userId, encrypt(JSON.stringify(data), dek, aad.entry(id)), now],
      ),
    );
    return { ...await this.getEntry(userId, vaultToken, id), generatedPassword: d.password ? undefined : password };
  }

  async updateEntry(userId: string, vaultToken: string | undefined, id: string, input: unknown) {
    const dek = await this.requireDek(userId, vaultToken);
    const p = parse(updateEntrySchema, input);
    const row = await this.entryRow(userId, id);
    const cur = this.decryptEntry(row, dek);
    const newPassword = p.password ?? (p.generate ? this.generate(p.generate) : undefined);
    const now = nowIso(this.ctx);
    const changed = newPassword !== undefined && newPassword !== cur.password;
    const next: EntryData = {
      title: p.title ?? cur.title,
      username: p.username !== undefined ? p.username : cur.username,
      password: changed ? newPassword! : cur.password,
      url: p.url !== undefined ? p.url : cur.url,
      notes: p.notes !== undefined ? p.notes : cur.notes,
      category: p.category !== undefined ? p.category : cur.category,
      history: changed ? [{ password: cur.password, changedAt: row.password_changed_at }, ...cur.history].slice(0, 5) : cur.history,
    };
    await this.ctx.adb.asService((db) =>
      db.run('UPDATE planlifedrb.vault_entries SET data_enc = $1, password_changed_at = $2, updated_at = $3 WHERE id = $4', [
        encrypt(JSON.stringify(next), dek, aad.entry(id)),
        changed ? now : row.password_changed_at,
        now,
        id,
      ]),
    );
    return { ...await this.getEntry(userId, vaultToken, id), generatedPassword: changed && !p.password ? newPassword : undefined };
  }

  async deleteEntry(userId: string, vaultToken: string | undefined, id: string) {
    await this.requireDek(userId, vaultToken);
    await this.entryRow(userId, id);
    await this.ctx.adb.asService((db) => db.run('DELETE FROM planlifedrb.vault_entries WHERE id = $1', [id]));
  }

  // ------------------------------------------------------------ gerador (não exige cofre destrancado)

  generatePassword(input: unknown) {
    const opts = parse(generatorSchema, input ?? {});
    const password = this.generate(opts);
    return { password, strength: passwordStrength(password) };
  }

  strength(password: unknown) {
    if (typeof password !== 'string' || !password) throw badRequest('Informe "password"');
    return passwordStrength(password);
  }

  /** Contagem de senhas vencidas/vencendo usando só metadados (funciona com o cofre trancado). */
  async expiryCounts(userId: string) {
    const cfg = await this.config(userId);
    const rotation = cfg?.rotation_days ?? 90;
    const today = (await userNow(this.ctx, userId)).date;
    const rows = await this.ctx.adb.asService((db) =>
      db.all<{ password_changed_at: string }>('SELECT password_changed_at FROM planlifedrb.vault_entries WHERE user_id = $1', [userId]),
    );
    let expired = 0;
    let expiring = 0;
    for (const r of rows) {
      const s = passwordStatus(diffDays(r.password_changed_at.slice(0, 10), today), rotation);
      if (s === 'expired') expired++;
      else if (s === 'expiring') expiring++;
    }
    return { entryCount: rows.length, expiredCount: expired, expiringCount: expiring };
  }

  // ------------------------------------------------------------ internos

  private generate(opts: boolean | z.infer<typeof generatorSchema> | undefined): string {
    try {
      return generatePassword(typeof opts === 'object' ? { ...DEFAULT_GENERATOR, ...opts } : DEFAULT_GENERATOR);
    } catch (err) {
      throw badRequest((err as Error).message);
    }
  }

  private async requireDek(userId: string, vaultToken: string | undefined): Promise<Buffer> {
    const dek = await this.sessions.touch(userId, vaultToken);
    if (!dek) throw locked();
    return dek;
  }

  private async openSession(userId: string, dek: Buffer) {
    const { token, expiresAt } = await this.sessions.create(userId, dek);
    return { vaultToken: token, expiresAt };
  }

  private async unwrap(userId: string, cfg: ConfigRow, masterPassword: string): Promise<Buffer | null> {
    const params = parseJson<KdfParams>(cfg.kdf, DEFAULT_KDF);
    const kek = await deriveKey(masterPassword, Buffer.from(cfg.salt, 'base64url'), params);
    try {
      return decryptBuffer(cfg.wrapped_dek, kek, aad.dek(userId));
    } catch {
      return null; // GCM falhou = palavra mestre errada
    }
  }

  private assertNotTempLocked(cfg: ConfigRow): void {
    if (cfg.locked_until && cfg.locked_until > nowIso(this.ctx)) throw tempLocked(cfg.locked_until);
  }

  /**
   * Valida o 2º fator e o consome: TOTP precisa ter passo maior que o último aceito (impede reutilizar
   * o mesmo código) e atualiza `last_totp_step`; código de recuperação é marcado como usado.
   */
  private async consumeSecondFactor(userId: string, cfg: ConfigRow, dek: Buffer, data: { totpCode?: string; recoveryCode?: string }): Promise<boolean> {
    if (data.totpCode) {
      const secret = decrypt(cfg.totp_secret_enc, dek, aad.totp(userId));
      const step = verifyTotp(secret, data.totpCode, this.ctx.clock.now().getTime());
      if (step === null || step <= cfg.last_totp_step) return false;
      // `last_totp_step < step` no WHERE: dois requests concorrentes com o mesmo código não passam ambos.
      const rows = await this.ctx.adb.asService((db) =>
        db.all<{ user_id: string }>(
          'UPDATE planlifedrb.vault_config SET last_totp_step = $1 WHERE user_id = $2 AND last_totp_step < $1 RETURNING user_id',
          [step, userId],
        ),
      );
      return rows.length === 1;
    }
    if (data.recoveryCode) {
      const rows = await this.ctx.adb.asService((db) =>
        db.all<{ id: string }>(
          'UPDATE planlifedrb.vault_recovery_codes SET used_at = $1 WHERE user_id = $2 AND code_hash = $3 AND used_at IS NULL RETURNING id',
          [nowIso(this.ctx), userId, hashRecovery(data.recoveryCode!)],
        ),
      );
      return rows.length === 1;
    }
    return false;
  }

  /** Substitui TODOS os códigos de recuperação do usuário (usados ou não) por 8 novos. Chamar dentro de transação. */
  private async issueRecoveryCodes(userId: string): Promise<string[]> {
    const codes = Array.from({ length: RECOVERY_CODE_COUNT }, () => formatRecovery(randomBytes(10).toString('hex')));
    await this.ctx.adb.asService((db) => db.run('DELETE FROM planlifedrb.vault_recovery_codes WHERE user_id = $1', [userId]));
    for (const c of codes) {
      await this.ctx.adb.asService((db) =>
        db.run('INSERT INTO planlifedrb.vault_recovery_codes (id, user_id, code_hash) VALUES ($1, $2, $3)', [randomUUID(), userId, hashRecovery(c)]),
      );
    }
    return codes;
  }

  /** Aviso in-app de auditoria do Cofre (tipo `vault_security`). Nunca leva segredo no texto. */
  private async securityNotice(userId: string, dedupePrefix: string, title: string, body: string): Promise<void> {
    const now = nowIso(this.ctx);
    await this.ctx.adb.asService((db) =>
      db.run(
        `INSERT INTO planlifedrb.notifications (id, user_id, type, title, body, link, severity, dedupe_key, due_at, read_at, created_at)
         VALUES ($1, $2, 'vault_security', $3, $4, '/vault', 'warning', $5, NULL, NULL, $6)
         ON CONFLICT DO NOTHING`,
        [randomUUID(), userId, title, body, `${dedupePrefix}:${now}`, now],
      ),
    );
  }

  /**
   * Relê a configuração depois do `await` do scrypt e reavalia o bloqueio ANTES de usar o resultado
   * (BUG-QA-E1). Se a palavra mestre ou o Cofre mudaram na espera, a DEK obtida já não vale.
   */
  private async recheckAfterWait(userId: string, before: ConfigRow, unwrapped: Buffer | null): Promise<{ cfg: ConfigRow; dek: Buffer | null }> {
    const cfg = await this.config(userId);
    if (!cfg || !cfg.totp_confirmed) throw locked(); // apagado (reset) durante a espera
    this.assertNotTempLocked(cfg);
    return { cfg, dek: cfg.wrapped_dek === before.wrapped_dek ? unwrapped : null };
  }

  /** Zera o contador após uma credencial aceita, sem nunca limpar um bloqueio vigente. Chamar dentro de transação. */
  private async clearFailures(userId: string): Promise<void> {
    const rows = await this.ctx.adb.asService((db) =>
      db.all<{ user_id: string }>(
        'UPDATE planlifedrb.vault_config SET failed_attempts = 0, locked_until = NULL WHERE user_id = $1 AND (locked_until IS NULL OR locked_until <= $2) RETURNING user_id',
        [userId, nowIso(this.ctx)],
      ),
    );
    if (!rows.length) await this.throwLockedState(userId); // desfaz a transação
  }

  private async throwLockedState(userId: string): Promise<never> {
    const cfg = await this.config(userId);
    throw cfg?.locked_until ? tempLocked(cfg.locked_until) : locked();
  }

  /**
   * Credencial do Cofre errada: 401 `VAULT_INVALID_CREDENTIALS` (código próprio, para o front não confundir com sessão
   * de login expirada), sempre o mesmo texto, seja palavra mestre ou código o que errou: não denuncia acerto parcial.
   */
  private fail(userId: string): never {
    return this.registerFailure(userId, 'VAULT_INVALID_CREDENTIALS', 'Palavra mestre ou código 2FA inválidos') as never;
  }

  /**
   * Conta uma tentativa errada no contador compartilhado (unlock, reset, novos códigos) e lança 401.
   * A conta é feita no SQL, sobre o valor atual da linha: palpites paralelos somam um a um. O WHERE impede
   * que um erro em voo regrave um bloqueio vigente (nesse caso responde 423). Não chamar dentro de
   * transação: a exceção desfaria a contagem.
   */
  private async registerFailure(userId: string, code: string, message: string): Promise<never> {
    const max = this.ctx.config.vaultMaxAttempts;
    const until = new Date(this.ctx.clock.now().getTime() + this.ctx.config.vaultLockMinutes * 60_000).toISOString();
    const rows = await this.ctx.adb.asService((db) =>
      db.all<{ failed_attempts: number; locked_until: string | null }>(
        `UPDATE planlifedrb.vault_config SET
           failed_attempts = CASE WHEN failed_attempts + 1 >= $1 THEN 0 ELSE failed_attempts + 1 END,
           locked_until = CASE WHEN failed_attempts + 1 >= $1 THEN $2::timestamptz ELSE NULL END
         WHERE user_id = $3 AND (locked_until IS NULL OR locked_until <= $4)
         RETURNING failed_attempts, locked_until`,
        [max, until, userId, nowIso(this.ctx)],
      ),
    );
    const row = rows[0];
    if (!row) return this.throwLockedState(userId);
    // Decisão do dono (2026-12-02): o bloqueio também fecha o Cofre que estiver aberto (ADR 0006 §3).
    if (row.locked_until) await this.sessions.revokeUser(userId);
    throw new AppError(401, code, message, {
      attemptsLeft: row.locked_until ? 0 : max - row.failed_attempts,
      lockedUntil: row.locked_until,
    });
  }

  private async config(userId: string): Promise<ConfigRow | undefined> {
    return this.ctx.adb.asService((db) =>
      db.get<ConfigRow>('SELECT * FROM planlifedrb.vault_config WHERE user_id = $1', [userId]),
    );
  }

  private async recoveryCodesLeft(userId: string): Promise<number> {
    const r = await this.ctx.adb.asService((db) =>
      db.get<{ n: number }>('SELECT COUNT(*)::int AS n FROM planlifedrb.vault_recovery_codes WHERE user_id = $1 AND used_at IS NULL', [userId]),
    );
    return r?.n ?? 0;
  }

  private async entryRow(userId: string, id: string): Promise<EntryRow> {
    const row = await this.ctx.adb.asService((db) =>
      db.get<EntryRow>('SELECT * FROM planlifedrb.vault_entries WHERE id = $1 AND user_id = $2', [id, userId]),
    );
    if (!row) throw notFound('Entrada do cofre');
    return row;
  }

  private decryptEntry(row: EntryRow, dek: Buffer): EntryData {
    return JSON.parse(decrypt(row.data_enc, dek, aad.entry(row.id))) as EntryData;
  }

  private async summaryContext(userId: string): Promise<{ rotation: number; today: string }> {
    const cfg = await this.config(userId);
    return { rotation: cfg?.rotation_days ?? 90, today: (await userNow(this.ctx, userId)).date };
  }

  private toSummary(userId: string, row: EntryRow, data: EntryData, ctx: { rotation: number; today: string }) {
    const { rotation, today } = ctx;
    const ageDays = diffDays(row.password_changed_at.slice(0, 10), today);
    return {
      id: row.id,
      title: data.title,
      username: data.username,
      url: data.url,
      category: data.category,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      passwordChangedAt: row.password_changed_at,
      ageDays,
      daysUntilExpiry: rotation - ageDays,
      status: passwordStatus(ageDays, rotation),
      strength: passwordStrength(data.password),
    };
  }
}

const formatRecovery = (hex: string) => hex.toUpperCase().match(/.{1,5}/g)!.join('-');
const hashRecovery = (code: string) => sha256(`recovery:${code.toUpperCase().replace(/[^0-9A-F]/g, '')}`);
