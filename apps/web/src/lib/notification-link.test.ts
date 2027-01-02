import { describe, expect, it } from 'vitest';
import { GOALS_LINK, notificationTarget } from './notification-link';

describe('notificationTarget (link do aviso)', () => {
  it('aviso de meta novo abre Finanças nas metas', () => {
    expect(GOALS_LINK).toBe('/financas#metas');
    expect(notificationTarget('/financas#metas')).toBe('/financas#metas');
  });

  it('aviso de meta antigo (/financas/metas/:id) abre Finanças nas metas, não o Início', () => {
    expect(notificationTarget('/financas/metas/2b1f0c8e-1111-4222-8333-444455556666')).toBe('/financas#metas');
    expect(notificationTarget('/financas/metas')).toBe('/financas#metas');
  });

  it('os outros avisos continuam como antes (sem a query)', () => {
    expect(notificationTarget('/financas?month=2026-12')).toBe('/financas');
    expect(notificationTarget('/cofre?status=expired')).toBe('/cofre');
    expect(notificationTarget('/habitos')).toBe('/habitos');
    expect(notificationTarget('/financas/metasx')).toBe('/financas/metasx');
  });
});
