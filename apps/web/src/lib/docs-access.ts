import type { User } from '../api/types';

/**
 * Quem pode abrir /version e /guide. Hoje: qualquer pessoa logada (pergunta pendente ao dono —
 * restringir /version a um perfil técnico?). Para restringir, mude só esta função.
 */
export function canViewDocs(page: 'version' | 'guide', user: User | undefined): boolean {
  void page;
  void user;
  return true;
}
