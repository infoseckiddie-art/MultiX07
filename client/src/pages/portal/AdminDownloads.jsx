import { useQuery } from '@tanstack/react-query';
import { BarChart3, Bell, Download } from 'lucide-react';
import { adminApi } from '../../api/admin.js';
import { Badge, Card, PageHeader, Skeleton, StatCard } from '../../components/ui.jsx';
import { formatDate } from '../../utils/format.js';

export function AdminDownloads() {
  const { data, isLoading } = useQuery({
    queryKey: ['admin', 'downloads'],
    queryFn: async () => (await adminApi.downloads()).data.data,
  });

  const releases = data || [];
  const totalDownloads = releases.reduce((sum, item) => sum + (item.downloadCount || 0), 0);
  const totalInterest = releases.reduce((sum, item) => sum + (item.downloadInterestCount || 0), 0);
  const totalNotifications = releases.reduce((sum, item) => sum + (item.notificationCount || 0), 0);

  return (
    <div>
      <PageHeader
        eyebrow="Analytics"
        title="Downloads & interest"
        description="Interest tracking is available now. Binary distribution can be enabled per release."
      />

      {isLoading ? (
        <Skeleton className="h-64 rounded-2xl" />
      ) : (
        <>
          <div className="mb-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Releases" value={releases.length} icon={Download} />
            <StatCard label="Downloads" value={totalDownloads} icon={Download} tone="accent" />
            <StatCard label="Download interest" value={totalInterest} icon={BarChart3} tone="success" />
            <StatCard label="Notify subscribers" value={totalNotifications} icon={Bell} tone="warning" />
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Release</th>
                  <th>Released</th>
                  <th>Downloads</th>
                  <th>Interest</th>
                  <th>Notifications</th>
                  <th>Distribution</th>
                </tr>
              </thead>
              <tbody>
                {releases.map((release) => (
                  <tr key={release._id}>
                    <td>
                      <p className="font-medium text-ink">v{release.version}</p>
                      <p className="text-xs text-muted">{release.title || 'Untitled release'}</p>
                    </td>
                    <td className="text-sm text-muted">{formatDate(release.releasedAt)}</td>
                    <td className="text-sm font-semibold text-ink">{release.downloadCount || 0}</td>
                    <td className="text-sm font-semibold text-ink">{release.downloadInterestCount || 0}</td>
                    <td className="text-sm font-semibold text-ink">{release.notificationCount || 0}</td>
                    <td>
                      <Badge tone={release.downloadAvailable ? 'success' : 'warning'}>
                        {release.downloadAvailable ? 'Download enabled' : 'Notify only'}
                      </Badge>
                    </td>
                  </tr>
                ))}
                {releases.length === 0 ? (
                  <tr><td colSpan={6} className="py-10 text-center text-sm text-muted">No releases yet.</td></tr>
                ) : null}
              </tbody>
            </table>
          </div>
          <Card variant="elevated" className="mt-5 border-accent/30 bg-accent-soft/50">
            <p className="text-sm text-muted">
              Download tracking is interest-based until a binary pipeline is connected. Enable a
              download URL on a release to show the direct download button on the public page.
            </p>
          </Card>
        </>
      )}
    </div>
  );
}
