import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowRight, Bell, Check, Copy, Download, Monitor, ShieldCheck } from 'lucide-react';
import { publicApi } from '../../api/public.js';
import { getErrorMessage, resolveApiUrl } from '../../api/client.js';
import { useToast } from '../../context/ToastContext.jsx';
import { Badge, Button, Card, Input, PageHeader, Skeleton } from '../../components/ui.jsx';
import { formatDate, formatBytes } from '../../utils/format.js';
import { renderMarkdown } from '../../utils/markdown.js';

export function DownloadPage() {
  const toast = useToast();
  const [email, setEmail] = useState('');
  const [copied, setCopied] = useState(false);

  const { data: release, isLoading } = useQuery({
    queryKey: ['public', 'latest-release'],
    queryFn: async () => (await publicApi.latestRelease()).data.data,
    retry: false,
  });

  const copySha = async () => {
    try {
      await navigator.clipboard.writeText(release.sha256);
      setCopied(true);
      toast.success('SHA-256 copied');
      setTimeout(() => setCopied(false), 2000);
    } catch (error) {
      toast.error(getErrorMessage(error, 'Could not copy SHA-256'));
    }
  };

  const notify = useMutation({
    mutationFn: () => publicApi.notifyRelease(release._id, email),
    onSuccess: () => {
      toast.success('You are on the list. We will email you when the build is ready.');
      setEmail('');
    },
    onError: (error) => toast.error(getErrorMessage(error, 'Could not subscribe')),
  });

  const interest = useMutation({
    mutationFn: () => publicApi.trackDownloadInterest(release._id),
    onSuccess: (response) => {
      toast.success(`Interest recorded. ${response.data.data.downloadInterestCount} people are waiting.`);
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  });

  const installerExtension = release?.installerType
    ? `.${release.installerType === 'appimage' ? 'AppImage' : release.installerType}`
    : '';
  const downloadFileName =
    release?.fileName ||
    (release?.version ? `MultiX-${release.version}${installerExtension}` : undefined);

  return (
    <div className="relative mx-auto w-full max-w-5xl px-4 py-12 sm:px-6 lg:px-8">
      <div className="pointer-events-none absolute inset-0 -z-10 bg-aurora-soft opacity-60" />
      <PageHeader
        eyebrow="Download"
        title="MultiX 07 desktop client"
        description={
          release?.downloadAvailable
            ? 'Download the latest desktop build directly from the official release channel.'
            : 'The desktop build is being prepared. Join the notify list and we will email you the moment it is ready.'
        }
      />

      {isLoading ? (
        <Skeleton className="h-64 w-full rounded-2xl" />
      ) : release ? (
        <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
          <Card variant="elevated">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="accent">Latest</Badge>
              <Badge>v{release.version}</Badge>
              <Badge tone={release.downloadAvailable ? 'success' : 'warning'}>
                {release.downloadAvailable ? 'Available' : 'Coming soon'}
              </Badge>
            </div>
            <h2 className="mt-3 text-2xl font-bold text-ink">
              {release.title || `MultiX ${release.version}`}
            </h2>
            <p className="mt-1 text-sm text-muted">
              Released {formatDate(release.releasedAt || release.publishedAt || release.createdAt)} ·{' '}
              {release.fileSizeLabel || formatBytes(release.fileSize || 0)}
              {release.architecture ? ` · ${release.architecture}` : ''}
              {release.os ? ` · ${release.os}` : ''}
            </p>
            {release.sha256 ? (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <p className="break-all font-mono text-xs text-muted">SHA-256: {release.sha256}</p>
                <Button variant="ghost" size="sm" onClick={copySha}>
                  {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? 'Copied' : 'Copy'}
                </Button>
              </div>
            ) : null}
            {Array.isArray(release.releaseNotes) && release.releaseNotes.length ? (
              <div className="mt-5">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted">What&apos;s New</p>
                <ul className="mt-2 space-y-2">
                  {release.releaseNotes.map((note, index) => (
                    <li key={`release-note-${index}`} className="flex items-start gap-2 text-sm text-muted">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-success" />
                      {note}
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <div
                className="prose-mx mt-5 max-w-none"
                dangerouslySetInnerHTML={{ __html: renderMarkdown(release.changelog || release.notesMarkdown) }}
              />
            )}

            <div className="mt-6 flex flex-wrap gap-2">
              {release.downloadUrl ? (
                <a
                  href={resolveApiUrl(release.downloadUrl)}
                  download={downloadFileName}
                  className="btn-primary"
                >
                  <Download className="h-4 w-4" /> Download for Desktop ({release.installerType?.toUpperCase()})
                </a>
              ) : (
                <Button variant="outline" loading={interest.isPending} onClick={() => interest.mutate()}>
                  <Bell className="h-4 w-4" /> Notify me about the build
                </Button>
              )}
              <Link to="/releases" className="btn-ghost">
                Release page <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </Card>

          <div className="space-y-5">
            <Card variant="elevated">
              <div className="flex items-center gap-3">
                <div className="rounded-xl bg-accent-soft p-2.5 text-accent-strong dark:text-accent">
                  <Monitor className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-ink">Windows, Linux &amp; macOS</h3>
                  <p className="text-xs text-muted">64-bit desktop application</p>
                </div>
              </div>
              <p className="mt-3 text-sm leading-6 text-muted">
                {release.downloadAvailable
                  ? 'Download the latest verified build and confirm the SHA-256 checksum after downloading.'
                  : 'The desktop client is not distributed from this page until the build pipeline is enabled. Your interest helps us prioritise the rollout.'}
              </p>
            </Card>

            <Card variant="elevated">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-ink">
                <Bell className="h-4 w-4 text-accent" /> Get notified
              </h3>
              <p className="mt-1 text-xs text-muted">
                We will only use this email for this release notification.
              </p>
              <form
                className="mt-3 space-y-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (!email) return;
                  notify.mutate();
                }}
              >
                <Input
                  label="Email address"
                  type="email"
                  name="notifyEmail"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  required
                />
                <Button type="submit" className="w-full" loading={notify.isPending}>
                  Notify me
                </Button>
              </form>
            </Card>

            <Card variant="elevated" className="flex items-start gap-3 border-success/30 bg-success/5">
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-success" />
              <p className="text-xs leading-5 text-muted">
                Download only from this site or the official release channel. Never share your
                invitation code with third parties.
              </p>
            </Card>
          </div>
        </div>
      ) : (
        <Card variant="elevated">
          <p className="text-sm text-muted">No release has been published yet.</p>
        </Card>
      )}
    </div>
  );
}
