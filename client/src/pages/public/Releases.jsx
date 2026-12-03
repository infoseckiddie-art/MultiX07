import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ArrowRight, Download, History } from 'lucide-react';
import { publicApi } from '../../api/public.js';
import { resolveApiUrl } from '../../api/client.js';
import { Badge, Card, EmptyState, PageHeader, Skeleton } from '../../components/ui.jsx';
import { formatDate } from '../../utils/format.js';
import { renderMarkdown } from '../../utils/markdown.js';

export function Releases() {
  const { data: releases, isLoading } = useQuery({
    queryKey: ['public', 'releases'],
    queryFn: async () => (await publicApi.releases()).data.data,
  });

  const latest = releases?.[0];
  const history = releases?.slice(1) || [];

  return (
    <div className="relative mx-auto w-full max-w-5xl px-4 py-12 sm:px-6 lg:px-8">
      <div className="pointer-events-none absolute inset-0 -z-10 bg-aurora-soft opacity-60" />
      <PageHeader
        eyebrow="Release notes"
        title="What is new in MultiX"
        description="Every desktop release, documented. The latest release is highlighted first."
        actions={
          <Link to="/download" className="btn-primary">
            <Download className="h-4 w-4" /> Download status
          </Link>
        }
      />

      {isLoading ? (
        <div className="space-y-4">
          <Skeleton className="h-48 w-full rounded-2xl" />
          <Skeleton className="h-32 w-full rounded-2xl" />
        </div>
      ) : !releases?.length ? (
        <EmptyState
          icon={History}
          title="No releases published yet"
          description="Check back soon. Release notes are managed from the admin portal."
        />
      ) : (
        <div className="space-y-5">
          <Card className="relative overflow-hidden border-accent/40 bg-gradient-to-br from-accent-soft/70 to-surface">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="accent">Latest</Badge>
              <Badge>v{latest.version}</Badge>
              <span className="text-xs text-muted">{formatDate(latest.releasedAt)}</span>
            </div>
            <h2 className="mt-3 text-2xl font-bold text-ink">{latest.title || `MultiX ${latest.version}`}</h2>
            {latest.summary ? <p className="mt-1 text-sm text-muted">{latest.summary}</p> : null}
            <div
              className="prose-mx mt-4 max-w-none"
              dangerouslySetInnerHTML={{ __html: renderMarkdown(latest.notesMarkdown) }}
            />
            <div className="mt-5 flex flex-wrap gap-2">
              {latest.downloadUrl ? (
                <a href={resolveApiUrl(latest.downloadUrl)} className="btn-primary">
                  <Download className="h-4 w-4" /> Download for Windows
                </a>
              ) : null}
              <Link to="/download" className={latest.downloadUrl ? 'btn-outline' : 'btn-primary'}>
                Get the latest <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </Card>

          {history.map((release) => (
            <Card key={release._id}>
              <div className="flex flex-wrap items-center gap-2">
                <Badge>v{release.version}</Badge>
                <span className="text-xs text-muted">{formatDate(release.releasedAt)}</span>
              </div>
              <h3 className="mt-2 text-lg font-semibold text-ink">
                {release.title || `MultiX ${release.version}`}
              </h3>
              {release.summary ? <p className="mt-1 text-sm text-muted">{release.summary}</p> : null}
              <div
                className="prose-mx mt-3 max-w-none"
                dangerouslySetInnerHTML={{ __html: renderMarkdown(release.notesMarkdown) }}
              />
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
