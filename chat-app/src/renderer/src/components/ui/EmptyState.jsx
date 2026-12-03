import { cn } from '@renderer/utils/cn';

export default function EmptyState({ icon: Icon, title, description, action, className }) {
  return (
    <div className={cn('flex flex-col items-center justify-center px-4 py-8 text-center', className)}>
      {Icon ? (
        <span className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl border border-line bg-subtle text-ink-muted">
          <Icon className="h-5 w-5" aria-hidden="true" />
        </span>
      ) : null}
      {title ? <p className="text-[13px] font-semibold text-ink">{title}</p> : null}
      {description ? <p className="mt-1 max-w-[220px] text-xs leading-5 text-ink-muted">{description}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}
