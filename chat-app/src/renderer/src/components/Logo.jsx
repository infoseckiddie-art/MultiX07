import logo from '@renderer/assets/logo-64.png';
import { cn } from '@renderer/utils/cn';

export default function Logo({ size = 'md', showText = true, subtitle, className }) {
  const marks = {
    sm: 'h-7 w-7 rounded-lg',
    md: 'h-9 w-9 rounded-xl',
    lg: 'h-14 w-14 rounded-2xl',
  };
  const text = {
    sm: 'text-sm',
    md: 'text-base',
    lg: 'text-xl',
  };
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <img src={logo} alt="" className={cn('flex-shrink-0 object-cover shadow-card ring-1 ring-line', marks[size])} />
      {showText ? (
        <span className="min-w-0">
          <span className={cn('block font-bold leading-tight tracking-tight text-ink', text[size])}>
            Multi<span className="text-accent-strong">X</span>
          </span>
          {subtitle ? <span className="block text-[10px] font-medium leading-tight text-ink-muted">{subtitle}</span> : null}
        </span>
      ) : null}
    </span>
  );
}
