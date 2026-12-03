/* =============================================================
   renderer/components/ui/Tooltip.jsx
   Minimal single-element-state tooltip.

   - 350ms hover/focus delay
   - pointer-events-none (never blocks clicks)
   - NOT tied to any parent `group-hover`; triggers only on its
     own child
   - renders nothing when `label` is falsy
============================================================= */

import { useEffect, useRef, useState } from 'react';
import { cn } from '@renderer/utils/cn';

const OPEN_DELAY_MS = 350;

const sides = {
  top: 'bottom-full left-1/2 mb-2 -translate-x-1/2',
  bottom: 'top-full left-1/2 mt-2 -translate-x-1/2',
  left: 'right-full top-1/2 mr-2 -translate-y-1/2',
  right: 'left-full top-1/2 ml-2 -translate-x-1/2',
};

export default function Tooltip({ label, side = 'top', children, className }) {
  const [open, setOpen] = useState(false);
  const timerRef = useRef(null);

  const clearTimer = () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const scheduleOpen = () => {
    clearTimer();
    timerRef.current = setTimeout(() => setOpen(true), OPEN_DELAY_MS);
  };

  const close = () => {
    clearTimer();
    setOpen(false);
  };

  useEffect(() => clearTimer, []);

  if (!label) return children;

  return (
    <span
      className={cn('relative inline-flex', className)}
      onMouseEnter={scheduleOpen}
      onMouseLeave={close}
      onFocus={scheduleOpen}
      onBlur={close}
    >
      {children}
      {open ? (
        <span
          role="tooltip"
          className={cn(
            'pointer-events-none absolute z-[9999] whitespace-nowrap rounded-md border border-line bg-elevated px-2 py-1 text-[11px] font-medium leading-none text-ink shadow-elevated',
            sides[side] || sides.top
          )}
        >
          {label}
        </span>
      ) : null}
    </span>
  );
}
