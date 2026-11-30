import { Link } from 'react-router-dom';
import { cn } from '../utils/cn.js';

export function Logo({ className, showText = true, compact = false }) {
  return (
    <Link to="/" className={cn('inline-flex items-center gap-2.5', className)} aria-label="MultiX 07 home">
      <img
        src="/logo-64.png"
        alt=""
        width={compact ? 28 : 36}
        height={compact ? 28 : 36}
        className="rounded-xl shadow-soft ring-1 ring-line/60"
      />
      {showText ? (
        <span className="text-lg font-bold tracking-tight text-ink">
          MultiX <span className="text-accent-strong dark:text-accent">07</span>
        </span>
      ) : null}
    </Link>
  );
}
