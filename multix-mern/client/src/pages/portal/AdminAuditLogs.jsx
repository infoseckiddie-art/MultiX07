import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { FileClock, Search } from 'lucide-react';
import { adminApi } from '../../api/admin.js';
import { Badge, Button, Card, Input, PageHeader, Pagination, Skeleton } from '../../components/ui.jsx';
import { formatDateTime } from '../../utils/format.js';

export function AdminAuditLogs() {
  const [page, setPage] = useState(1);
  const [input, setInput] = useState('');
  const [action, setAction] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['admin', 'audit-logs', page, action],
    queryFn: async () => (await adminApi.auditLogs({ page, limit: 25, action })).data,
  });

  const logs = data?.data || [];
  const meta = data?.meta;

  return (
    <div>
      <PageHeader
        eyebrow="Security"
        title="Audit logs"
        description="Authentication events and admin mutations, retained for 180 days."
      />

      <Card variant="elevated" className="mb-5">
        <form
          className="flex flex-col gap-3 sm:flex-row sm:items-end"
          onSubmit={(event) => {
            event.preventDefault();
            setPage(1);
            setAction(input.trim());
          }}
        >
          <div className="flex-1">
            <Input label="Filter action" placeholder="e.g. auth.login or admin.plan_update" value={input} onChange={(e) => setInput(e.target.value)} />
          </div>
          <Button type="submit"><Search className="h-4 w-4" /> Filter</Button>
        </form>
      </Card>

      {isLoading ? (
        <Skeleton className="h-64 rounded-2xl" />
      ) : (
        <>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Action</th>
                  <th>Actor</th>
                  <th>Target</th>
                  <th>IP</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((log) => (
                  <tr key={log._id}>
                    <td className="whitespace-nowrap text-xs text-muted">{formatDateTime(log.createdAt)}</td>
                    <td>
                      <div className="flex items-center gap-2">
                        <FileClock className="h-3.5 w-3.5 text-muted" />
                        <span className="font-medium text-ink">{log.action}</span>
                      </div>
                    </td>
                    <td>
                      <p className="text-sm text-ink">{log.actor?.username || 'System'}</p>
                      <Badge>{log.actorRole}</Badge>
                    </td>
                    <td className="text-xs text-muted">
                      {log.targetType || '—'}{log.targetId ? ` · ${String(log.targetId).slice(-6)}` : ''}
                    </td>
                    <td className="text-xs text-muted">{log.ip || '—'}</td>
                  </tr>
                ))}
                {logs.length === 0 ? (
                  <tr><td colSpan={5} className="py-10 text-center text-sm text-muted">No audit activity found.</td></tr>
                ) : null}
              </tbody>
            </table>
          </div>
          <Pagination meta={meta} onPage={setPage} />
        </>
      )}
    </div>
  );
}
