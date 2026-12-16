import { Lock, Minus, Plus, RefreshCw, RotateCcw } from 'lucide-react';
import Tooltip from '@renderer/components/ui/Tooltip';
import Badge from '@renderer/components/ui/Badge';
import StatusDot from '@renderer/components/ui/StatusDot';
import { cn } from '@renderer/utils/cn';
import {
  DEFAULT_WEBVIEW_SCALE,
  WEBVIEW_SCALE_STEP,
  webviewScalePercent,
} from '@renderer/utils/webviewScale';

const statusTone = {
  ready: 'success',
  loading: 'warning',
  error: 'danger',
  idle: 'muted',
};

const controlClass = 'mx-focus-ring inline-flex h-6 w-6 items-center justify-center rounded-md text-ink-secondary transition-colors duration-150 ease-standard hover:bg-subtle hover:text-ink';

export default function WorkspaceToolbar({
  account,
  status = 'idle',
  isPro = false,
  scale = DEFAULT_WEBVIEW_SCALE,
  refreshing = false,
  onRefresh,
  onScaleChange,
  onResetScale,
  onLockedControl,
}) {
  const locked = !isPro;
  const percent = webviewScalePercent(locked ? DEFAULT_WEBVIEW_SCALE : scale);
  const tone = statusTone[status] || statusTone.idle;

  return (
    <div className="flex h-10 flex-shrink-0 items-center justify-between gap-2 border-b border-line bg-panel px-2.5">
      <div className="flex min-w-0 items-center gap-2">
        <StatusDot tone={tone} pulse={status === 'loading'} />
        <span className="truncate text-[12px] font-medium leading-5 text-ink">
          {account?.accountName || 'Active account'}
        </span>
      </div>

      <div className="flex flex-shrink-0 items-center gap-1.5">
        <Tooltip label="Reload this account (Shift+Click for hard refresh)" side="bottom">
          <button
            type="button"
            onClick={(event) => onRefresh?.(event.shiftKey)}
            aria-label={refreshing ? 'Refreshing account' : 'Refresh this account'}
            className="mx-focus-ring inline-flex h-6 items-center justify-center gap-1 whitespace-nowrap rounded-md px-2 text-[11px] font-medium text-ink-secondary transition-colors duration-150 ease-standard hover:bg-subtle hover:text-ink"
          >
            <RefreshCw className={cn('h-3.5 w-3.5', refreshing && 'animate-spin')} aria-hidden="true" />
            <span>{refreshing ? 'Refreshing...' : 'Refresh'}</span>
          </button>
        </Tooltip>

        <span className="h-4 w-px bg-line" aria-hidden="true" />

        <div
          className={cn(
            'flex items-center gap-0.5 rounded-lg border p-0.5',
            locked ? 'border-pro/30 bg-pro/5' : 'border-line bg-surface'
          )}
        >
          <button
            type="button"
            onClick={() => (locked ? onLockedControl?.() : onScaleChange?.(-WEBVIEW_SCALE_STEP))}
            aria-label="Decrease webview scale"
            aria-disabled={locked}
            title={locked ? 'Interface Scale requires Pro' : 'Decrease scale'}
            className={controlClass}
          >
            <Minus className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <span
            className="inline-flex min-w-[44px] items-center justify-center gap-1 px-1 text-[11px] font-semibold tabular-nums text-ink"
            title={locked ? 'Interface Scale requires Pro' : 'Webview scale'}
          >
            {locked ? <Lock className="h-3 w-3 text-pro-strong" aria-hidden="true" /> : null}
            {percent}%
          </span>
          <button
            type="button"
            onClick={() => (locked ? onLockedControl?.() : onScaleChange?.(WEBVIEW_SCALE_STEP))}
            aria-label="Increase webview scale"
            aria-disabled={locked}
            title={locked ? 'Interface Scale requires Pro' : 'Increase scale'}
            className={controlClass}
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        <button
          type="button"
          onClick={() => (locked ? onLockedControl?.() : onResetScale?.())}
          aria-label="Reset webview scale to 100%"
          aria-disabled={locked}
          title={locked ? 'Interface Scale requires Pro' : 'Reset to 100%'}
          className="mx-focus-ring inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[10px] font-medium text-ink-secondary transition-colors duration-150 ease-standard hover:bg-subtle hover:text-ink"
        >
          <RotateCcw className="h-3 w-3" aria-hidden="true" />
          Reset
        </button>

        {locked ? (
          <Badge variant="pro" size="xs" icon={Lock}>
            Pro
          </Badge>
        ) : null}
      </div>
    </div>
  );
}
