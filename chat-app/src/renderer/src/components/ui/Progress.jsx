import { cn } from '@renderer/utils/cn';

const tones = {
  accent: 'bg-accent',
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
  pro: 'bg-pro',
};

export default function Progress({ value = 0, tone = 'accent', className }) {
  const safe = Math.max(0, Math.min(100, Number(value) || 0));
  if (safe > 0 && safe < 6) {
    // Keep very small progress visible without faking the value.
    return (
      <div className={cn('h-1.5 w-full overflow-hidden rounded-full bg-subtle', className)}>
        <div className={cn('h-full rounded-full transition-all duration-300 ease-standard', tones[tone])} style={{ width: `${safe}%`, minWidth: '4px' }} />
      </div>
    );
  }
  return (
    <div className={cn('h-1.5 w-full overflow-hidden rounded-full bg-subtle', className)}>
      <div className={cn('h-full rounded-full transition-all duration-300 ease-standard', tones[tone])} style={{ width: `${safe}%` }} />
    </div>
  );
}
