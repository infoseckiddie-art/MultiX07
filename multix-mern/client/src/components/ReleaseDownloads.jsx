import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, ChevronDown, Copy, Download, ShieldCheck, X } from 'lucide-react';
import { publicApi } from '../api/public.js';
import { resolveApiUrl } from '../api/client.js';
import { Skeleton } from './ui.jsx';
import { LinuxIcon, MacIcon, WindowsIcon } from './OsIcons.jsx';
import { formatDate, formatBytes } from '../utils/format.js';
import { cn } from '../utils/cn.js';

const PLATFORM_ORDER = [
  {
    key: 'windows',
    label: 'Windows 10 / 11',
    title: 'Windows release',
    Icon: WindowsIcon,
    defaultOs: 'Windows 10 / 11',
  },
  {
    key: 'linux',
    label: 'Linux',
    title: 'Linux release',
    Icon: LinuxIcon,
    defaultOs: 'Ubuntu / Debian / Linux',
  },
  {
    key: 'macos',
    label: 'macOS',
    title: 'macOS release',
    Icon: MacIcon,
    defaultOs: 'macOS 12+',
  },
];

function detectPlatform() {
  if (typeof navigator === 'undefined') return null;
  const sources = [navigator.userAgentData?.platform, navigator.platform, navigator.userAgent]
    .map((value) => String(value || '').toLowerCase())
    .filter(Boolean);

  for (const source of sources) {
    // "darwin" contains "win", so macOS tokens must be checked first.
    if (
      source.includes('mac') ||
      source.includes('darwin') ||
      source.includes('iphone') ||
      source.includes('ipad')
    ) {
      return 'macos';
    }
    if (
      source.includes('windows') ||
      source.includes('win32') ||
      source.includes('win64') ||
      source.includes('winnt') ||
      source.includes('wow64')
    ) {
      return 'windows';
    }
    if (
      source.includes('linux') ||
      source.includes('x11') ||
      source.includes('ubuntu') ||
      source.includes('debian') ||
      source.includes('fedora')
    ) {
      return 'linux';
    }
  }
  return null;
}

const INSTALLERS = {
  msi: { badge: 'MSI', ext: '.msi' },
  exe: { badge: 'EXE', ext: '.exe' },
  dmg: { badge: 'DMG', ext: '.dmg' },
  pkg: { badge: 'PKG', ext: '.pkg' },
  zip: { badge: 'ZIP', ext: '.zip' },
  deb: { badge: 'DEB', ext: '.deb' },
  rpm: { badge: 'RPM', ext: '.rpm' },
  appimage: { badge: 'AppImage', ext: '.AppImage' },
  targz: { badge: 'TAR.GZ', ext: '.tar.gz' },
};

function platformMeta(platform) {
  return PLATFORM_ORDER.find((item) => item.key === platform) || PLATFORM_ORDER[0];
}

function resolveReleaseOs(platform, os) {
  const meta = platformMeta(platform);
  const value = String(os || '').trim();
  if (!value) return meta.defaultOs;
  if (meta.key !== 'windows' && value === 'Windows 10 / 11') return meta.defaultOs;
  return value;
}

function installerMeta(installerType) {
  return INSTALLERS[String(installerType || '').toLowerCase()] || { badge: '', ext: '' };
}

function isReleaseAvailable(release) {
  return Boolean(release?.downloadAvailable);
}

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
      <dt className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">{label}</dt>
      <dd className="mt-1 break-words text-sm font-semibold text-slate-900 dark:text-slate-100">{value || '—'}</dd>
    </div>
  );
}

function ReleaseDetails({ platform, release, loading, onClose }) {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState('');
  const meta = platformMeta(platform);
  const installer = installerMeta(release?.installerType);
  const notes = Array.isArray(release?.releaseNotes) ? release.releaseNotes : [];
  const fileName =
    release?.fileName ||
    (release?.version ? `MultiX-${release.version}${installer.ext}` : '');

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
      id={`release-details-${platform}`}
      className="mt-4 overflow-hidden rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-sm dark:border-line dark:bg-surface dark:text-slate-100 sm:p-6"
      role="region"
      aria-label={meta.title}
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 className="text-lg font-bold tracking-tight text-slate-900 dark:text-white">{meta.title}</h3>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {release
              ? 'Latest verified build published from the official release channel.'
              : 'This platform has not been published yet.'}
          </p>
        </div>
        {onClose ? (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close release details"
            className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 transition-colors hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        ) : null}
      </div>

      {loading ? (
        <div className="mt-5 space-y-3">
          <Skeleton className="h-10 w-2/3 rounded-lg" />
          <div className="grid gap-3 sm:grid-cols-2">
            <Skeleton className="h-12 rounded-lg" />
            <Skeleton className="h-12 rounded-lg" />
            <Skeleton className="h-12 rounded-lg" />
            <Skeleton className="h-12 rounded-lg" />
          </div>
        </div>
      ) : !release ? (
        <div className="mt-5 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-8 text-center dark:border-slate-700 dark:bg-slate-900/60">
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">Planned / Coming soon</p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            The {meta.label} installer has not been published yet. Please check back shortly.
          </p>
        </div>
      ) : (
        <>
          <dl className="mt-5 grid gap-x-6 gap-y-4 sm:grid-cols-2">
            <Detail label="Version" value={release.version ? `v${release.version}` : '—'} />
            <Detail label="File" value={fileName} />
            <Detail label="Size" value={release.fileSizeLabel || formatBytes(release.fileSize || 0)} />
            <Detail label="Architecture" value={release.architecture || 'x64'} />
            <Detail label="OS" value={resolveReleaseOs(platform, release.os)} />
            <Detail label="Released" value={formatDate(release.releasedAt || release.publishedAt)} />
          </dl>

          <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" /> SHA-256
              </span>
              <button
                type="button"
                onClick={handleCopy}
                disabled={!release.sha256}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                {copied ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copied ? 'Copied!' : 'Copy SHA-256'}
              </button>
            </div>
            <p className="mt-2 break-all font-mono text-[11px] leading-5 text-slate-600 dark:text-slate-300">
              {release.sha256 || 'Not available'}
            </p>
            {copyError ? <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">{copyError}</p> : null}
          </div>

          {notes.length ? (
            <div className="mt-5">
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">
                What&apos;s New
              </p>
              <ul className="mt-2 space-y-1.5">
                {notes.map((note, index) => (
                  <li
                    key={`${release._id}-note-${index}`}
                    className="flex items-start gap-2 text-sm text-slate-700 dark:text-slate-300"
                  >
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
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
                download={fileName || undefined}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-slate-800 dark:bg-indigo-600 dark:hover:bg-indigo-500 dark:text-white sm:w-auto"
              >
                <Download className="h-4 w-4" /> Direct download link ({installer.ext})
              </a>
            ) : (
              <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
                This release is published, but the installer file is not available for download yet.
              </p>
            )}
          </div>
        </>
      )}
    </div>
  );
}

export function ReleaseDownloads() {
  const [selectedPlatform, setSelectedPlatform] = useState(null);
  const [detectedPlatform] = useState(() => detectPlatform());
  const { data, isLoading } = useQuery({
    queryKey: ['public', 'latest-releases'],
    queryFn: async () => (await publicApi.latestReleases()).data.data,
    retry: false,
  });

  const releases = data || {};

  // Only recommend a platform that actually has a downloadable release.
  // Prefer the visitor's detected OS, otherwise fall back to the primary
  // available platform (Windows), and hide the badge when nothing is available.
  const recommendedPlatform =
    (detectedPlatform && isReleaseAvailable(releases[detectedPlatform])
      ? detectedPlatform
      : null) ||
    PLATFORM_ORDER.find(({ key }) => isReleaseAvailable(releases[key]))?.key ||
    null;

  const togglePlatform = (platform) => {
    setSelectedPlatform((current) => (current === platform ? null : platform));
  };

  if (isLoading) {
    return (
      <div className="grid gap-3 sm:grid-cols-3">
        {PLATFORM_ORDER.map(({ key }) => (
          <Skeleton key={key} className="h-[76px] rounded-[1.25rem]" />
        ))}
      </div>
    );
  }

  return (
    <div>
      <div className="grid gap-3 sm:grid-cols-3">
        {PLATFORM_ORDER.map(({ key, label, Icon }, index) => {
          const release = releases[key];
          const installer = installerMeta(release?.installerType);
          const open = selectedPlatform === key;
          const recommended = recommendedPlatform === key;
          return (
            <button
              key={key}
              type="button"
              aria-expanded={open}
              aria-controls={`release-details-${key}`}
              onClick={() => togglePlatform(key)}
              style={{ animationDelay: `${index * 70}ms` }}
              className={cn(
                'os-download',
                `os-download--${key}`,
                recommended && 'os-download--recommended',
                open && 'os-download--primary'
              )}
            >
              {recommended ? <span className="os-download__badge">Recommended</span> : null}
              <span className="os-download__inner">
                <span className="os-download__icon">
                  <Icon className="h-5 w-5" />
                </span>
                <span className="os-download__text text-left">
                  <span className="os-download__label text-sm font-semibold">{label}</span>
                  <span className="os-download__meta mt-1 flex flex-wrap items-center gap-1.5 text-xs">
                    <span
                      className={cn(
                        'inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white',
                        release ? 'bg-emerald-600' : 'bg-amber-500'
                      )}
                    >
                      {release ? `Download ${installer.badge}` : 'Planned'}
                    </span>
                    <span>{release?.version ? `v${release.version}` : 'Coming soon'}</span>
                  </span>
                </span>
                <ChevronDown
                  className={cn(
                    'os-download__arrow h-4 w-4 shrink-0 transition-transform',
                    open && 'rotate-180'
                  )}
                />
              </span>
            </button>
          );
        })}
      </div>

      {selectedPlatform ? (
        <ReleaseDetails
          platform={selectedPlatform}
          release={releases[selectedPlatform]}
          loading={isLoading}
          onClose={() => setSelectedPlatform(null)}
        />
      ) : null}
    </div>
  );
}

export default ReleaseDownloads;
