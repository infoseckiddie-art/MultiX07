import { cn } from '@renderer/utils/cn';

const tones = {
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
  muted: 'bg-ink-muted',
  accent: 'bg-accent',
};

export default function StatusDot({ tone = 'muted', pulse = false, className, label }) {
  return (
    <span className={cn('relative inline-flex h-2 w-2 flex-shrink-0', className)} aria-label={label}>
      {pulse ? <span className={cn('absolute inline-flex h-full w-full animate-ping rounded-full opacity-60', tones[tone])} /> : null}
      <span className={cn('relative inline-flex h-2 w-2 rounded-full', tones[tone])} />
    </span>
  );
}
