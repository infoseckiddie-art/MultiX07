/* =============================================================
   renderer/components/ToolDrawer.jsx
   Right-side AI utilities. Webviews are created once, lazy-loaded
   on first open, then kept mounted and hidden via CSS.
============================================================= */

import { useEffect, useRef, useState, useCallback } from 'react';
import { Bot, Globe, Sparkles, X } from 'lucide-react';
import IconButton from '@renderer/components/ui/IconButton';
import SegmentedControl from '@renderer/components/ui/SegmentedControl';
import Spinner from '@renderer/components/ui/Spinner';
import Badge from '@renderer/components/ui/Badge';
import { webviewUserAgent } from '@renderer/config/platforms';
import { cn } from '@renderer/utils/cn';

const TOOLS = [
  { id: 'google', label: 'Google Translate', shortLabel: 'Translate', src: 'https://translate.google.com', partition: 'persist:google_translate', icon: Globe },
  { id: 'copilot', label: 'Microsoft Copilot', shortLabel: 'Copilot', src: 'https://copilot.microsoft.com/', partition: 'persist:copilot_translate', icon: Bot },
  { id: 'deepseek', label: 'DeepSeek', shortLabel: 'DeepSeek', src: 'https://chat.deepseek.com', partition: 'persist:deepseek_translate', icon: Sparkles },
];

const ZOOM = 0.75;

export default function ToolDrawer({ isOpen, onClose }) {
  const [activeService, setActiveService] = useState('google');
  const [loaded, setLoaded] = useState(() => new Set());
  const [ready, setReady] = useState(() => new Set());
  const webviewRefs = useRef({});
  const asideRef = useRef(null);

  const applyZoom = useCallback((element) => {
    try { element.setZoomFactor(ZOOM); } catch {
      // Zoom is best-effort; the tool still works without it.
    }
  }, []);

  useEffect(() => {
    if (asideRef.current) asideRef.current.inert = !isOpen;
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    setLoaded((current) => {
      if (current.has(activeService)) return current;
      const next = new Set(current);
      next.add(activeService);
      return next;
    });
  }, [isOpen, activeService]);

  useEffect(() => {
    const cleanups = [];
    TOOLS.forEach((tool) => {
      const element = webviewRefs.current[tool.id];
      if (!element) return;
      const onReady = () => {
        applyZoom(element);
        setReady((current) => {
          if (current.has(tool.id)) return current;
          const next = new Set(current);
          next.add(tool.id);
          return next;
        });
      };
      element.addEventListener('dom-ready', onReady);
      cleanups.push(() => element.removeEventListener('dom-ready', onReady));
    });
    return () => cleanups.forEach((cleanup) => cleanup());
  }, [applyZoom]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') onClose?.();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const activeTool = TOOLS.find((tool) => tool.id === activeService) || TOOLS[0];
  const showLoading = isOpen && loaded.has(activeService) && !ready.has(activeService);

  return (
    <aside
      ref={asideRef}
      className={cn(
        'absolute bottom-0 right-0 top-0 z-30 flex w-[360px] max-w-[85%] flex-col border-l border-line bg-panel shadow-modal transition-transform duration-150 ease-standard',
        isOpen ? 'translate-x-0' : 'pointer-events-none translate-x-full'
      )}
      aria-hidden={!isOpen}
      aria-label="AI tools"
    >
      <div className="flex h-[52px] flex-shrink-0 items-center justify-between gap-2 border-b border-line px-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-md bg-accent-soft text-accent-strong">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-[12px] font-semibold leading-4 text-ink">AI tools</p>
            <p className="truncate text-[10px] leading-4 text-ink-muted">Persistent utility sessions</p>
          </div>
          <Badge variant="neutral" size="xs" className="hidden sm:inline-flex">3 tools</Badge>
        </div>
        <IconButton icon={X} label="Close AI tools" size="sm" onClick={onClose} tooltip={false} />
      </div>

      <div className="flex-shrink-0 border-b border-line px-2.5 py-2">
        <SegmentedControl
          options={TOOLS.map((tool) => ({ value: tool.id, label: tool.shortLabel, icon: tool.icon }))}
          value={activeService}
          onChange={setActiveService}
          label="Choose an AI tool"
          className="w-full justify-between [&>button]:flex-1"
        />
      </div>

      <div className="relative flex-1 overflow-hidden bg-app">
        {showLoading ? (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-panel/90 animate-fade-in">
            <Spinner size="lg" className="text-accent-strong" />
            <span className="text-xs font-medium text-ink-muted">Loading {activeTool.label}…</span>
          </div>
        ) : null}
        {TOOLS.map((tool) => (
          <webview
            key={tool.id}
            ref={(element) => { webviewRefs.current[tool.id] = element; }}
            id={`${tool.id}-webview`}
            partition={tool.partition}
            allowpopups="true"
            useragent={webviewUserAgent()}
            src={loaded.has(tool.id) ? tool.src : 'about:blank'}
            style={{ width: '100%', height: '100%', display: activeService === tool.id ? 'flex' : 'none', border: 'none' }}
          />
        ))}
        {!loaded.has(activeService) ? (
          <div className="absolute inset-0 flex items-center justify-center text-xs text-ink-muted">
            Preparing {activeTool.label}…
          </div>
        ) : null}
      </div>
    </aside>
  );
}
