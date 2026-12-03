import { cn } from '@renderer/utils/cn';

export default function SectionCard({ title, description, icon: Icon, actions, children, className, bodyClassName }) {
  return (
    <section className={cn('overflow-hidden rounded-card border border-line bg-surface shadow-card', className)}>
      {title || actions ? (
        <header className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div className="flex min-w-0 items-start gap-3">
            {Icon ? (
              <span className="mt-0.5 flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent-strong">
                <Icon className="h-4 w-4" aria-hidden="true" />
              </span>
            ) : null}
            <div className="min-w-0">
              {title ? <h2 className="text-[13px] font-semibold leading-5 text-ink">{title}</h2> : null}
              {description ? <p className="mt-0.5 text-xs leading-5 text-ink-muted">{description}</p> : null}
            </div>
          </div>
          {actions ? <div className="flex flex-shrink-0 items-center gap-1.5">{actions}</div> : null}
        </header>
      ) : null}
      <div className={cn('p-5', bodyClassName)}>{children}</div>
    </section>
  );
}
