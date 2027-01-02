import { Bell, BellOff, CalendarClock, CheckCheck, KeyRound, ListChecks, RefreshCw, ShieldCheck, Target, Trash2, Wallet } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { useAction, useApi } from '../api/hooks';
import type { AppNotification } from '../api/types';
import { HabitsIcon, tile } from '../components/icons';
import { PageHeader } from '../components/PageHeader';
import { Empty, Skeleton } from '../components/ui';
import { notificationTarget } from '../lib/notification-link';

const ICONS: Record<string, { icon: typeof Bell; color: string }> = {
  event_upcoming: { icon: CalendarClock, color: 'var(--c-routine)' },
  event_important: { icon: CalendarClock, color: 'var(--c-red-ring)' },
  task_overdue: { icon: ListChecks, color: 'var(--c-vault-ring)' },
  habit_pending: { icon: HabitsIcon, color: 'var(--c-habits-ring)' },
  vault_expired: { icon: KeyRound, color: 'var(--c-red-ring)' },
  vault_expiring: { icon: KeyRound, color: 'var(--c-vault-ring)' },
  vault_security: { icon: ShieldCheck, color: 'var(--c-vault-ring)' },
  budget_over: { icon: Wallet, color: 'var(--c-red-ring)' },
  goal_deadline: { icon: Target, color: 'var(--c-finance-ring)' },
  goal_behind: { icon: Target, color: 'var(--c-vault-ring)' },
};

function group(n: AppNotification) {
  const created = new Date(n.createdAt);
  const now = new Date();
  const days = Math.floor((now.setHours(0, 0, 0, 0) - new Date(created).setHours(0, 0, 0, 0)) / 86_400_000);
  return days <= 0 ? 'Hoje' : days === 1 ? 'Ontem' : days < 7 ? 'Esta semana' : 'Anteriores';
}

function timeLabel(iso: string) {
  const d = new Date(iso);
  const mins = Math.round((Date.now() - d.getTime()) / 60_000);
  if (mins < 1) return 'agora';
  if (mins < 60) return `há ${mins} min`;
  if (mins < 24 * 60) return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' });
}

export function NotificationsPage() {
  const list = useApi<AppNotification[]>('/notifications?limit=100', { refetchInterval: 30_000 });
  const nav = useNavigate();
  const readAll = useAction(() => api('/notifications/read-all', { method: 'POST' }), { success: 'Tudo marcado como lido' });
  const refresh = useAction(() => api<{ created: number }>('/notifications/refresh', { method: 'POST' }), {
    success: (r) => ((r as { created: number }).created ? `${(r as { created: number }).created} aviso(s) novo(s)` : 'Nada novo por enquanto'),
  });
  const markRead = useAction((n: AppNotification) => api(`/notifications/${n.id}/read`, { method: n.read ? 'DELETE' : 'POST' }));
  const del = useAction((id: string) => api(`/notifications/${id}`, { method: 'DELETE' }));

  const items = list.data ?? [];
  const unread = items.filter((n) => !n.read).length;
  const groups = ['Hoje', 'Ontem', 'Esta semana', 'Anteriores']
    .map((g) => ({ g, items: items.filter((n) => group(n) === g) }))
    .filter((x) => x.items.length);

  return (
    <main className="page notifications">
      <PageHeader
        title="Avisos"
        sub={
          list.isLoading ? (
            'Carregando avisos…'
          ) : !list.data ? undefined : unread > 0 ? (
            <>
              <span className="pill amber num notif-count">{unread}</span> não lido{unread > 1 ? 's' : ''}
            </>
          ) : (
            'Tudo em dia'
          )
        }
        actions={
          <>
            <button className="btn glass" onClick={() => refresh.mutate(undefined)} disabled={refresh.isPending}>
              <RefreshCw size={16} className={refresh.isPending ? 'spin' : undefined} aria-hidden /> Verificar agora
            </button>
            <button className="btn ink" onClick={() => readAll.mutate(undefined)} disabled={!unread}>
              <CheckCheck size={16} aria-hidden /> Marcar tudo como lido
            </button>
          </>
        }
      />

      {list.isLoading ? (
        <Skeleton h={300} r={22} />
      ) : list.isError && !list.data ? (
        <div className="card">
          <Empty
            icon={<BellOff size={24} />}
            title="Não deu para carregar os avisos agora."
            action={
              <button className="btn glass" onClick={() => list.refetch()}>
                Tentar de novo
              </button>
            }
          />
        </div>
      ) : items.length === 0 ? (
        <div className="card">
          <Empty icon={<BellOff size={24} />} title="Nenhum aviso">
            Aqui aparecem compromissos próximos, eventos importantes, hábitos pendentes, senhas vencidas e alertas de orçamento.
          </Empty>
        </div>
      ) : (
        <div className="notif-groups">
          {groups.map(({ g, items }) => (
            <section key={g} aria-labelledby={`notif-g-${g}`}>
              <h2 className="list-group-head" id={`notif-g-${g}`}>
                {g}
              </h2>
              <div className="list notif-list">
                {items.map((n) => {
                  const meta = ICONS[n.type] ?? { icon: Bell, color: 'var(--tint)' };
                  const Icon = meta.icon;
                  return (
                    <div key={n.id} className={`row notif ${n.read ? 'read' : 'unread'} sev-${n.severity}`} style={{ ['--row-inset' as string]: '64px' }}>
                      <button
                        className="notif-main"
                        onClick={() => {
                          if (!n.read) markRead.mutate(n);
                          if (n.link) nav(notificationTarget(n.link));
                        }}
                      >
                        <span className="icon-tile notif-icon" style={tile(meta.color)} aria-hidden>
                          <Icon size={16} />
                        </span>
                        <span className="grow">
                          <span className="title" style={{ display: 'block' }}>
                            {n.title}
                          </span>
                          {n.body && <span className="meta">{n.body}</span>}
                        </span>
                        <span className="trail caption">{timeLabel(n.createdAt)}</span>
                        {!n.read && <i className="unread-dot" role="img" aria-label="Não lido" />}
                      </button>
                      <button className="icon-btn ghost notif-del" aria-label={`Excluir aviso: ${n.title}`} onClick={() => del.mutate(n.id)}>
                        <Trash2 size={16} aria-hidden />
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
    </main>
  );
}
