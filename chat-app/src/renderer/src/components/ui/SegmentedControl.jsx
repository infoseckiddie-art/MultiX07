import { cn } from '@renderer/utils/cn';

export default function SegmentedControl({ options = [], value, onChange, size = 'sm', className, label }) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cn('inline-flex items-center gap-0.5 rounded-lg border border-line bg-subtle p-0.5', className)}
    >
      {options.map((option) => {
        const Icon = option.icon;
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange?.(option.value)}
            className={cn(
              'mx-focus-ring inline-flex items-center justify-center gap-1.5 rounded-[6px] font-medium transition-all duration-150 ease-standard',
              size === 'xs' ? 'h-6 px-2 text-[11px]' : 'h-7 px-2.5 text-xs',
              active ? 'bg-surface text-ink shadow-card' : 'text-ink-muted hover:text-ink'
            )}
          >
            {Icon ? <Icon className="h-3.5 w-3.5" aria-hidden="true" /> : null}
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
