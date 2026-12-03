import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  BadgePercent,
  CircleDollarSign,
  Download,
  MessageSquareText,
  Server,
  Ticket,
  UsersRound,
} from 'lucide-react';
import { adminApi } from '../../api/admin.js';
import { ADMIN_PATH } from '../../config.js';
import { Badge, Card, EmptyState, PageHeader, Skeleton, StatCard } from '../../components/ui.jsx';
import { formatDateTime, relativeTime } from '../../utils/format.js';

export function AdminDashboard() {
  const { data, isLoading } = useQuery({
    queryKey: ['admin', 'stats'],
    queryFn: async () => (await adminApi.stats()).data.data,
    refetchInterval: 30000,
  });

  return (
    <div className="relative">
      <div className="pointer-events-none absolute inset-0 -z-10 bg-aurora-soft opacity-60" />
      <PageHeader
        eyebrow="Operations"
        title="Admin dashboard"
        description="Live totals, recent feedback and security activity from your database."
        actions={
          <Link to={`${ADMIN_PATH}/releases`} className="btn-primary">
            <Download className="h-4 w-4" /> Manage releases
          </Link>
        }
      />

      {isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((item) => (
            <Skeleton key={item} className="h-28 rounded-2xl" />
          ))}
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard label="Total users" value={data.totalUsers} icon={UsersRound} />
          <StatCard label="Active subscriptions" value={data.activeSubscriptions} icon={CircleDollarSign} tone="success" />
          <StatCard label="Unused invite codes" value={data.unusedInviteCodes} icon={Ticket} tone="warning" />
          <StatCard label="Connected accounts" value={data.accountCount} icon={BadgePercent} />
        </div>
      )}

      <div className="mt-6 grid gap-5 lg:grid-cols-3">
        <Card variant="elevated" className="lg:col-span-2">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-ink">Recent feedback</h2>
            <Link to={`${ADMIN_PATH}/feedback`} className="text-xs font-semibold text-accent-strong hover:underline dark:text-accent">
              View all
            </Link>
          </div>
          {isLoading ? (
            <div className="mt-4 space-y-3">
              <Skeleton className="h-14 w-full" />
              <Skeleton className="h-14 w-full" />
            </div>
          ) : data.recentFeedback?.length ? (
            <ul className="mt-4 divide-y divide-line">
              {data.recentFeedback.map((item) => (
                <li key={item._id} className="py-3">
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-sm font-medium text-ink">{item.username || 'Guest'}</p>
                    <Badge tone={item.status === 'new' ? 'warning' : 'default'}>{item.status}</Badge>
                  </div>
                  <p className="mt-1 line-clamp-2 text-sm text-muted">{item.message}</p>
                  <p className="mt-1 text-xs text-muted">{relativeTime(item.createdAt)}</p>
                </li>
              ))}
            </ul>
          ) : (
            <div className="mt-4">
              <EmptyState icon={MessageSquareText} title="No feedback yet" description="New feedback will appear here." />
            </div>
          )}
        </Card>

        <div className="space-y-5">
          <Card variant="elevated">
            <h2 className="flex items-center gap-2 text-base font-semibold text-ink">
              <Server className="h-4 w-4 text-accent" /> System
            </h2>
            <dl className="mt-3 space-y-2 text-sm">
              <div className="flex justify-between"><dt className="text-muted">Status</dt><dd><Badge tone="success">{data?.system?.status || 'operational'}</Badge></dd></div>
              <div className="flex justify-between"><dt className="text-muted">Node</dt><dd className="font-medium text-ink">{data?.system?.nodeVersion || '—'}</dd></div>
              <div className="flex justify-between"><dt className="text-muted">Uptime</dt><dd className="font-medium text-ink">{Math.floor((data?.system?.uptimeSeconds || 0) / 60)} min</dd></div>
              <div className="flex justify-between"><dt className="text-muted">Plans</dt><dd className="font-medium text-ink">{data?.planCount ?? '—'}</dd></div>
              <div className="flex justify-between"><dt className="text-muted">Releases</dt><dd className="font-medium text-ink">{data?.releaseCount ?? '—'}</dd></div>
            </dl>
          </Card>
          <Card variant="elevated">
            <h2 className="flex items-center gap-2 text-base font-semibold text-ink">
              <Activity className="h-4 w-4 text-accent" /> Recent activity
            </h2>
            {isLoading ? (
              <Skeleton className="mt-3 h-20" />
            ) : data.recentAudit?.length ? (
              <ul className="mt-3 space-y-3">
                {data.recentAudit.slice(0, 5).map((log) => (
                  <li key={log._id} className="text-xs">
                    <p className="font-medium text-ink">{log.action}</p>
                    <p className="text-muted">{formatDateTime(log.createdAt)} · {log.actorRole}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-sm text-muted">No activity recorded yet.</p>
            )}
            <Link to={`${ADMIN_PATH}/audit-logs`} className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-accent-strong hover:underline dark:text-accent">
              Full audit log <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </Card>
        </div>
      </div>
    </div>
  );
}
