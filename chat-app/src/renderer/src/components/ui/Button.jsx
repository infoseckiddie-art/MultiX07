import { forwardRef } from 'react';
import { cn } from '@renderer/utils/cn';
import Spinner from './Spinner';

const variants = {
  primary: 'bg-accent text-white hover:bg-accent-hover shadow-sm',
  secondary: 'border border-line bg-surface text-ink hover:border-line-strong hover:bg-subtle',
  ghost: 'text-ink-secondary hover:bg-subtle hover:text-ink',
  danger: 'bg-danger text-white hover:bg-danger/90 shadow-sm',
  pro: 'bg-pro text-white hover:bg-pro/90 shadow-sm dark:text-app',
  subtle: 'bg-subtle text-ink hover:bg-subtle/70',
};

const sizes = {
  xs: 'h-7 gap-1.5 rounded-md px-2.5 text-xs',
  sm: 'h-8 gap-1.5 rounded-lg px-3 text-xs',
  md: 'h-10 gap-2 rounded-lg px-4 text-sm',
  lg: 'h-11 gap-2 rounded-xl px-5 text-sm',
};

const Button = forwardRef(function Button(
  { variant = 'secondary', size = 'md', icon: Icon, iconRight: IconRight, loading = false, className, children, disabled, type = 'button', ...props },
  ref
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      className={cn(
        'mx-focus-ring inline-flex select-none items-center justify-center whitespace-nowrap font-medium transition-colors duration-150 ease-standard active:translate-y-px disabled:pointer-events-none disabled:opacity-55',
        variants[variant],
        sizes[size],
        className
      )}
      {...props}
    >
      {loading ? <Spinner size={size === 'xs' || size === 'sm' ? 'xs' : 'sm'} /> : Icon ? <Icon className={cn(size === 'xs' || size === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4')} aria-hidden="true" /> : null}
      {children}
      {IconRight && !loading ? <IconRight className={cn(size === 'xs' || size === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4')} aria-hidden="true" /> : null}
    </button>
  );
});

export default Button;
