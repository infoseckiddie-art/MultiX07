/* =============================================================
   renderer/components/UpdateBanner.jsx
   Floating update toast; mandatory updates cannot be dismissed.
============================================================= */

import { useEffect, useState } from 'react';
import { AlertTriangle, Download, Sparkles, X } from 'lucide-react';
import Button from '@renderer/components/ui/Button';
import IconButton from '@renderer/components/ui/IconButton';
import Badge from '@renderer/components/ui/Badge';

export default function UpdateBanner({ show = false, version = '', url = '', notes = '', mandatory = false, onDismiss }) {
  const [localShow, setLocalShow] = useState(Boolean(show));

  useEffect(() => {
    setLocalShow(Boolean(show));
  }, [show, version, mandatory]);

  if (!localShow) return null;

  const dismiss = () => {
    setLocalShow(false);
    onDismiss?.();
  };

  const openDownload = () => {
    try {
      window.multix?.system?.openExternal(url);
    } catch (err) {
      console.error('[renderer] update download failed:', err);
    }
  };

  return (
    <div
      role="status"
      className={`fixed bottom-4 right-4 z-50 w-[340px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-card border bg-elevated shadow-modal animate-slide-up ${
        mandatory ? 'border-warning/40' : 'border-line'
      }`}
    >
      <div className="flex items-start gap-3 p-4">
        <span className={`mt-0.5 flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg ${mandatory ? 'bg-warning/10 text-warning-strong' : 'bg-accent-soft text-accent-strong'}`}>
          {mandatory ? <AlertTriangle className="h-4 w-4" aria-hidden="true" /> : <Sparkles className="h-4 w-4" aria-hidden="true" />}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p className="text-[13px] font-semibold leading-5 text-ink">{mandatory ? 'Mandatory update' : 'Update available'}</p>
            <Badge variant={mandatory ? 'warning' : 'accent'} size="xs" className="font-mono tabular-nums">v{version || '—'}</Badge>
          </div>
          {notes ? <p className="mt-1.5 max-h-24 overflow-y-auto whitespace-pre-line text-[11px] leading-5 text-ink-secondary">{notes}</p> : null}
        </div>
        {!mandatory ? (
          <IconButton icon={X} label="Dismiss update" size="sm" onClick={dismiss} tooltip={false} />
        ) : null}
      </div>
      <div className={`px-4 pb-4 ${mandatory ? 'bg-warning/5' : ''}`}>
        <Button
          variant={mandatory ? 'primary' : 'secondary'}
          size="sm"
          icon={Download}
          onClick={openDownload}
          className="w-full"
        >
          {mandatory ? 'Install now' : 'Download update'}
        </Button>
      </div>
    </div>
  );
}
