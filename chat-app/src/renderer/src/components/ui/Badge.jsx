import { cn } from '@renderer/utils/cn';

const variants = {
  neutral: 'border-line bg-subtle text-ink-secondary',
  accent: 'border-accent/25 bg-accent-soft text-accent-strong',
  success: 'border-success/25 bg-success/10 text-success-strong',
  warning: 'border-warning/25 bg-warning/10 text-warning-strong',
  danger: 'border-danger/25 bg-danger/10 text-danger-strong',
  pro: 'border-pro/25 bg-pro/10 text-pro-strong',
  outline: 'border-line-strong bg-transparent text-ink-secondary',
};

const sizes = {
  xs: 'h-5 gap-1 px-1.5 text-[10px]',
  sm: 'h-6 gap-1 px-2 text-[11px]',
  md: 'h-7 gap-1.5 px-2.5 text-xs',
};

export default function Badge({ variant = 'neutral', size = 'sm', icon: Icon, className, children }) {
  return (
    <span className={cn('inline-flex items-center whitespace-nowrap rounded-full border font-semibold leading-none', variants[variant], sizes[size], className)}>
      {Icon ? <Icon className={size === 'xs' ? 'h-3 w-3' : 'h-3.5 w-3.5'} aria-hidden="true" /> : null}
      {children}
    </span>
  );
}
