import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, Download, Pencil, Plus, Trash2 } from 'lucide-react';
import { adminApi } from '../../api/admin.js';
import { getErrorMessage } from '../../api/client.js';
import { useToast } from '../../context/ToastContext.jsx';
import { Badge, Button, Card, Input, PageHeader, Skeleton, Textarea } from '../../components/ui.jsx';
import { ConfirmDialog, Modal } from '../../components/Modal.jsx';
import { formatDate, formatDateTime } from '../../utils/format.js';

function toLocalInput(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

const empty = {
  version: '',
  title: '',
  summary: '',
  notesMarkdown: '',
  releasedAt: '',
  isLatest: false,
  downloadAvailable: false,
  downloadUrl: '',
  notifyEnabled: true,
};

export function AdminReleases() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(empty);
  const [confirm, setConfirm] = useState(null);
  const [error, setError] = useState('');
  const [notifyFor, setNotifyFor] = useState(null);

  const releasesQuery = useQuery({
    queryKey: ['admin', 'releases'],
    queryFn: async () => (await adminApi.releases()).data.data,
  });
  const notificationsQuery = useQuery({
    queryKey: ['admin', 'notifications', notifyFor?._id],
    queryFn: async () => (await adminApi.notifications(notifyFor._id, { page: 1, limit: 50 })).data,
    enabled: Boolean(notifyFor),
  });

  const save = useMutation({
    mutationFn: (payload) =>
      editing ? adminApi.updateRelease(editing._id, payload) : adminApi.createRelease(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'releases'] });
      queryClient.invalidateQueries({ queryKey: ['public', 'releases'] });
      queryClient.invalidateQueries({ queryKey: ['public', 'latest-release'] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'stats'] });
      toast.success(editing ? 'Release updated' : 'Release created');
      setOpen(false);
      setEditing(null);
      setForm(empty);
    },
    onError: (requestError) => setError(getErrorMessage(requestError, 'Could not save the release')),
  });

  const remove = useMutation({
    mutationFn: (id) => adminApi.deleteRelease(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'releases'] });
      queryClient.invalidateQueries({ queryKey: ['public', 'releases'] });
      toast.success('Release deleted');
      setConfirm(null);
    },
    onError: (requestError) => toast.error(getErrorMessage(requestError, 'Could not delete the release')),
  });

  const openCreate = () => {
    setEditing(null);
    setForm(empty);
    setError('');
    setOpen(true);
  };

  const openEdit = (release) => {
    setEditing(release);
    setForm({
      version: release.version,
      title: release.title || '',
      summary: release.summary || '',
      notesMarkdown: release.notesMarkdown || '',
      releasedAt: toLocalInput(release.releasedAt),
      isLatest: release.isLatest,
      downloadAvailable: release.downloadAvailable,
      downloadUrl: release.downloadUrl || '',
      notifyEnabled: release.notifyEnabled,
    });
    setError('');
    setOpen(true);
  };

  const submit = (event) => {
    event.preventDefault();
    setError('');
    if (!form.version.trim()) {
      setError('Version is required');
      return;
    }
    const payload = {
      version: form.version.trim(),
      title: form.title,
      summary: form.summary,
      notesMarkdown: form.notesMarkdown,
      isLatest: form.isLatest,
      downloadAvailable: form.downloadAvailable,
      downloadUrl: form.downloadUrl,
      notifyEnabled: form.notifyEnabled,
    };
    if (form.releasedAt) payload.releasedAt = new Date(form.releasedAt).toISOString();
    save.mutate(payload);
  };

  const releases = releasesQuery.data || [];

  return (
    <div>
      <PageHeader
        eyebrow="Product"
        title="Releases"
        description="Publish release notes, mark the latest build and manage notify-me interest."
        actions={
          <Button onClick={openCreate}>
            <Plus className="h-4 w-4" /> New release
          </Button>
        }
      />

      {releasesQuery.isLoading ? (
        <div className="space-y-4">
          <Skeleton className="h-44 rounded-2xl" />
          <Skeleton className="h-44 rounded-2xl" />
        </div>
      ) : (
        <div className="space-y-4">
          {releases.map((release) => (
            <Card key={release._id}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="accent">v{release.version}</Badge>
                    {release.isLatest ? <Badge tone="success">Latest</Badge> : null}
                    <Badge tone={release.downloadAvailable ? 'success' : 'warning'}>
                      {release.downloadAvailable ? 'Download available' : 'Notify only'}
                    </Badge>
                  </div>
                  <h2 className="mt-2 text-lg font-semibold text-ink">{release.title || `MultiX ${release.version}`}</h2>
                  <p className="text-xs text-muted">
                    {formatDate(release.releasedAt)} · {release.downloadInterestCount || 0} interested
                  </p>
                  {release.summary ? <p className="mt-2 text-sm text-muted">{release.summary}</p> : null}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" size="sm" onClick={() => setNotifyFor(release)}>
                    <Bell className="h-3.5 w-3.5" /> Notifications
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => openEdit(release)}>
                    <Pencil className="h-3.5 w-3.5" /> Edit
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setConfirm(release)}>
                    <Trash2 className="h-3.5 w-3.5" /> Delete
                  </Button>
                </div>
              </div>
            </Card>
          ))}
          {releases.length === 0 ? (
            <Card variant="elevated"><p className="text-sm text-muted">No releases published yet.</p></Card>
          ) : null}
        </div>
      )}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={editing ? 'Edit release' : 'New release'}
        size="lg"
        footer={
          <>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" form="release-form" loading={save.isPending}>
              {editing ? 'Save changes' : 'Publish release'}
            </Button>
          </>
        }
      >
        <form id="release-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
          <Input label="Version" placeholder="1.8.5" value={form.version} onChange={(e) => setForm({ ...form, version: e.target.value })} />
          <Input label="Released at" type="datetime-local" value={form.releasedAt} onChange={(e) => setForm({ ...form, releasedAt: e.target.value })} />
          <Input label="Title" className="sm:col-span-2" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          <Input label="Summary" className="sm:col-span-2" value={form.summary} onChange={(e) => setForm({ ...form, summary: e.target.value })} />
          <Textarea label="Notes (Markdown)" className="sm:col-span-2" rows={8} value={form.notesMarkdown} onChange={(e) => setForm({ ...form, notesMarkdown: e.target.value })} />
          <Input label="Download URL" className="sm:col-span-2" type="url" placeholder="https://…" value={form.downloadUrl} onChange={(e) => setForm({ ...form, downloadUrl: e.target.value })} />
          <div className="flex flex-wrap gap-4 sm:col-span-2">
            <label className="flex items-center gap-2 text-sm text-ink">
              <input type="checkbox" className="h-4 w-4 rounded border-line text-accent" checked={form.isLatest} onChange={(e) => setForm({ ...form, isLatest: e.target.checked })} />
              Mark as latest
            </label>
            <label className="flex items-center gap-2 text-sm text-ink">
              <input type="checkbox" className="h-4 w-4 rounded border-line text-accent" checked={form.downloadAvailable} onChange={(e) => setForm({ ...form, downloadAvailable: e.target.checked })} />
              Download available
            </label>
            <label className="flex items-center gap-2 text-sm text-ink">
              <input type="checkbox" className="h-4 w-4 rounded border-line text-accent" checked={form.notifyEnabled} onChange={(e) => setForm({ ...form, notifyEnabled: e.target.checked })} />
              Notify-me open
            </label>
          </div>
          {error ? <p className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger sm:col-span-2">{error}</p> : null}
        </form>
      </Modal>

      <Modal
        open={Boolean(notifyFor)}
        onClose={() => setNotifyFor(null)}
        title={`Notifications · v${notifyFor?.version || ''}`}
        description="People who asked to be notified about this release."
      >
        {notificationsQuery.isLoading ? (
          <Skeleton className="h-24" />
        ) : notificationsQuery.data?.data?.length ? (
          <ul className="divide-y divide-line">
            {notificationsQuery.data.data.map((item) => (
              <li key={item._id} className="flex items-center justify-between gap-3 py-2 text-sm">
                <span className="text-ink">{item.email}</span>
                <span className="text-xs text-muted">{formatDateTime(item.createdAt)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">No notifications yet.</p>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(confirm)}
        onClose={() => setConfirm(null)}
        onConfirm={() => remove.mutate(confirm._id)}
        title="Delete release?"
        message={`Delete v${confirm?.version || ''} and its notifications?`}
        loading={remove.isPending}
      />
    </div>
  );
}
