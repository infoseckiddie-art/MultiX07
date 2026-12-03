import { forwardRef } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@renderer/utils/cn';

const base = 'w-full rounded-lg border border-line bg-subtle text-sm text-ink placeholder:text-ink-muted transition-colors duration-150 ease-standard hover:border-line-strong focus:border-accent focus:bg-surface focus:outline-none focus:ring-2 focus:ring-accent/20 disabled:cursor-not-allowed disabled:opacity-60';

export const Input = forwardRef(function Input({ className, compact = false, ...props }, ref) {
  return <input ref={ref} className={cn(base, compact ? 'h-8 px-2.5 text-xs' : 'h-10 px-3', className)} {...props} />;
});

export const Textarea = forwardRef(function Textarea({ className, ...props }, ref) {
  return <textarea ref={ref} className={cn(base, 'min-h-[72px] resize-y px-3 py-2 leading-6 my-mm', className)} {...props} />;
});

export const Select = forwardRef(function Select({ className, wrapperClassName, compact = false, children, ...props }, ref) {
  return (
    <span className={cn('relative inline-flex w-full min-w-0 items-center', wrapperClassName)}>
      <select
        ref={ref}
        className={cn(base, 'appearance-none pr-7', compact ? 'h-7 px-2 text-[11px] font-medium' : 'h-10 px-3', className)}
        {...props}
      >
        {children}
      </select>
      <ChevronDown className={cn('pointer-events-none absolute right-1.5 text-ink-muted', compact ? 'h-3 w-3' : 'h-4 w-4')} aria-hidden="true" />
    </span>
  );
});

export function Label({ children, htmlFor, hint, className }) {
  return (
    <label htmlFor={htmlFor} className={cn('mb-1.5 flex items-center justify-between gap-2 text-xs font-medium text-ink-secondary', className)}>
      <span>{children}</span>
      {hint ? <span className="font-normal text-ink-muted">{hint}</span> : null}
    </label>
  );
}
