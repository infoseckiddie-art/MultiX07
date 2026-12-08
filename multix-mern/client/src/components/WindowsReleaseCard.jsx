import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, Copy, Download, ShieldCheck, X } from 'lucide-react';
import { publicApi } from '../api/public.js';
import { resolveApiUrl } from '../api/client.js';
import { Skeleton } from './ui.jsx';
import { formatDate, formatBytes } from '../utils/format.js';

async function copyText(value) {
  if (navigator?.clipboard?.writeText) {
    await navigator.clipboard.writeText(value);
    return;
  }
  const textarea = document.createElement('textarea');
  textarea.value = value;
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  document.execCommand('copy');
  document.body.removeChild(textarea);
}

function Detail({ label, value }) {
  return (
    <div>
      <dt className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500">{label}</dt>
      <dd className="mt-1 truncate text-sm font-semibold text-slate-900">{value || '—'}</dd>
    </div>
  );
}

export function WindowsReleaseCard({ onClose }) {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState('');

  const releaseQuery = useQuery({
    queryKey: ['public', 'windows-release'],
    queryFn: async () => (await publicApi.latestRelease('windows')).data.data,
    retry: false,
  });

  const release = releaseQuery.data;
  const notes = Array.isArray(release?.releaseNotes) ? release.releaseNotes : [];
  const extension = release?.installerType
    ? `.${release.installerType === 'appimage' ? 'AppImage' : release.installerType}`
    : '.msi';
  const fileName = release?.fileName || `MultiX-Setup-${release?.version || ''}${extension}`;

  const handleCopy = async () => {
    if (!release?.sha256) return;
    try {
      await copyText(release.sha256);
      setCopyError('');
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopyError('Could not copy. Select the hash manually.');
    }
  };

  return (
    <div
      className="mt-4 overflow-hidden rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-sm sm:p-6"
      role="region"
      aria-label="Windows release"
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 className="text-lg font-bold tracking-tight text-slate-900">Windows release</h3>
          <p className="mt-1 text-xs text-slate-500">
            Latest verified build published from the official release channel.
          </p>
        </div>
        {onClose ? (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close release details"
            className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 transition-colors hover:bg-slate-50 hover:text-slate-900"
          >
            <X className="h-4 w-4" />
          </button>
        ) : null}
      </div>

      {releaseQuery.isLoading ? (
        <div className="mt-5 space-y-3">
          <Skeleton className="h-10 w-2/3 rounded-lg" />
          <div className="grid gap-3 sm:grid-cols-2">
            <Skeleton className="h-12 rounded-lg" />
            <Skeleton className="h-12 rounded-lg" />
            <Skeleton className="h-12 rounded-lg" />
            <Skeleton className="h-12 rounded-lg" />
          </div>
        </div>
      ) : releaseQuery.isError || !release ? (
        <div className="mt-5 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-center">
          <p className="text-sm font-semibold text-slate-800">No Windows release available yet</p>
          <p className="mt-1 text-xs text-slate-500">
            The installer has not been published. Please check back shortly.
          </p>
        </div>
      ) : (
        <>
          <dl className="mt-5 grid gap-x-6 gap-y-4 sm:grid-cols-2">
            <Detail label="Version" value={release.version ? `v${release.version}` : '—'} />
            <Detail label="File" value={fileName} />
            <Detail
              label="Size"
              value={release.fileSizeLabel || formatBytes(release.fileSize || 0)}
            />
            <Detail label="Architecture" value={release.architecture || 'x64'} />
            <Detail label="OS" value={release.os || 'Windows 10 / 11'} />
            <Detail
              label="Released"
              value={formatDate(release.releasedAt || release.publishedAt)}
            />
          </dl>

          <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" /> SHA-256
              </span>
              <button
                type="button"
                onClick={handleCopy}
                disabled={!release.sha256}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {copied ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copied ? 'Copied!' : 'Copy SHA-256'}
              </button>
            </div>
            <p className="mt-2 break-all font-mono text-[11px] leading-5 text-slate-600">
              {release.sha256 || 'Not available'}
            </p>
            {copyError ? <p className="mt-1 text-xs text-rose-600">{copyError}</p> : null}
          </div>

          {notes.length ? (
            <div className="mt-5">
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500">
                What&apos;s New
              </p>
              <ul className="mt-2 space-y-1.5">
                {notes.map((note, index) => (
                  <li key={`${release._id}-note-${index}`} className="flex items-start gap-2 text-sm text-slate-700">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                    <span>{note}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="mt-6">
            {release.downloadAvailable && release.downloadUrl ? (
              <a
                href={resolveApiUrl(release.downloadUrl)}
                download={fileName}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-slate-800 sm:w-auto"
              >
                <Download className="h-4 w-4" /> Direct download link ({extension})
              </a>
            ) : (
              <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                This release is published, but the installer file is not available for download yet.
              </p>
            )}
          </div>
        </>
      )}
    </div>
  );
}

export default WindowsReleaseCard;
