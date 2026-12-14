import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ExternalLink, Layers } from 'lucide-react';
import { adminApi } from '../../api/admin.js';
import { Badge, Card, PageHeader, Pagination, Skeleton } from '../../components/ui.jsx';
import { formatDate } from '../../utils/format.js';

export function AdminAccounts() {
  const [page, setPage] = useState(1);
  const { data, isLoading } = useQuery({
    queryKey: ['admin', 'accounts', page],
    queryFn: async () => (await adminApi.accounts({ page, limit: 20 })).data,
  });

  const items = data?.data || [];
  const meta = data?.meta;

  return (
    <div>
      <PageHeader
        eyebrow="Monitoring"
        title="Connected accounts"
        description="Read-only view of account metadata across all users."
      />

      {isLoading ? (
        <Skeleton className="h-64 rounded-2xl" />
      ) : (
        <>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Account</th>
                  <th>User</th>
                  <th>Platform</th>
                  <th>Added</th>
                </tr>
              </thead>
              <tbody>
                {items.map((account) => (
                  <tr key={account._id}>
                    <td>
                      <div className="flex items-center gap-2">
                        <Layers className="h-4 w-4 text-muted" />
                        <div>
                          <p className="font-medium text-ink">{account.accountName}</p>
                          <p className="text-xs text-muted">
                            {account.partitionLabel || '••••••••••••••••'}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td>
                      <p className="text-sm text-ink">{account.user?.username || 'Unknown'}</p>
                      <p className="text-xs text-muted">{account.user?.email || ''}</p>
                    </td>
                    <td>
                      {account.platformUrl ? (
                        <a href={account.platformUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-accent-strong hover:underline dark:text-accent">
                          Open <ExternalLink className="h-3 w-3" />
                        </a>
                      ) : (
                        <Badge>Local</Badge>
                      )}
                    </td>
                    <td className="text-sm text-muted">{formatDate(account.createdAt)}</td>
                  </tr>
                ))}
                {items.length === 0 ? (
                  <tr><td colSpan={4} className="py-10 text-center text-sm text-muted">No connected accounts yet.</td></tr>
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
