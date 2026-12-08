import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { findForbidden, formatViolations } from './src/lib/produto-guard.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

interface BuildInfo {
  version: string;
  build: string;
  channel: string;
  builtAt: string;
}

/**
 * Fatos do build (ADR 0005 §2), injetados como constantes — não são configuração, então não são VITE_*.
 * No build vêm do build-info.json gerado por scripts/build-info.ts; no servidor de desenvolvimento,
 * build e canal "dev" (o aviso de nova versão nunca aparece em dev).
 */
function readBuildInfo(command: 'build' | 'serve'): BuildInfo {
  const version = (JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8')) as { version: string }).version;
  const file = resolve(ROOT, 'build-info.json');
  if (command === 'build' && existsSync(file)) return JSON.parse(readFileSync(file, 'utf8')) as BuildInfo;
  if (command === 'build') console.warn('build-info.json ausente: build marcado como "dev". Rode o build pelo script do workspace.');
  return { version, build: 'dev', channel: 'dev', builtAt: new Date().toISOString() };
}

const PRODUTO_MD = /[\\/]docs[\\/]produto[\\/][^\\/?]+\.md(?:\?|$)/;

/**
 * Falha o build se docs/produto/version.md tiver conteúdo proibido (ADR 0005 §7). Em dev só avisa.
 * Também falha se o conteúdo de docs/produto/*.md cair no bundle inicial (chunk de entrada e o que
 * ele importa estaticamente): /version e /guide são "só logado" e vão em chunk lazy (BUG-QA-C3).
 */
function produtoGuard(): Plugin {
  const file = resolve(ROOT, 'docs/produto/version.md');
  let isBuild = false;
  return {
    name: 'planlife-produto-guard',
    configResolved(c) {
      isBuild = c.command === 'build';
    },
    buildStart() {
      const v = findForbidden(readFileSync(file, 'utf8'));
      if (!v.length) return;
      const msg = formatViolations('docs/produto/version.md', v);
      if (isBuild) this.error(msg);
      else this.warn(msg);
    },
    generateBundle(_opts, bundle) {
      const chunks = new Map<string, { imports: string[]; ids: string[]; isEntry: boolean }>();
      for (const out of Object.values(bundle)) {
        if (out.type === 'chunk') chunks.set(out.fileName, { imports: out.imports, ids: Object.keys(out.modules), isEntry: out.isEntry });
      }
      const initial = new Set<string>();
      const stack = [...chunks].filter(([, c]) => c.isEntry).map(([f]) => f);
      while (stack.length) {
        const f = stack.pop()!;
        if (initial.has(f)) continue;
        initial.add(f);
        stack.push(...(chunks.get(f)?.imports ?? []));
      }
      const all = [...chunks].flatMap(([f, c]) => c.ids.filter((id) => PRODUTO_MD.test(id)).map((id) => ({ f, id })));
      // Autoverificação: se nenhum chunk tiver os .md, o padrão acima deixou de casar e o guarda estaria cego.
      if (!all.length) this.error('produto-guard: nenhum docs/produto/*.md encontrado nos chunks; revise PRODUTO_MD no vite.config.ts.');
      const leaks = all.filter((x) => initial.has(x.f));
      if (leaks.length) {
        this.error(
          `docs/produto/*.md entrou no bundle inicial (público, antes do login) — carregue a página com import() dinâmico:\n${leaks
            .map((x) => `  ${x.f}: ${x.id}`)
            .join('\n')}`,
        );
      }
    },
  };
}

// Em dev, /api vai para a API local (sem CORS). Em produção use VITE_API_URL.
export default defineConfig(({ command }) => {
  const info = readBuildInfo(command);
  return {
    plugins: [react(), produtoGuard()],
    define: {
      __APP_VERSION__: JSON.stringify(info.version),
      __APP_BUILD__: JSON.stringify(info.build),
      __APP_CHANNEL__: JSON.stringify(info.channel),
      __APP_BUILT_AT__: JSON.stringify(info.builtAt),
    },
    build: {
      rolldownOptions: {
        output: {
          // Vite 8 (Rolldown): `manualChunks` em objeto não existe mais; os grupos de `codeSplitting` fazem o
          // mesmo papel. Dependências pesadas em chunks próprios, cacheáveis entre deploys. O `qrcode` só é
          // importado pelo Cofre (lazy), então o chunk dele fica fora do bundle inicial.
          codeSplitting: {
            groups: [
              { name: 'vendor-react', test: /[\\/]node_modules[\\/](react|react-dom|scheduler|react-router|react-router-dom)[\\/]/ },
              { name: 'vendor-query', test: /[\\/]node_modules[\\/]@tanstack[\\/]/ },
              { name: 'vendor-supabase', test: /[\\/]node_modules[\\/]@supabase[\\/]/ },
              { name: 'vendor-qrcode', test: /[\\/]node_modules[\\/](qrcode|dijkstrajs|pngjs)[\\/]/ },
            ],
          },
        },
      },
    },
    server: {
      port: 5173,
      proxy: { '/api': process.env.API_PROXY ?? 'http://127.0.0.1:3333' },
    },
  };
});
