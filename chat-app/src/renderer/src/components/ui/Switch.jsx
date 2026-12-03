import { cn } from '@renderer/utils/cn';
import Spinner from './Spinner';

export default function Switch({ checked = false, onChange, disabled = false, loading = false, label, className }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={Boolean(checked)}
      aria-label={label}
      disabled={disabled || loading}
      onClick={() => onChange?.(!checked)}
      className={cn(
        'mx-focus-ring relative inline-flex h-6 w-10 flex-shrink-0 items-center rounded-full border transition-colors duration-150 ease-standard disabled:pointer-events-none disabled:opacity-50',
        checked ? 'border-accent bg-accent' : 'border-line-strong bg-subtle',
        className
      )}
    >
      <span
        className={cn(
          'flex h-[18px] w-[18px] items-center justify-center rounded-full bg-elevated shadow-sm transition-transform duration-150 ease-standard',
          checked ? 'translate-x-[19px]' : 'translate-x-[3px]'
        )}
      >
        {loading ? <Spinner size="xs" className="text-accent-strong" /> : null}
      </span>
    </button>
  );
}
