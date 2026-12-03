/* =============================================================
   renderer/components/ui/LanguageDropdown.jsx
   Portal-based language selector.
   - Renders popover via ReactDOM.createPortal(..., document.body)
   - position: fixed anchored via getBoundingClientRect()
   - auto-flips upward when there is no room below
   - z-[9999]; max-h-60 overflow-y-auto; checkmark on selected
   - every supported language on its own clickable row
   - compact closed trigger: `EN ▾` / `MY ▾` (no floating tooltip)
   - subtle `Out` / `In` micro-hint only inside the open header
   - closes on selection, outside click, Escape; stops propagation
   - works in Light and Dark themes (semantic tokens only)
============================================================= */

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check } from 'lucide-react';
import { cn } from '@renderer/utils/cn';

const MAX_VISIBLE_ROWS = 15;
const ROW_HEIGHT = 24;
const MENU_HEADER = 30;
const MENU_PADDING = 16;
const EDGE_MARGIN = 8;

export default function LanguageDropdown({ value, onChange, languages = [], label = 'language' }) {
  const [open, setOpen] = useState(false);
  const [menuStyle, setMenuStyle] = useState(null);
  const containerRef = useRef(null);
  const menuRef = useRef(null);
  const triggerRef = useRef(null);

  const list = languages.length ? languages : [];
  const selected = list.find((language) => language.code === value) || list[0] || { code: '', label: '', short: '' };
  const selectedShort = (selected.short || selected.code || '').toUpperCase();
  const isOutgoing = label === 'outgoing';
  const isIncoming = label === 'incoming';
  const labelPrefix = isOutgoing ? 'Outgoing' : isIncoming ? 'Incoming' : 'Language';
  const microHint = isOutgoing ? 'Out' : isIncoming ? 'In' : null;

  const updatePosition = () => {
    const el = triggerRef.current;
    if (!el) {
      setMenuStyle(null);
      return;
    }
    const rect = el.getBoundingClientRect();
    const rowCount = Math.min(list.length || 1, MAX_VISIBLE_ROWS);
    const listHeight = Math.min(rowCount * ROW_HEIGHT, 240 /* max-h-60 */);
    const estimatedHeight = MENU_HEADER + listHeight + MENU_PADDING;
    const width = Math.max(rect.width, 168);
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    const spaceBelow = vh - rect.bottom - EDGE_MARGIN;
    const spaceAbove = rect.top - EDGE_MARGIN;
    const flip = spaceBelow < estimatedHeight && spaceAbove > spaceBelow;

    let top;
    if (flip) {
      top = Math.max(EDGE_MARGIN, rect.top - estimatedHeight - 4);
    } else {
      top = rect.bottom + 4;
      if (top + estimatedHeight > vh - EDGE_MARGIN) {
        top = Math.max(EDGE_MARGIN, vh - EDGE_MARGIN - estimatedHeight);
      }
    }

    let left = rect.left;
    if (left + width > vw - EDGE_MARGIN) left = Math.max(EDGE_MARGIN, vw - EDGE_MARGIN - width);
    if (left < EDGE_MARGIN) left = EDGE_MARGIN;

    setMenuStyle({ top, left, width, maxHeight: Math.max(120, (flip ? spaceAbove : spaceBelow) - 4) });
  };

  useEffect(() => {
    if (!open) return undefined;
    updatePosition();

    const handlePointerDown = (event) => {
      const container = containerRef.current;
      const menu = menuRef.current;
      const target = event.target;
      const insideContainer = Boolean(container && container.contains(target));
      const insideMenu = Boolean(menu && menu.contains(target));
      if (!insideContainer && !insideMenu) setOpen(false);
    };
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
      }
    };
    const handleReposition = () => updatePosition();

    document.addEventListener('mousedown', handlePointerDown, true);
    document.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown, true);
      document.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, list.length, value]);

  const toggleOpen = (event) => {
    event.stopPropagation();
    if (!open) updatePosition();
    setOpen((prev) => !prev);
  };

  const pick = (code) => (event) => {
    event.stopPropagation();
    event.preventDefault();
    onChange?.(code);
    setOpen(false);
  };

  return (
    <div
      ref={containerRef}
      className="relative min-w-0 flex-1"
      onClick={(event) => event.stopPropagation()}
      onMouseDown={(event) => event.stopPropagation()}
    >
      <button
        ref={triggerRef}
        type="button"
        onClick={toggleOpen}
        onMouseDown={(event) => event.stopPropagation()}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${labelPrefix} language`}
        className="mx-focus-ring flex h-5 w-full min-w-0 items-center justify-between gap-1 rounded-md border border-line bg-subtle px-2 text-[10px] font-medium text-ink transition-colors duration-150 ease-standard hover:border-line-strong focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
      >
        <span className="min-w-0 truncate">{selectedShort} ▾</span>
      </button>

      {open && menuStyle ? createPortal(
        <div
          ref={menuRef}
          role="listbox"
          aria-label={`${labelPrefix} language`}
          className="fixed z-[9999] overflow-hidden rounded-md border border-line bg-elevated py-1 shadow-elevated"
          style={{ top: menuStyle.top, left: menuStyle.left, width: menuStyle.width }}
          onClick={(event) => event.stopPropagation()}
          onMouseDown={(event) => event.stopPropagation()}
        >
          <div className="flex items-center justify-between gap-2 px-2.5 pb-1.5 pt-2">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-ink-muted">{labelPrefix} language</span>
            {microHint ? <span className="rounded bg-subtle px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-ink-muted">{microHint}</span> : null}
          </div>
          <div className="max-h-60 overflow-y-auto" style={{ maxHeight: 240 }}>
            {list.map((language) => {
              const isActive = language.code === value;
              const short = (language.short || language.code || '').toUpperCase();
              return (
                <button
                  key={language.code}
                  type="button"
                  role="option"
                  aria-selected={isActive}
                  onClick={pick(language.code)}
                  onMouseDown={(event) => { event.preventDefault(); event.stopPropagation(); }}
                  className={cn(
                    'flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left text-[11px] font-medium transition-colors duration-150 ease-standard',
                    isActive ? 'bg-accent-soft text-accent-strong' : 'text-ink hover:bg-subtle'
                  )}
                >
                  <span className="truncate">{language.label} ({short})</span>
                  {isActive ? <Check className="h-3 w-3 flex-shrink-0 text-accent-strong" aria-hidden="true" /> : null}
                </button>
              );
            })}
          </div>
        </div>,
        document.body
      ) : null}
    </div>
  );
}
