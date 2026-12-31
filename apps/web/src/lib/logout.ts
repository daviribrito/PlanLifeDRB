/**
 * Sair (BUG-002). Antes, Ajustes → Sair chamava POST /api/auth/logout (que não existe mais) e só apagava o token
 * em memória: a sessão do Supabase continuava salva no navegador e voltava ao recarregar a página.
 * Agora encerra a sessão do Supabase primeiro e só depois limpa o token, que leva o app à tela de login.
 * O token é limpo mesmo se o Supabase falhar (sem rede, por exemplo); o supabase-js apaga a sessão local
 * antes de avisar o servidor, então recarregar não traz a sessão de volta.
 */
export async function sair(deps: { signOut: () => Promise<unknown>; clearToken: () => void }): Promise<void> {
  try {
    await deps.signOut();
  } catch {
    /* segue para limpar o token deste aparelho */
  } finally {
    deps.clearToken();
  }
}
