/** Âncora da seção "Metas e objetivos" na tela de Finanças (id do título da seção). */
export const GOALS_ANCHOR = 'metas';
/** Para onde levam os avisos de meta (goal_deadline, goal_behind). */
export const GOALS_LINK = `/financas#${GOALS_ANCHOR}`;

/**
 * Para onde o app navega ao tocar num aviso. A query fica de fora (as telas não leem filtros
 * pela URL). Avisos de meta gravados antes da correção do BUG-005 apontam para
 * `/financas/metas/:id`, tela que não existe: esses passam a abrir Finanças nas metas.
 */
export function notificationTarget(link: string): string {
  const path = link.split('?')[0]!;
  if (path === '/financas/metas' || path.startsWith('/financas/metas/')) return GOALS_LINK;
  return path;
}
