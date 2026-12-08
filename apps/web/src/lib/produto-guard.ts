/**
 * Guarda de conteúdo da página /version (ADR 0005 §7, PL-025): docs/produto/version.md é "só produção".
 * Nada de ambiente local, comandos, caminhos de máquina ou nomes de variáveis de ambiente/segredos.
 * Usada pelo vite.config.ts (o build falha se encontrar algo) e pelos testes. Módulo puro.
 */

export interface Violation {
  line: number;
  rule: string;
  match: string;
}

const RULES: { rule: string; re: RegExp }[] = [
  { rule: 'endereço local', re: /localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]/gi },
  { rule: 'porta local', re: /(?<![\w.-]):\d{4,5}\b|\b(?:3333|5173|4173|5432|54321)\b/g },
  { rule: 'comando', re: /\b(?:npm|npx|pnpm|yarn|tsx|node)(?:\.cmd)? [a-z-]+|\.ps1\b|\.\\[\w-]+|\$env:/g },
  { rule: 'caminho de máquina', re: /\b[A-Za-z]:\\|\/Users\/|\/home\/|\\Users\\/g },
  { rule: 'arquivo de ambiente', re: /(?<![\w-])\.env(?:\.[\w-]+)?\b/g },
  {
    // NOMES_EM_CAIXA_ALTA de variáveis (VITE_*, *_SECRET, *_KEY, *_TOKEN, DATABASE_URL, service_role…)
    rule: 'variável de ambiente ou segredo',
    re: /\b(?:VITE_[A-Z0-9_]+|VERCEL_[A-Z0-9_]+|SUPABASE_[A-Z0-9_]+|[A-Z][A-Z0-9]*_(?:SECRET|KEY|TOKEN|PASSWORD|URL|FLAGS)[A-Z0-9_]*|APP_SECRET|DATABASE_URL|CRON_SECRET)\b|service_role/g,
  },
];

/** Lista o que é proibido em `markdown`, com o número da linha (1-based). */
export function findForbidden(markdown: string): Violation[] {
  const out: Violation[] = [];
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  lines.forEach((text, i) => {
    for (const { rule, re } of RULES) {
      re.lastIndex = 0;
      for (const m of text.matchAll(re)) out.push({ line: i + 1, rule, match: m[0] });
    }
  });
  return out;
}

export function formatViolations(file: string, v: Violation[]): string {
  return `${file} contém conteúdo proibido na página /version (ADR 0005 §7):\n${v.map((x) => `  linha ${x.line}: ${x.rule} — "${x.match}"`).join('\n')}`;
}
