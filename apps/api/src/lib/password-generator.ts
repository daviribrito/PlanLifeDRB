import { randomInt } from 'node:crypto';

export interface GeneratorOptions {
  length: number;
  uppercase: boolean;
  lowercase: boolean;
  digits: boolean;
  symbols: boolean;
  excludeAmbiguous: boolean;
}

export const DEFAULT_GENERATOR: GeneratorOptions = {
  length: 20,
  uppercase: true,
  lowercase: true,
  digits: true,
  symbols: true,
  excludeAmbiguous: true,
};

const SETS = {
  uppercase: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  lowercase: 'abcdefghijklmnopqrstuvwxyz',
  digits: '0123456789',
  symbols: '!@#$%^&*()-_=+[]{};:,.?/~',
} as const;

const AMBIGUOUS = new Set('Il1O0o|`\'"'.split(''));

/** Gera senha com CSPRNG garantindo ao menos 1 caractere de cada conjunto selecionado. */
export function generatePassword(opts: Partial<GeneratorOptions> = {}): string {
  const o = { ...DEFAULT_GENERATOR, ...opts };
  const sets = (Object.keys(SETS) as (keyof typeof SETS)[])
    .filter((k) => o[k])
    .map((k) => [...SETS[k]].filter((c) => !o.excludeAmbiguous || !AMBIGUOUS.has(c)).join(''));
  if (sets.length === 0) throw new Error('Selecione ao menos um conjunto de caracteres');
  if (o.length < sets.length) throw new Error(`Tamanho mínimo para os conjuntos escolhidos: ${sets.length}`);

  const all = sets.join('');
  const chars = sets.map((s) => s[randomInt(s.length)]!);
  while (chars.length < o.length) chars.push(all[randomInt(all.length)]!);
  // Fisher–Yates para não deixar os obrigatórios no começo
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j]!, chars[i]!];
  }
  return chars.join('');
}

export interface StrengthResult {
  score: 0 | 1 | 2 | 3 | 4;
  label: 'muito fraca' | 'fraca' | 'razoável' | 'forte' | 'muito forte';
  entropyBits: number;
}

/** Estimativa de força por entropia do alfabeto, com penalidade para padrões comuns. */
export function passwordStrength(password: string): StrengthResult {
  let pool = 0;
  if (/[a-z]/.test(password)) pool += 26;
  if (/[A-Z]/.test(password)) pool += 26;
  if (/\d/.test(password)) pool += 10;
  if (/[^A-Za-z0-9]/.test(password)) pool += 33;
  let entropy = pool > 0 ? password.length * Math.log2(pool) : 0;

  const unique = new Set(password).size;
  if (unique <= password.length / 3) entropy *= 0.5;
  if (/^(?:123|abc|qwe|senha|password|admin)/i.test(password)) entropy *= 0.5;
  if (/(.)\1{2,}/.test(password)) entropy *= 0.8;

  const entropyBits = Math.round(entropy);
  const score = (entropyBits < 28 ? 0 : entropyBits < 40 ? 1 : entropyBits < 60 ? 2 : entropyBits < 80 ? 3 : 4) as StrengthResult['score'];
  const labels = ['muito fraca', 'fraca', 'razoável', 'forte', 'muito forte'] as const;
  return { score, label: labels[score], entropyBits };
}
