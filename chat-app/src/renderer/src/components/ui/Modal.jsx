import { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { cn } from '@renderer/utils/cn';
import IconButton from './IconButton';

const widths = {
  sm: 'max-w-sm',
  md: 'max-w-md',
  lg: 'max-w-lg',
  xl: 'max-w-xl',
};

const focusableSelector = [
  'a[href]',
  'button:not([disabled])',
  'textarea:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

export default function Modal({
  open,
  onClose,
  title,
  description,
  icon: Icon,
  iconTone = 'accent',
  children,
  footer,
  size = 'md',
  dismissible = true,
}) {
  const dialogRef = useRef(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    if (!open) return undefined;
    const previousFocus = document.activeElement;
    const node = dialogRef.current;
    const timer = window.setTimeout(() => {
      const focusable = node ? node.querySelectorAll(focusableSelector) : [];
      const target = focusable.length > 0 ? focusable[0] : node;
      if (target && target.focus) target.focus();
    }, 0);

    const onKeyDown = (event) => {
      if (event.key === 'Escape' && dismissible) {
        event.preventDefault();
        closeRef.current?.();
        return;
      }
      if (event.key !== 'Tab' || !node) return;
      const focusable = Array.from(node.querySelectorAll(focusableSelector)).filter((el) => el.offsetParent !== null);
      if (focusable.length === 0) {
        event.preventDefault();
        node.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('keydown', onKeyDown);
      if (previousFocus && previousFocus.focus) previousFocus.focus();
    };
  }, [open, dismissible]);

  if (!open) return null;

  const tones = {
    accent: 'bg-accent-soft text-accent-strong',
    warning: 'bg-warning/10 text-warning-strong',
    danger: 'bg-danger/10 text-danger-strong',
    success: 'bg-success/10 text-success-strong',
    pro: 'bg-pro/10 text-pro-strong',
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-overlay/50 p-4 animate-fade-in"
      onMouseDown={(event) => {
        if (dismissible && event.target === event.currentTarget) onClose?.();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
        className={cn('w-full overflow-hidden rounded-2xl border border-line bg-elevated shadow-modal animate-scale-in', widths[size])}
      >
        <div className="flex items-start gap-3 px-5 pb-4 pt-5">
          {Icon ? (
            <span className={cn('mt-0.5 flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg', tones[iconTone])}>
              <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
            </span>
          ) : null}
          <div className="min-w-0 flex-1">
            {title ? <h2 id={titleId} className="text-[15px] font-semibold leading-6 text-ink">{title}</h2> : null}
            {description ? <p id={descriptionId} className="mt-1 text-[13px] leading-6 text-ink-secondary">{description}</p> : null}
          </div>
          {dismissible ? <IconButton icon={X} label="Close dialog" size="sm" onClick={onClose} /> : null}
        </div>
        {children ? <div className="px-5 pb-5 text-[13px] leading-6 text-ink-secondary">{children}</div> : null}
        {footer ? <div className="flex flex-col-reverse gap-2 border-t border-line bg-panel/60 px-5 py-3.5 sm:flex-row sm:justify-end">{footer}</div> : null}
      </div>
    </div>,
    document.body
  );
}
