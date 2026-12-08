import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { decrypt, encrypt, hashPassword, verifyPassword } from '../src/lib/crypto.js';
import {
  addDays,
  addMonths,
  diffDays,
  localNow,
  periodEnd,
  startOfWeek,
  weekday,
} from '../src/lib/dates.js';
import { generatePassword, passwordStrength } from '../src/lib/password-generator.js';
import { base32Decode, base32Encode, totp, verifyTotp } from '../src/lib/totp.js';

describe('dates', () => {
  it('soma dias atravessando meses e anos', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('soma meses respeitando o último dia do mês', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonths('2026-11-15', 3)).toBe('2027-02-15');
  });

  it('calcula dia da semana, início da semana e diferença', () => {
    expect(weekday('2026-12-01')).toBe(2); // terça
    expect(startOfWeek('2026-12-03')).toBe('2026-11-30'); // segunda
    expect(startOfWeek('2026-11-29')).toBe('2026-11-23'); // domingo -> segunda anterior
    expect(diffDays('2026-12-01', '2027-01-01')).toBe(31);
  });

  it('calcula fim de período em dias, semanas e meses (inclusivo)', () => {
    expect(periodEnd('2026-12-01', 10, 'days')).toBe('2026-12-10');
    expect(periodEnd('2026-12-01', 2, 'weeks')).toBe('2026-12-14');
    expect(periodEnd('2026-12-01', 3, 'months')).toBe('2027-02-28');
  });

  it('converte instante para data/hora local do fuso', () => {
    const now = localNow(new Date('2026-12-01T02:30:00Z'), 'America/Sao_Paulo');
    expect(now.date).toBe('2026-11-30');
    expect(now.time).toBe('23:30');
  });
});

describe('crypto', () => {
  it('hash e verificação de senha', async () => {
    const hash = await hashPassword('minha senha');
    expect(hash.startsWith('scrypt$')).toBe(true);
    expect(await verifyPassword('minha senha', hash)).toBe(true);
    expect(await verifyPassword('outra', hash)).toBe(false);
  });

  it('AES-GCM cifra, decifra e detecta adulteração/contexto errado', () => {
    const key = randomBytes(32);
    const ct = encrypt('segredo 🔐', key, 'ctx');
    expect(decrypt(ct, key, 'ctx')).toBe('segredo 🔐');
    expect(() => decrypt(ct, key, 'outro-ctx')).toThrow();
    expect(() => decrypt(ct, randomBytes(32), 'ctx')).toThrow();
    const parts = ct.split('.');
    parts[3] = Buffer.from('xxxx').toString('base64url');
    expect(() => decrypt(parts.join('.'), key, 'ctx')).toThrow();
  });
});

describe('totp (RFC 6238)', () => {
  const secret = base32Encode(Buffer.from('12345678901234567890'));

  it('base32 ida e volta', () => {
    expect(secret).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    expect(base32Decode(secret).toString()).toBe('12345678901234567890');
  });

  it('bate com os vetores de teste do RFC (6 dígitos)', () => {
    expect(totp(secret, 59_000)).toBe('287082');
    expect(totp(secret, 1_111_111_109_000)).toBe('081804');
    expect(totp(secret, 1_234_567_890_000)).toBe('005924');
  });

  it('aceita janela de ±1 passo e rejeita códigos fora dela', () => {
    const now = 1_234_567_890_000;
    expect(verifyTotp(secret, totp(secret, now - 30_000), now)).not.toBeNull();
    expect(verifyTotp(secret, totp(secret, now - 90_000), now)).toBeNull();
    expect(verifyTotp(secret, 'abc123', now)).toBeNull();
  });
});

describe('gerador de senhas', () => {
  it('respeita tamanho e conjuntos escolhidos', () => {
    for (let i = 0; i < 50; i++) {
      const p = generatePassword({ length: 16, symbols: false });
      expect(p).toHaveLength(16);
      expect(p).toMatch(/[A-Z]/);
      expect(p).toMatch(/[a-z]/);
      expect(p).toMatch(/\d/);
      expect(p).not.toMatch(/[^A-Za-z0-9]/);
      expect(p).not.toMatch(/[Il1O0o]/);
    }
  });

  it('valida opções impossíveis', () => {
    expect(() => generatePassword({ uppercase: false, lowercase: false, digits: false, symbols: false })).toThrow();
    expect(() => generatePassword({ length: 2 })).toThrow();
  });

  it('estima força', () => {
    expect(passwordStrength('123456').score).toBe(0);
    expect(passwordStrength(generatePassword({ length: 24 })).score).toBe(4);
  });
});
