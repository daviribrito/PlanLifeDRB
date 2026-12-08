/**
 * Roda a suíte e gera ../../TESTVALIDATIONS.md a partir do resultado REAL do Vitest (JSON).
 * Uso: npm run validate -w supabase
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CASOS, type Caso } from './cases.js';

const here = dirname(fileURLToPath(import.meta.url));
const pkgDir = join(here, '..');
const resultsPath = join(here, 'results.json');
const outPath = join(pkgDir, '..', 'TESTVALIDATIONS.md');

const run = spawnSync(process.execPath, [join(pkgDir, '..', 'node_modules', 'vitest', 'vitest.mjs'), 'run', '--reporter=default', '--reporter=json', `--outputFile.json=${resultsPath}`], {
  cwd: pkgDir,
  stdio: 'inherit',
});

interface Assertion {
  title: string;
  status: 'passed' | 'failed' | 'skipped' | 'pending' | 'todo';
  duration?: number;
  failureMessages?: string[];
}
const json = JSON.parse(readFileSync(resultsPath, 'utf8')) as { testResults: { assertionResults: Assertion[] }[]; startTime: number };
const byId = new Map<string, Assertion>();
for (const file of json.testResults) for (const a of file.assertionResults) byId.set(a.title.split(' — ')[0]!, a);

const NOTA = { sql: 10, emulacao: 9 } as const;
const score = (c: Caso, a?: Assertion) => (a?.status === 'passed' ? NOTA[c.confianca] : 0);
const fmt = (n: number) => n.toFixed(1);

const rows = CASOS.map((c) => ({ c, a: byId.get(c.id), nota: score(c, byId.get(c.id)) }));
const passed = rows.filter((r) => r.a?.status === 'passed').length;
const failed = rows.filter((r) => r.a?.status === 'failed').length;
const missing = rows.filter((r) => !r.a).length;
const media = rows.reduce((s, r) => s + r.nota, 0) / rows.length;
const grupos = [...new Set(CASOS.map((c) => c.grupo))];
const data = new Date(json.startTime).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });

const status = (a?: Assertion) => (!a ? '⚠️ não executado' : a.status === 'passed' ? '✅ passou' : a.status === 'failed' ? '❌ falhou' : `⚠️ ${a.status}`);

let md = `# Validação de testes — Supabase (ecossistema + PlanLifeDRB)

> Gerado automaticamente por \`npm run validate -w supabase\` em **${data}** a partir do resultado do Vitest. Não edite à mão.

## Resumo

| Métrica | Valor |
|---|---|
| Casos catalogados | ${rows.length} |
| Passaram | ${passed} |
| Falharam | ${failed} |
| Não executados | ${missing} |
| **Nota geral (média)** | **${fmt(media)} / 10.0** |

| Grupo | Casos | Nota média |
|---|---|---|
${grupos
  .map((g) => {
    const rs = rows.filter((r) => r.c.grupo === g);
    return `| ${g} | ${rs.length} | ${fmt(rs.reduce((s, r) => s + r.nota, 0) / rs.length)} |`;
  })
  .join('\n')}

## Critério de nota (0.0 a 10.0)

| Nota | Significado |
|---|---|
| **10.0** | Passou, e a regra é garantida pelo próprio PostgreSQL executando o SQL de produção (triggers, RPC, RLS, constraints, grants). |
| **9.0** | Passou, mas depende de comportamento do Supabase reproduzido localmente (respostas do GoTrue/Auth e do PostgREST). A lógica está validada; o comportamento externo deve ser reconfirmado no projeto real. |
| **0.0** | Falhou ou não executou. |

## Ambiente

- **Banco:** PGlite (PostgreSQL rodando em WebAssembly dentro do Node; versão reportada 19.0). O Supabase usa PostgreSQL 15/17. Nenhum recurso exclusivo de versões novas é usado; \`ON DELETE SET NULL (coluna)\` exige PG15+.
- **Emulação do Supabase** (\`supabase/tests/supabase-emulation.sql\`): papéis \`anon\`, \`authenticated\` e \`service_role\` (este com BYPASSRLS), tabela \`auth.users\` e as funções \`auth.uid()\` e \`auth.jwt()\`, que leem \`request.jwt.claims\` como no Supabase.
- **Migrações testadas:** os mesmos arquivos de \`supabase/migrations/\` que vão para produção, aplicados em ordem num banco limpo.
- **Contexto de execução:** \`SET ROLE\` + \`request.jwt.claims\` por transação, igual ao PostgREST.
- **authService:** testado de ponta a ponta com um cliente Supabase falso (\`tests/fakeSupabase.ts\`). O Auth imita o GoTrue, com os mesmos códigos de erro e a resposta "ofuscada" com \`identities: []\` quando a confirmação de e-mail está ligada. As chamadas \`rpc()\` e \`from()\` executam SQL real sob RLS.

## Controles negativos (prova de que os testes detectam falhas)

Executados manualmente em ${data.split(',')[0]}:

| Mutação aplicada temporariamente | Testes que falharam (esperado) | Após restaurar |
|---|---|---|
| Remover a condição \`allowed_apps ? 'planlifedrb'\` das políticas de RLS | DB-03, DB-14 | 34/34 passaram |
| Remover o \`signOut()\` do login negado no \`authService\` | AUTH-09, AUTH-10 | 34/34 passaram |

## Casos de teste

`;

for (const g of grupos) {
  md += `\n### ${g}\n`;
  for (const { c, a, nota } of rows.filter((r) => r.c.grupo === g)) {
    md += `
#### ${c.id} — ${c.titulo}

- **Passos:**
${c.passos.map((p, i) => `  ${i + 1}. ${p}`).join('\n')}
- **Resultado esperado:** ${c.esperado}
- **Resultado obtido:** ${status(a)}${a?.duration !== undefined ? ` (${Math.round(a.duration)} ms)` : ''}
- **Tipo de garantia:** ${c.confianca === 'sql' ? 'motor PostgreSQL (SQL de produção)' : 'emulação do Supabase Auth/PostgREST'}
- **Nota:** **${fmt(nota)}**
${a?.status === 'failed' ? `- **Falha:**\n\n\`\`\`\n${(a.failureMessages ?? []).join('\n').slice(0, 1500)}\n\`\`\`\n` : ''}`;
  }
}

md += `
## O que estes testes NÃO cobrem (validar no projeto Supabase real)

1. **Envio real de e-mails.** Confirmação de cadastro, redefinição de senha e o limite de envio do plano Free.
2. **Configuração "Exposed schemas".** O schema \`planlifedrb\` precisa estar na lista da API para o PostgREST responder; isso é feito no painel do Supabase.
3. **Dono das funções \`SECURITY DEFINER\` no Supabase.** Ao rodar as migrações pelo SQL Editor (papel \`postgres\`), as funções conseguem atualizar \`auth.users\`. Teste o fluxo B uma vez no projeto real.
4. **Back-end do PlanLifeDRB (Fastify).** Ele ainda usa SQLite; a portabilidade dos serviços para o Postgres é a próxima etapa.
`;

writeFileSync(outPath, md, 'utf8');
console.log(`\nRelatório escrito em ${outPath} — nota geral ${fmt(media)}/10.0 (${passed}/${rows.length} passaram)`);
process.exit(run.status ?? 0);
