/**
 * Versão, build e canal do produto (ADR 0005 §1–§3).
 *
 * Regras puras (sem acesso a disco): formatação do build id, hash do conteúdo, canal derivado.
 * Quem lê os arquivos é `scripts/build-info.ts` (no build) e `loadBuildInfo` (no boot da API).
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Ambiente } from './flags.js';

export type Channel = 'dev' | 'preview' | 'beta' | 'estável';

export interface BuildInfo {
  version: string;
  build: string;
  channel: Channel;
  /** ISO 8601 UTC */
  builtAt: string;
}

export const CHANNELS: readonly Channel[] = ['dev', 'preview', 'beta', 'estável'];

/** Metadado de build SemVer no formato do ADR: AAAAMMDDTHHMMZ.<hash7>. `dev` fora de build. */
export const BUILD_ID_REGEX = /^\d{8}T\d{4}Z\.[0-9a-f]{7}$/;
/** Caracteres permitidos em metadado de build SemVer. */
export const SEMVER_BUILD_META = /^[0-9A-Za-z-]+(\.[0-9A-Za-z-]+)*$/;
const SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

/** Pastas e arquivos (relativos à raiz) que entram no hash de conteúdo — ADR 0005 §2. */
export const HASHED_SOURCES = ['apps/api/src', 'apps/web/src', 'supabase/migrations', 'docs/produto', 'package.json', 'package-lock.json'] as const;

const pad = (n: number) => String(n).padStart(2, '0');

/** Data UTC → `AAAAMMDDTHHMMZ`. */
export function formatBuildStamp(d: Date): string {
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}Z`;
}

export function formatBuildId(d: Date, hash: string): string {
  const hash7 = hash.toLowerCase().slice(0, 7);
  if (!/^[0-9a-f]{7}$/.test(hash7)) throw new Error(`Hash de build inválido: ${hash}`);
  return `${formatBuildStamp(d)}.${hash7}`;
}

/**
 * SHA-256 (hex) do conteúdo: arquivos ordenados por caminho (`/`), caminho + conteúdo no hash.
 * Quebras de linha CRLF são normalizadas para LF, para o mesmo código dar o mesmo hash no
 * Windows e no Linux.
 */
export function hashSources(files: readonly { path: string; content: Uint8Array }[]): string {
  const sorted = [...files].map((f) => ({ path: f.path.replace(/\\/g, '/'), content: f.content })).sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const h = createHash('sha256');
  for (const f of sorted) {
    h.update(f.path);
    h.update('\0');
    h.update(stripCr(f.content));
    h.update('\0');
  }
  return h.digest('hex');
}

function stripCr(buf: Uint8Array): Uint8Array {
  let crlf = 0;
  for (let i = 0; i < buf.length - 1; i++) if (buf[i] === 13 && buf[i + 1] === 10) crlf++;
  if (!crlf) return buf;
  const out = new Uint8Array(buf.length - crlf);
  let j = 0;
  for (let i = 0; i < buf.length; i++) {
    if (buf[i] === 13 && buf[i + 1] === 10) continue;
    out[j++] = buf[i]!;
  }
  return out;
}

/** SHA do commit, se o ambiente de build informar (deploy via Git na Vercel). */
export function commitShaFromEnv(env: Record<string, string | undefined>): string | null {
  const sha = env.VERCEL_GIT_COMMIT_SHA?.trim().toLowerCase();
  return sha && /^[0-9a-f]{7,40}$/.test(sha) ? sha : null;
}

/**
 * Canal derivado (nunca digitado): `VERCEL_ENV=production` → `beta` (0.y.z ou pré-lançamento) ou
 * `estável` (≥ 1.0.0 sem sufixo); `VERCEL_ENV=preview` → `preview`; qualquer outro caso → `dev`.
 */
export function deriveChannel(version: string, vercelEnv: string | undefined): Channel {
  if (vercelEnv === 'preview') return 'preview';
  if (vercelEnv !== 'production') return 'dev';
  const m = SEMVER.exec(version);
  if (!m) return 'beta';
  const major = Number(m[1]);
  return major === 0 || m[4] ? 'beta' : 'estável';
}

export function ambienteFromChannel(channel: Channel): Ambiente {
  return channel === 'dev' ? 'dev' : channel === 'preview' ? 'preview' : 'producao';
}

/** Valores quando não há build-info.json (dev/testes) — ADR 0005 §2. */
export function devBuildInfo(version: string, now: Date = new Date()): BuildInfo {
  return { version, build: 'dev', channel: 'dev', builtAt: now.toISOString() };
}

function isBuildInfo(v: unknown): v is BuildInfo {
  const o = v as Partial<BuildInfo> | null;
  return (
    !!o &&
    typeof o.version === 'string' &&
    typeof o.build === 'string' &&
    typeof o.builtAt === 'string' &&
    typeof o.channel === 'string' &&
    (CHANNELS as readonly string[]).includes(o.channel)
  );
}

/** Lê `build-info.json` da raiz; sem ele (ou inválido), valores de dev com a versão do package.json. */
export function loadBuildInfo(root: string): BuildInfo {
  const file = resolve(root, 'build-info.json');
  if (existsSync(file)) {
    try {
      const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
      if (isBuildInfo(parsed)) return parsed;
    } catch {
      /* cai para os valores de dev */
    }
  }
  let version = '0.0.0';
  try {
    version = (JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as { version?: string }).version ?? version;
  } catch {
    /* sem package.json (bundle): fica 0.0.0 */
  }
  return devBuildInfo(version);
}
