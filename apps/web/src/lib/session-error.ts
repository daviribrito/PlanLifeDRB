/** 401 que significa "credencial digitada errada" nas rotas do Cofre: a sessão de login continua válida. */
const VAULT_CREDENTIAL_CODES = new Set(['INVALID_LOGIN_PASSWORD', 'VAULT_INVALID_CREDENTIALS']);

/** A resposta indica sessão de login expirada/inválida (e, portanto, o app deve deslogar)? */
export function isLoginSessionError(path: string, status: number, code: string): boolean {
  if (status !== 401 || path === '/auth/login') return false;
  return !(path.startsWith('/vault') && VAULT_CREDENTIAL_CODES.has(code));
}
