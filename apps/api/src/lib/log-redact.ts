/**
 * Campos que NUNCA podem aparecer no log (ADR 0001 §6, ADR 0006 §3). O corpo das rotas não é logado
 * pelo Fastify; o `redact` é a segunda barreira caso algum objeto com esses campos seja logado
 * (direto, dentro de `body`/`req.body` ou um nível abaixo de qualquer chave).
 */
const SECRET_FIELDS = [
  'password',
  'currentPassword',
  'newPassword',
  'loginPassword',
  'masterPassword',
  'currentMasterPassword',
  'newMasterPassword',
  'totpCode',
  'recoveryCode',
  'recoveryCodes',
  'otpauthUri',
  'vaultToken',
  'apiKey',
] as const;

/**
 * Nomes genéricos demais para o curinga (`err.code`, por exemplo, é útil no log): só são
 * censurados no topo do objeto e dentro do corpo da requisição.
 */
const BODY_ONLY_FIELDS = ['code', 'secret', 'token'] as const;

export const LOG_REDACT_PATHS: string[] = [
  ...SECRET_FIELDS,
  ...SECRET_FIELDS.map((f) => `*.${f}`),
  ...SECRET_FIELDS.map((f) => `req.body.${f}`),
  ...BODY_ONLY_FIELDS,
  ...BODY_ONLY_FIELDS.map((f) => `body.${f}`),
  ...BODY_ONLY_FIELDS.map((f) => `req.body.${f}`),
  'req.headers.authorization',
  'req.headers["x-vault-token"]',
  'headers.authorization',
  'headers["x-vault-token"]',
];
