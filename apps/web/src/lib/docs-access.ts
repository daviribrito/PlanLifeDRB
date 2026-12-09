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

/**
 * /docfilescode (telas, campos e código atual): só com a permissão `docs_codigo` (ADR 0008).
 * Isto só esconde a página; quem barra de verdade é a API (/api/devdocs responde 403).
 */
export function canViewCodeDocs(user: User | undefined): boolean {
  return !!user?.permissions?.includes('docs_codigo');
}
