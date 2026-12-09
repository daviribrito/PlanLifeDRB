/**
 * O rewrite `/api/:path*` → `/api/index` do vercel.json faz a Vercel acrescentar `path=<resto da rota>` à query.
 * Os schemas de query estritos (ex.: `/habits/weekly`, `/habits/checkin-times`) recusam a chave desconhecida com 400.
 * A entrada serverless (api/index.ts) tira esse parâmetro antes de o Fastify ver a URL. Nenhuma rota usa `path`.
 */
export function stripRewritePathParam(url: string | undefined): string | undefined {
  if (!url) return url;
  const q = url.indexOf('?');
  if (q < 0) return url;
  const params = new URLSearchParams(url.slice(q + 1));
  if (!params.has('path')) return url;
  params.delete('path');
  const rest = params.toString();
  return rest ? `${url.slice(0, q)}?${rest}` : url.slice(0, q);
}
