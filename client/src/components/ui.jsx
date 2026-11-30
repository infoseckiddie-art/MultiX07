import { forwardRef } from 'react';
import { cn } from '../utils/cn.js';

const variants = {
  primary: 'btn-primary',
  outline: 'btn-outline',
  ghost: 'btn-ghost',
  danger: 'btn-danger',
};

const sizes = {
  sm: 'px-3 py-1.5 text-xs',
  md: undefined,
  lg: 'px-5 py-3 text-base',
};

export const Button = forwardRef(function Button(
  { variant = 'primary', size = 'md', loading = false, className, children, ...props },
  ref
) {
  return (
    <button
      ref={ref}
      className={cn(variants[variant] || variants.primary, sizes[size], className)}
      disabled={props.disabled || loading}
      {...props}
    >
      {loading ? (
        <span
          className="h-4 w-4 animate-spin rounded-full border-2 border-current border-r-transparent"
          aria-hidden="true"
        />
      ) : null}
      {children}
    </button>
  );
});

export const Input = forwardRef(function Input({ label, error, className, id, ...props }, ref) {
  const inputId = id || props.name;
  return (
    <div className="w-full">
      {label ? (
        <label className="label" htmlFor={inputId}>
          {label}
        </label>
      ) : null}
      <input
        ref={ref}
        id={inputId}
        className={cn('input', error && 'border-danger focus:border-danger focus:ring-danger/15', className)}
        aria-invalid={Boolean(error)}
        {...props}
      />
      {error ? <p className="mt-1.5 text-xs font-medium text-danger">{error}</p> : null}
    </div>
  );
});

export const Textarea = forwardRef(function Textarea({ label, error, className, id, ...props }, ref) {
  const inputId = id || props.name;
  return (
    <div className="w-full">
      {label ? (
        <label className="label" htmlFor={inputId}>
          {label}
        </label>
      ) : null}
      <textarea
        ref={ref}
        id={inputId}
        className={cn('input min-h-28 resize-y', error && 'border-danger', className)}
        aria-invalid={Boolean(error)}
        {...props}
      />
      {error ? <p className="mt-1.5 text-xs font-medium text-danger">{error}</p> : null}
    </div>
  );
});

export const Select = forwardRef(function Select({ label, error, className, id, children, ...props }, ref) {
  const inputId = id || props.name;
  return (
    <div className="w-full">
      {label ? (
        <label className="label" htmlFor={inputId}>
          {label}
        </label>
      ) : null}
      <select
        ref={ref}
        id={inputId}
        className={cn('input appearance-none pr-9', error && 'border-danger', className)}
        {...props}
      >
        {children}
      </select>
      {error ? <p className="mt-1.5 text-xs font-medium text-danger">{error}</p> : null}
    </div>
  );
});

export function Card({ variant = 'default', accent = 'neutral', interactive = false, pattern = false, className, children, ...props }) {
  const variants = {
    default: 'surface-card',
    elevated: 'surface-card shadow-lift',
    tinted: 'surface-card',
    interactive: 'surface-card',
  };
  const accentMap = {
    neutral: { tint: 'rgba(148,163,184,0.08)', border: 'rgba(148,163,184,0.22)' },
    brand: { tint: 'rgba(79,70,229,0.10)', border: 'rgba(79,70,229,0.28)' },
    indigo: { tint: 'rgba(79,70,229,0.10)', border: 'rgba(79,70,229,0.28)' },
    sky: { tint: 'rgba(14,165,233,0.10)', border: 'rgba(14,165,233,0.28)' },
    emerald: { tint: 'rgba(16,185,129,0.10)', border: 'rgba(16,185,129,0.28)' },
    violet: { tint: 'rgba(139,92,246,0.10)', border: 'rgba(139,92,246,0.28)' },
    amber: { tint: 'rgba(245,158,11,0.10)', border: 'rgba(245,158,11,0.28)' },
    rose: { tint: 'rgba(244,63,94,0.10)', border: 'rgba(244,63,94,0.28)' },
  };
  const palette = accentMap[accent] || accentMap.neutral;
  return (
    <div
      className={cn(
        variants[variant] || variants.default,
        'relative overflow-hidden p-5 sm:p-6 transition-all duration-300 ease-smooth',
        interactive && 'hover:-translate-y-1 hover:shadow-lift',
        pattern && 'bg-[radial-gradient(120px_120px_at_100%_0%,var(--card-tint),transparent_70%)]',
        className
      )}
      style={{
        '--card-tint': palette.tint,
        borderColor: palette.border,
      }}
      {...props}
    >
      {children}
    </div>
  );
}

export function IconBadge({ icon: Icon, tone = 'accent', className }) {
  const tones = {
    accent: 'bg-accent-soft text-accent-strong dark:text-accent',
    brand: 'bg-brand/10 text-brand',
    indigo: 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400',
    sky: 'bg-sky-500/10 text-sky-600 dark:text-sky-400',
    emerald: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
    violet: 'bg-violet-500/10 text-violet-600 dark:text-violet-400',
    amber: 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
    rose: 'bg-rose-500/10 text-rose-600 dark:text-rose-400',
    success: 'bg-success/10 text-success',
    warning: 'bg-warning/10 text-warning',
    danger: 'bg-danger/10 text-danger',
    info: 'bg-info/10 text-info',
  };
    return (
      <span
        className={cn(
          'inline-flex h-11 w-11 items-center justify-center rounded-[0.85rem] shadow-soft transition-transform duration-300 ease-smooth group-hover:scale-105 ring-1 ring-inset ring-white/40 dark:ring-white/5',
          tones[tone] || tones.accent,
          className
        )}
      >
        {Icon ? <Icon className="h-5 w-5" /> : null}
      </span>
    );
}

export function Badge({ tone = 'default', className, children }) {
  const tones = {
    default: 'badge',
    accent: 'badge-accent',
    success: 'badge border-success/30 bg-success/10 text-success',
    danger: 'badge border-danger/30 bg-danger/10 text-danger',
    warning: 'badge border-warning/30 bg-warning/10 text-warning',
    info: 'badge border-info/30 bg-info/10 text-info',
  };
  return <span className={cn(tones[tone] || tones.default, className)}>{children}</span>;
}

export function Spinner({ className }) {
  return (
    <span
      className={cn(
        'inline-block h-5 w-5 animate-spin rounded-full border-2 border-accent border-r-transparent',
        className
      )}
      role="status"
      aria-label="Loading"
    />
  );
}

export function Skeleton({ className }) {
  return <div className={cn('skeleton h-4 w-full', className)} />;
}

export function SectionHeader({ eyebrow, title, description, actions, className }) {
  return (
    <div className={cn('mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between', className)}>
      <div>
        {eyebrow ? (
          <p className="mb-2 text-xs font-semibold uppercase tracking-[0.22em] text-accent-strong dark:text-accent">
            {eyebrow}
          </p>
        ) : null}
        <h2 className="text-2xl font-bold tracking-[-0.02em] text-ink sm:text-3xl">{title}</h2>
        {description ? <p className="mt-2 max-w-2xl text-sm leading-7 text-muted">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}
export function PageHeader({ title, description, actions, eyebrow }) {
  return (
    <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        {eyebrow ? (
          <p className="mb-2 text-xs font-semibold uppercase tracking-[0.22em] text-accent-strong dark:text-accent">
            {eyebrow}
          </p>
        ) : null}
        <h1 className="text-2xl font-bold tracking-[-0.02em] text-ink sm:text-3xl">{title}</h1>
        {description ? <p className="mt-2 max-w-2xl text-sm leading-7 text-muted">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function EmptyState({ icon: Icon, title, description, action }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-line bg-surface/60 px-6 py-14 text-center">
      {Icon ? (
        <div className="mb-4 rounded-2xl bg-accent-soft p-3 text-accent-strong dark:text-accent">
          <Icon className="h-6 w-6" />
        </div>
      ) : null}
      <h3 className="text-base font-semibold text-ink">{title}</h3>
      {description ? <p className="mt-1 max-w-md text-sm text-muted">{description}</p> : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

export function StatCard({ label, value, icon: Icon, hint, tone = 'accent', accent }) {
  const resolvedTone = accent || tone;
  return (
    <Card className="transition-all duration-300 ease-smooth hover:-translate-y-0.5 hover:shadow-lift">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted">{label}</p>
          <p className="mt-2 text-3xl font-bold tracking-tight text-ink tabular-nums">{value}</p>
          {hint ? <p className="mt-1 text-xs text-muted">{hint}</p> : null}
        </div>
        {Icon ? <IconBadge icon={Icon} tone={resolvedTone} className="h-11 w-11 shrink-0 rounded-2xl" /> : null}
      </div>
    </Card>
  );
}

export function Pagination({ meta, onPage }) {
  if (!meta || meta.pages <= 1) return null;
  return (
    <div className="mt-4 flex items-center justify-between gap-3 text-sm text-muted">
      <span>
        Page {meta.page} of {meta.pages} · {meta.total} total
      </span>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" disabled={meta.page <= 1} onClick={() => onPage(meta.page - 1)}>
          Previous
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={meta.page >= meta.pages}
          onClick={() => onPage(meta.page + 1)}
        >
          Next
        </Button>
      </div>
    </div>
  );
}
