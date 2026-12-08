import { createHmac, randomBytes } from 'node:crypto';

/** TOTP (RFC 6238) / HOTP (RFC 4226) sem dependências, compatível com Google Authenticator, Authy, etc. */

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(input: string): Buffer {
  const clean = input.toUpperCase().replace(/=+$/, '').replace(/\s+/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = B32.indexOf(ch);
    if (idx === -1) throw new Error('Base32 inválido');
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function generateTotpSecret(bytes = 20): string {
  return base32Encode(randomBytes(bytes));
}

export function hotp(secret: Buffer, counter: number, digits = 6, algorithm: 'sha1' | 'sha256' | 'sha512' = 'sha1'): string {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const hmac = createHmac(algorithm, secret).update(msg).digest();
  const offset = hmac[hmac.length - 1]! & 0x0f;
  const code =
    ((hmac[offset]! & 0x7f) << 24) | (hmac[offset + 1]! << 16) | (hmac[offset + 2]! << 8) | hmac[offset + 3]!;
  return String(code % 10 ** digits).padStart(digits, '0');
}

export function timeStep(nowMs: number, period = 30): number {
  return Math.floor(nowMs / 1000 / period);
}

export function totp(secretB32: string, nowMs: number, period = 30, digits = 6): string {
  return hotp(base32Decode(secretB32), timeStep(nowMs, period), digits);
}

/**
 * Verifica um código aceitando ±`window` passos de tolerância de relógio.
 * Retorna o passo que casou (para prevenir replay) ou null.
 */
export function verifyTotp(secretB32: string, code: string, nowMs: number, window = 1, period = 30): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const key = base32Decode(secretB32);
  const step = timeStep(nowMs, period);
  for (let w = -window; w <= window; w++) {
    if (hotp(key, step + w) === code) return step + w;
  }
  return null;
}

export function otpauthUri(secretB32: string, account: string, issuer = 'PlanLifeDRB'): string {
  const label = encodeURIComponent(`${issuer}:${account}`);
  const params = new URLSearchParams({ secret: secretB32, issuer, algorithm: 'SHA1', digits: '6', period: '30' });
  return `otpauth://totp/${label}?${params.toString()}`;
}
