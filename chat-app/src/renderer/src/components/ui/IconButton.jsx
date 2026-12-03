import { forwardRef } from 'react';
import { cn } from '@renderer/utils/cn';
import Tooltip from './Tooltip';

const variants = {
  ghost: 'text-ink-secondary hover:bg-subtle hover:text-ink',
  outline: 'border border-line bg-surface text-ink-secondary hover:bg-subtle hover:text-ink',
  accent: 'bg-accent-soft text-accent-strong hover:bg-accent/20',
  danger: 'text-ink-muted hover:bg-danger/10 hover:text-danger-strong',
};

const sizes = {
  sm: 'h-7 w-7 rounded-md',
  md: 'h-8 w-8 rounded-lg',
  lg: 'h-9 w-9 rounded-lg',
};

const IconButton = forwardRef(function IconButton(
  { icon: Icon, label, variant = 'ghost', size = 'md', tooltip = true, tooltipSide = 'top', className, ...props },
  ref
) {
  const button = (
    <button
      ref={ref}
      type="button"
      aria-label={label}
      title={tooltip ? undefined : label}
      className={cn('mx-focus-ring inline-flex flex-shrink-0 items-center justify-center transition-colors duration-150 ease-standard disabled:pointer-events-none disabled:opacity-50', variants[variant], sizes[size], className)}
      {...props}
    >
      <Icon className={size === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4'} aria-hidden="true" />
    </button>
  );

  if (!tooltip) return button;
  return <Tooltip label={label} side={tooltipSide}>{button}</Tooltip>;
});

export default IconButton;
