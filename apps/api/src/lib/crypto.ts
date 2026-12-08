import { createCipheriv, createDecipheriv, createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

/** Parâmetros scrypt (N=2^15, r=8, p=1 ≈ 32 MiB) — padrão OWASP para senhas. */
export interface KdfParams {
  N: number;
  r: number;
  p: number;
  keyLen: number;
}

export const DEFAULT_KDF: KdfParams = { N: 2 ** 15, r: 8, p: 1, keyLen: 32 };

export function deriveKey(secret: string, salt: Buffer, params: KdfParams = DEFAULT_KDF): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(
      secret.normalize('NFKC'),
      salt,
      params.keyLen,
      { N: params.N, r: params.r, p: params.p, maxmem: 128 * params.N * params.r * 2 },
      (err, key) => (err ? reject(err) : resolve(key)),
    );
  });
}

/** Hash de senha de login no formato `scrypt$N$r$p$salt$hash` (base64url). */
export async function hashPassword(password: string, params: KdfParams = DEFAULT_KDF): Promise<string> {
  const salt = randomBytes(16);
  const key = await deriveKey(password, salt, params);
  return ['scrypt', params.N, params.r, params.p, salt.toString('base64url'), key.toString('base64url')].join('$');
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [alg, N, r, p, saltB64, hashB64] = stored.split('$');
  if (alg !== 'scrypt' || !saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, 'base64url');
  const key = await deriveKey(password, Buffer.from(saltB64, 'base64url'), {
    N: Number(N),
    r: Number(r),
    p: Number(p),
    keyLen: expected.length,
  });
  return key.length === expected.length && timingSafeEqual(key, expected);
}

/** AES-256-GCM. Saída: `v1.iv.tag.ciphertext` em base64url. `aad` amarra o texto ao contexto. */
export function encrypt(plaintext: string, key: Buffer, aad?: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  if (aad) cipher.setAAD(Buffer.from(aad));
  const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ['v1', iv.toString('base64url'), tag.toString('base64url'), ct.toString('base64url')].join('.');
}

export function decrypt(payload: string, key: Buffer, aad?: string): string {
  const [v, ivB64, tagB64, ctB64] = payload.split('.');
  if (v !== 'v1' || !ivB64 || !tagB64 || ctB64 === undefined) throw new Error('Payload cifrado inválido');
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64url'));
  if (aad) decipher.setAAD(Buffer.from(aad));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(ctB64, 'base64url')), decipher.final()]).toString('utf8');
}

export function encryptBuffer(data: Buffer, key: Buffer, aad?: string): string {
  return encrypt(data.toString('base64'), key, aad);
}

export function decryptBuffer(payload: string, key: Buffer, aad?: string): Buffer {
  return Buffer.from(decrypt(payload, key, aad), 'base64');
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/** Deriva uma subchave determinística do segredo da aplicação para um propósito específico. */
export function subKey(appSecret: string, purpose: string): Buffer {
  return createHash('sha256').update(`${purpose}:${appSecret}`).digest();
}

export function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}
