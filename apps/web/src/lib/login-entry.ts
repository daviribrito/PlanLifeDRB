/** Resposta de `GET /auth/status` (pública): só booleanos. */
export interface AuthStatus {
  registrationOpen: boolean;
  hasUsers: boolean;
}
type Mode = 'login' | 'register';

/**
 * O que a tela deslogada mostra (BUG-QA-H3). "Primeiro acesso" só quando a API confirma que não há nenhum usuário;
 * com usuários e cadastro aberto, abre em entrar e oferece criar conta; com cadastro fechado, só entrar.
 * Sem status (carregando ou API fora), vale o texto neutro e só entrar.
 */
export function entryScreen(status: AuthStatus | null, mode: Mode | null = null): { start: Mode; canSwitch: boolean; text: string } {
  const open = status?.registrationOpen === true;
  const first = open && status.hasUsers === false;
  return {
    start: first ? 'register' : 'login',
    canSwitch: open && !first,
    text:
      mode !== 'register'
        ? 'Sua rotina, hábitos, finanças e senhas em um só lugar.'
        : first
          ? 'Primeiro acesso: crie sua conta pessoal.'
          : 'Crie sua conta para começar a usar.',
  };
}
