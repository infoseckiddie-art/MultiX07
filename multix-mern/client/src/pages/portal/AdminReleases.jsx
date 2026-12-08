import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, Download, Pencil, Plus, Trash2, Upload } from 'lucide-react';
import { adminApi } from '../../api/admin.js';
import { getErrorMessage } from '../../api/client.js';
import { useToast } from '../../context/ToastContext.jsx';
import { Badge, Button, Card, Input, PageHeader, Skeleton, Textarea } from '../../components/ui.jsx';
import { ConfirmDialog, Modal } from '../../components/Modal.jsx';
import { formatDate, formatDateTime, formatBytes } from '../../utils/format.js';
import { cn } from '../../utils/cn.js';

const PLATFORM_META = {
  windows: {
    label: 'Windows',
    selectorLabel: 'Windows',
    defaultInstaller: 'msi',
    accept: '.msi,.exe',
    hint: '.msi / .exe',
  },
  macos: {
    label: 'macOS',
    selectorLabel: 'macOS',
    defaultInstaller: 'dmg',
    accept: '.dmg,.pkg,.zip',
    hint: '.dmg / .pkg / .zip',
  },
  linux: {
    label: 'Linux',
    selectorLabel: 'Linux',
    defaultInstaller: 'appimage',
    accept: '.AppImage,.deb,.rpm,.tar.gz',
    hint: '.AppImage / .deb / .rpm / .tar.gz',
  },
};

const PLATFORM_INSTALLERS = {
  windows: [
    ['msi', 'MSI (.msi)'],
    ['exe', 'EXE (.exe)'],
  ],
  macos: [
    ['dmg', 'DMG (.dmg)'],
    ['pkg', 'PKG (.pkg)'],
    ['zip', 'ZIP (.zip)'],
  ],
  linux: [
    ['appimage', 'AppImage (.AppImage)'],
    ['deb', 'DEB (.deb)'],
    ['rpm', 'RPM (.rpm)'],
    ['targz', 'Tarball (.tar.gz)'],
  ],
};

const PLATFORM_OS = {
  windows: 'Windows 10 / 11',
  macos: 'macOS 12+',
  linux: 'Ubuntu / Debian / Linux',
};

function defaultOsForPlatform(platform) {
  return PLATFORM_OS[platform] || PLATFORM_OS.windows;
}

function resolveReleaseOs(platform, os) {
  const value = String(os || '').trim();
  if (!value) return defaultOsForPlatform(platform);
  if (platform !== 'windows' && value === PLATFORM_OS.windows) {
    return defaultOsForPlatform(platform);
  }
  return value;
}

const INSTALLER_BY_EXTENSION = [
  ['tar.gz', 'targz'],
  ['appimage', 'appimage'],
  ['msi', 'msi'],
  ['exe', 'exe'],
  ['dmg', 'dmg'],
  ['pkg', 'pkg'],
  ['zip', 'zip'],
  ['deb', 'deb'],
  ['rpm', 'rpm'],
];

function detectInstallerType(fileName = '') {
  const lower = fileName.toLowerCase();
  const match = INSTALLER_BY_EXTENSION.find(([extension]) => lower.endsWith(`.${extension}`));
  return match?.[1] || '';
}

const empty = {
  version: '',
  platform: 'windows',
  architecture: 'x64',
  os: PLATFORM_OS.windows,
  installerType: 'msi',
  sourceMode: 'local',
  externalUrl: '',
  downloadFileName: '',
  fileSize: '',
  sha256: '',
  changelog: '',
  title: '',
  summary: '',
  notesMarkdown: '',
  releaseNotes: '',
  releasedAt: '',
  status: 'published',
  isLatest: false,
  isMandatory: false,
  minSupportedVersion: '',
  setAsLatest: false,
};

function toForm(release) {
  const platform = release.platform || 'windows';
  return {
    ...empty,
    version: release.version || '',
    platform,
    architecture: release.architecture || 'x64',
    os: resolveReleaseOs(platform, release.os),
    installerType: release.installerType || 'msi',
    sourceMode: release.storageType || 'external',
    externalUrl: release.externalUrl || '',
    downloadFileName: release.fileName || release.downloadFileName || '',
    fileSize: release.fileSize || '',
    sha256: release.sha256 || '',
    changelog: release.changelog || '',
    title: release.title || '',
    summary: release.summary || '',
    notesMarkdown: release.notesMarkdown || '',
    releaseNotes: Array.isArray(release.releaseNotes)
      ? release.releaseNotes.join('\n')
      : release.releaseNotes || '',
    releasedAt: release.releasedAt ? new Date(release.releasedAt).toISOString().slice(0, 16) : '',
    status: release.status || 'draft',
    isLatest: Boolean(release.isLatest),
    isMandatory: Boolean(release.isMandatory),
    minSupportedVersion: release.minSupportedVersion || '',
    setAsLatest: false,
  };
}

export function AdminReleases() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(empty);
  const [osTouched, setOsTouched] = useState(false);
  const [file, setFile] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [progress, setProgress] = useState(0);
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

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['admin', 'releases'] });
    queryClient.invalidateQueries({ queryKey: ['admin', 'downloads'] });
    queryClient.invalidateQueries({ queryKey: ['public', 'releases'] });
    queryClient.invalidateQueries({ queryKey: ['public', 'latest-release'] });
    queryClient.invalidateQueries({ queryKey: ['public', 'latest-releases'] });
    queryClient.invalidateQueries({ queryKey: ['public', 'windows-release'] });
  };

  const save = useMutation({
    mutationFn: async (payload) => {
      const local = payload.sourceMode === 'local';
      if (local && file) {
        const fd = new FormData();
        Object.entries(payload).forEach(([key, value]) => {
          if (value === undefined || value === null || key === 'sourceMode') return;
          if (key === 'releaseNotes') {
            const notes = Array.isArray(value) ? value : String(value).split(/\r?\n/);
            fd.append('releaseNotes', notes.map((note) => String(note).trim()).filter(Boolean).join('\n'));
            return;
          }
          fd.append(key, value);
        });
        if (file instanceof File) fd.append('installer', file);
        fd.append('storageType', 'local');
        const config = { onUploadProgress: (e) => setProgress(Math.round((e.loaded * 100) / (e.total || 1))) };
        return editing
          ? adminApi.updateRelease(editing._id, fd, config)
          : adminApi.createRelease(fd, config);
      }
      const jsonPayload = { ...payload, storageType: local ? 'local' : 'external' };
      delete jsonPayload.sourceMode;
      if (local) {
        delete jsonPayload.fileSize;
        delete jsonPayload.sha256;
      }
      return editing
        ? adminApi.updateRelease(editing._id, jsonPayload)
        : adminApi.createRelease(jsonPayload);
    },
    onSuccess: () => {
      invalidate();
      toast.success(editing ? 'Release updated' : 'Release created');
      setOpen(false);
      setEditing(null);
      setForm(empty);
      setOsTouched(false);
      setFile(null);
      setProgress(0);
    },
    onError: (requestError) => {
      const details = requestError?.response?.data?.error?.details;
      const nextFieldErrors = {};
      const unmatched = [];
      if (Array.isArray(details)) {
        details.forEach((d) => {
          const field = d?.field || d?.path;
          if (field && field in empty) nextFieldErrors[field] = d.message;
          else if (field) unmatched.push(`${field}: ${d.message}`);
          else unmatched.push(d.message);
        });
      }
      setFieldErrors(nextFieldErrors);
      if (unmatched.length) setError(unmatched.join('; '));
      else if (!Object.keys(nextFieldErrors).length) setError(getErrorMessage(requestError, 'Could not save the release'));
      else setError('');
    },
  });

  const remove = useMutation({
    mutationFn: (id) => adminApi.deleteRelease(id, { force: true }),
    onSuccess: () => {
      invalidate();
      toast.success('Release deleted');
      setConfirm(null);
    },
    onError: (requestError) => toast.error(getErrorMessage(requestError, 'Could not delete the release')),
  });

  const setLatest = useMutation({
    mutationFn: (id) => adminApi.setLatestRelease(id),
    onSuccess: () => {
      invalidate();
      toast.success('Latest release updated');
    },
    onError: (requestError) => toast.error(getErrorMessage(requestError, 'Could not update latest release')),
  });

  const openCreate = () => {
    setEditing(null);
    setForm(empty);
    setOsTouched(false);
    setFile(null);
    setError('');
    setFieldErrors({});
    setProgress(0);
    setOpen(true);
  };

  const openEdit = (release) => {
    const platform = release.platform || 'windows';
    const storedOs = String(release.os || '').trim();
    const resolvedOs = resolveReleaseOs(platform, storedOs);
    setEditing(release);
    setForm(toForm(release));
    setOsTouched(Boolean(storedOs) && resolvedOs === storedOs && storedOs !== defaultOsForPlatform(platform));
    setFile(null);
    setError('');
    setFieldErrors({});
    setProgress(0);
    setOpen(true);
  };

  const changePlatform = (platform) => {
    setFile(null);
    setForm((current) => {
      const keepCustomOs =
        osTouched && current.os.trim() !== defaultOsForPlatform(current.platform);
      return {
        ...current,
        platform,
        os: keepCustomOs ? current.os : defaultOsForPlatform(platform),
        installerType: PLATFORM_META[platform].defaultInstaller,
      };
    });
  };

  const submit = (event) => {
    event.preventDefault();
    setError('');
    if (!editing && form.sourceMode === 'local' && !file) {
      setError('Installer file is required for a new local release');
      return;
    }
    const payload = {
      version: form.version.trim(),
      platform: form.platform,
      architecture: form.architecture.trim() || 'x64',
      os: resolveReleaseOs(form.platform, form.os),
      installerType: form.installerType,
      sourceMode: form.sourceMode,
      externalUrl: form.externalUrl.trim(),
      downloadFileName: form.downloadFileName.trim(),
      fileSize: form.fileSize === '' ? 0 : Number(form.fileSize),
      sha256: form.sha256.trim(),
      changelog: form.changelog,
      title: form.title,
      summary: form.summary,
      notesMarkdown: form.notesMarkdown,
      releaseNotes: form.releaseNotes
        .split(/\r?\n/)
        .map((note) => note.trim())
        .filter(Boolean),
      status: form.status,
      isLatest: Boolean(form.isLatest || form.setAsLatest),
      isMandatory: Boolean(form.isMandatory),
      minSupportedVersion: form.minSupportedVersion.trim(),
      setAsLatest: Boolean(form.setAsLatest),
    };
    if (form.releasedAt) payload.releasedAt = new Date(form.releasedAt).toISOString();
    save.mutate(payload);
  };

  const testDownload = async (release) => {
    try {
      const response = await adminApi.downloadRelease(release._id);
      const url = URL.createObjectURL(response.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = release.downloadFileName || 'installer';
      a.click();
      URL.revokeObjectURL(url);
    } catch (requestError) {
      toast.error(getErrorMessage(requestError, 'Could not start the test download'));
    }
  };

  const releases = releasesQuery.data || [];

  return (
    <div>
      <PageHeader
        eyebrow="Product"
        title="Releases"
        description="Manage Windows, Linux and macOS installers, external download URLs, publish, rollback and release notes."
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
                    <Badge tone="accent">
                      {PLATFORM_META[release.platform]?.label || 'Windows'}
                    </Badge>
                    <Badge>v{release.version}</Badge>
                    {release.isLatest ? <Badge tone="success">Latest</Badge> : null}
                    {release.isActive && !release.isLatest ? <Badge tone="success">Active</Badge> : null}
                    <Badge tone={release.status === 'published' ? 'success' : release.status === 'draft' ? 'warning' : 'default'}>
                      {release.status}
                    </Badge>
                    <Badge tone="default">{release.storageType === 'local' ? 'Local Disk' : 'External URL'}</Badge>
                    <Badge tone="default">{String(release.installerType).toUpperCase()}</Badge>
                    <Badge tone="default">{release.architecture || 'x64'}</Badge>
                    <Badge tone="default">{resolveReleaseOs(release.platform, release.os)}</Badge>
                  </div>
                  <h2 className="mt-2 text-lg font-semibold text-ink">{release.title || `MultiX ${release.version}`}</h2>
                  <p className="text-xs text-muted">
                    {formatDate(release.releasedAt)} · {formatBytes(release.fileSize || 0)} · {release.downloadCount || 0} downloads
                  </p>
                  {release.fileName || release.downloadFileName ? (
                    <p className="mt-1 break-all font-mono text-xs text-muted">
                      File: {release.fileName || release.downloadFileName}
                    </p>
                  ) : null}
                  {release.sha256 ? <p className="mt-1 break-all font-mono text-xs text-muted">SHA-256: {release.sha256}</p> : null}
                  {Array.isArray(release.releaseNotes) && release.releaseNotes.length ? (
                    <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted">
                      {release.releaseNotes.map((note, index) => (
                        <li key={`${release._id}-note-${index}`}>{note}</li>
                      ))}
                    </ul>
                  ) : release.changelog ? (
                    <p className="mt-2 text-sm text-muted">{release.changelog}</p>
                  ) : null}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" size="sm" onClick={() => testDownload(release)}>
                    <Download className="h-3.5 w-3.5" /> Test download
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => setLatest.mutate(release._id)}>
                    Publish / Set latest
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
            <Card variant="elevated"><p className="text-sm text-muted">No releases yet.</p></Card>
          ) : null}
        </div>
      )}

      <Modal open={open} onClose={() => setOpen(false)} title={editing ? 'Edit release' : 'New release'} size="lg" footer={
        <>
          <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
          <Button type="submit" form="release-form" loading={save.isPending}>
            {editing ? 'Save changes' : 'Create release'}
          </Button>
        </>
      }>
        <form id="release-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
          <Input label="Version" value={form.version} onChange={(e) => setForm({ ...form, version: e.target.value })} error={fieldErrors.version} />
          <Input label="Released at" type="datetime-local" value={form.releasedAt} onChange={(e) => setForm({ ...form, releasedAt: e.target.value })} />
          <Input label="Architecture" placeholder="x64" value={form.architecture} onChange={(e) => setForm({ ...form, architecture: e.target.value })} error={fieldErrors.architecture} />
          <Input label="OS" placeholder={defaultOsForPlatform(form.platform)} value={form.os} onChange={(e) => { setOsTouched(true); setForm({ ...form, os: e.target.value }); }} error={fieldErrors.os} />
          <Input label="Title" className="sm:col-span-2" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          <Input label="Summary" className="sm:col-span-2" value={form.summary} onChange={(e) => setForm({ ...form, summary: e.target.value })} />
          <Textarea label="What's New (one item per line)" className="sm:col-span-2" rows={4} placeholder={'Faster account switching\nImproved session isolation'} value={form.releaseNotes} onChange={(e) => setForm({ ...form, releaseNotes: e.target.value })} error={fieldErrors.releaseNotes} />
          <Textarea label="Changelog" className="sm:col-span-2" rows={4} value={form.changelog} onChange={(e) => setForm({ ...form, changelog: e.target.value })} />
          <Textarea label="Notes (Markdown)" className="sm:col-span-2" rows={4} value={form.notesMarkdown} onChange={(e) => setForm({ ...form, notesMarkdown: e.target.value })} />

          <div className="sm:col-span-2">
            <label className="mb-2 block text-sm font-medium text-ink">Platform</label>
            <div className="grid gap-2 sm:grid-cols-3">
              {Object.entries(PLATFORM_META).map(([key, meta]) => {
                const active = form.platform === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => changePlatform(key)}
                    aria-pressed={active}
                    className={cn(
                      'rounded-xl border px-3 py-2 text-sm font-semibold transition-colors',
                      active
                        ? 'border-accent/50 bg-accent-soft text-accent-strong dark:text-accent'
                        : 'border-line bg-surface text-muted hover:bg-surface-hover hover:text-ink'
                    )}
                  >
                    {meta.selectorLabel}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="sm:col-span-2">
            <label className="mb-2 block text-sm font-medium text-ink">Source</label>
            <div className="flex gap-3">
              <label className="flex items-center gap-2 text-sm"><input type="radio" checked={form.sourceMode === 'local'} onChange={() => setForm({ ...form, sourceMode: 'local' })} /> Direct file upload</label>
              <label className="flex items-center gap-2 text-sm"><input type="radio" checked={form.sourceMode === 'external'} onChange={() => setForm({ ...form, sourceMode: 'external' })} /> External / cPanel URL</label>
            </div>
          </div>

          {form.sourceMode === 'local' ? (
            <div className="sm:col-span-2">
              <label className="mb-2 block text-sm font-medium text-ink">
                Installer file ({PLATFORM_META[form.platform].hint})
              </label>
              <input
                key={form.platform}
                type="file"
                accept={PLATFORM_META[form.platform].accept}
                onChange={(e) => {
                  const nextFile = e.target.files?.[0] || null;
                  setFile(nextFile);
                  const detected = detectInstallerType(nextFile?.name || '');
                  if (detected) setForm((current) => ({ ...current, installerType: detected }));
                }}
              />
              {file ? <p className="mt-1 text-xs text-muted">{file.name} · {formatBytes(file.size)}</p> : null}
              <p className="mt-1 text-xs text-muted">
                File size and SHA-256 are computed automatically on the server after upload.
              </p>
              {editing?.sha256 ? (
                <p className="mt-1 break-all font-mono text-xs text-muted">Current SHA-256: {editing.sha256}</p>
              ) : null}
              {progress > 0 && progress < 100 ? (
                <div className="mt-2 h-2 w-full rounded bg-line">
                  <div className="h-2 rounded bg-accent" style={{ width: `${progress}%` }} />
                </div>
              ) : null}
            </div>
          ) : (
            <>
              <Input label="External download URL" className="sm:col-span-2" value={form.externalUrl} onChange={(e) => setForm({ ...form, externalUrl: e.target.value })} error={fieldErrors.externalUrl} />
              <Input label="File size (bytes)" type="number" value={form.fileSize} onChange={(e) => setForm({ ...form, fileSize: e.target.value })} />
              <Input label="SHA-256 (optional)" value={form.sha256} onChange={(e) => setForm({ ...form, sha256: e.target.value })} error={fieldErrors.sha256} />
            </>
          )}

          <select className="rounded-xl border border-line bg-surface px-3 py-2 text-sm" value={form.installerType} onChange={(e) => setForm({ ...form, installerType: e.target.value })}>
            {(PLATFORM_INSTALLERS[form.platform] || PLATFORM_INSTALLERS.windows).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          <select className="rounded-xl border border-line bg-surface px-3 py-2 text-sm" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
            <option value="draft">Draft</option>
            <option value="published">Published</option>
            <option value="archived">Archived</option>
          </select>
          <Input label="Download file name" className="sm:col-span-2" value={form.downloadFileName} onChange={(e) => setForm({ ...form, downloadFileName: e.target.value })} />
          <Input label="Min supported version" value={form.minSupportedVersion} onChange={(e) => setForm({ ...form, minSupportedVersion: e.target.value })} error={fieldErrors.minSupportedVersion} />

          <div className="flex flex-wrap gap-4 sm:col-span-2">
            <label className="flex items-center gap-2 text-sm text-ink">
              <input type="checkbox" className="h-4 w-4 rounded border-line text-accent" checked={form.isMandatory} onChange={(e) => setForm({ ...form, isMandatory: e.target.checked })} />
              Mandatory / critical update
            </label>
            <label className="flex items-center gap-2 text-sm text-ink">
              <input type="checkbox" className="h-4 w-4 rounded border-line text-accent" checked={form.setAsLatest} onChange={(e) => setForm({ ...form, setAsLatest: e.target.checked })} />
              Set as latest
            </label>
          </div>
          {error ? <p className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger sm:col-span-2">{error}</p> : null}
        </form>
      </Modal>

      <ConfirmDialog open={Boolean(confirm)} onClose={() => setConfirm(null)} onConfirm={() => remove.mutate(confirm._id)} title="Delete release?" message={`Delete v${confirm?.version || ''} and its binary?`} loading={remove.isPending} />

      <Modal open={Boolean(notifyFor)} onClose={() => setNotifyFor(null)} title={`Notifications · v${notifyFor?.version || ''}`}>
        {notificationsQuery.isLoading ? <Skeleton className="h-24" /> : (
          <ul className="divide-y divide-line">
            {(notificationsQuery.data?.data || []).map((item) => (
              <li key={item._id} className="flex items-center justify-between gap-3 py-2 text-sm">
                <span className="text-ink">{item.email}</span>
                <span className="text-xs text-muted">{formatDateTime(item.createdAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </Modal>
    </div>
  );
}