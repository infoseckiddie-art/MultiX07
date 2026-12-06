/* =============================================================
   renderer/pages/ActivationView.jsx
   Locked first impression: invitation-code activation.
============================================================= */

import { useState } from 'react';
import { AlertCircle, CheckCircle, KeyRound, ShieldCheck } from 'lucide-react';
import { useAuthStore } from '@renderer/store/useAuthStore';
import { useSystemStore } from '@renderer/store/useSystemStore';
import Logo from '@renderer/components/Logo';
import Button from '@renderer/components/ui/Button';
import StatusDot from '@renderer/components/ui/StatusDot';
import { cn } from '@renderer/utils/cn';

function normalizeCode(value) {
  return value.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 64);
}

export default function ActivationView({ onActivated }) {
  const activate = useAuthStore((state) => state.activate);
  const appInfo = useSystemStore((state) => state.appInfo);
  const tor = useSystemStore((state) => state.tor);
  const [code, setCode] = useState('');
  const [message, setMessage] = useState('');
  const [msgType, setMsgType] = useState('');
  const [loading, setLoading] = useState(false);

  const handleApply = async (event) => {
    event.preventDefault();
    const inviteCode = code.trim();

    if (!inviteCode) {
      setMessage('Please enter the invitation code.');
      setMsgType('error');
      return;
    }

    setLoading(true);
    setMessage('Checking with the MultiX server…');
    setMsgType('info');

    try {
      const result = await activate({ inviteCode });

      if (result.success) {
        setMessage('Success! Your workspace is unlocked.');
        setMsgType('success');
        setTimeout(() => onActivated(), 700);
        return;
      }

      if (result.offline || result.code === 'NETWORK_ERROR' || result.code === 'ECONNREFUSED') {
        setMessage('Cannot reach the MultiX server. Check that the backend is running and try again.');
      } else if (result.code === 'UNAUTHORIZED') {
        setMessage('Invalid invitation code. Copy the code shown on your web dashboard.');
      } else if (result.code === 'FORBIDDEN') {
        setMessage(result.error || 'This invitation code cannot be used on another device right now.');
      } else {
        setMessage(result.error || 'Invalid invitation code.');
      }
      setMsgType('error');
    } catch (err) {
      console.error('[activation] failed:', err);
      setMessage('Connection failed. Please check your server.');
      setMsgType('error');
    } finally {
      setLoading(false);
    }
  };

  const torTone = tor.connected ? 'success' : tor.checking ? 'warning' : tor.available === false ? 'danger' : 'muted';
  const torLabel = tor.connected ? 'Tor ready' : tor.checking ? 'Tor checking' : tor.available === false ? 'Tor unavailable' : 'Tor offline';

  return (
    <div className="relative flex h-screen w-screen items-center justify-center overflow-y-auto bg-app px-4 py-10">
      <div
        className="pointer-events-none absolute inset-0 opacity-90"
        style={{
          background:
            'radial-gradient(680px 360px at 50% -10%, rgb(var(--accent) / 0.12), transparent 65%), radial-gradient(520px 300px at 85% 100%, rgb(var(--accent) / 0.05), transparent 70%)',
        }}
        aria-hidden="true"
      />

      <div className="relative w-full max-w-[420px] animate-slide-up">
        <div className="mb-6 flex flex-col items-center text-center">
          <Logo size="lg" showText={false} className="mb-4" />
          <h1 className="text-[22px] font-bold leading-tight tracking-tight text-ink">
            Multi<span className="text-accent-strong">X</span> Activation
          </h1>
          <p className="mt-1.5 max-w-[320px] text-balance text-[13px] leading-6 text-ink-secondary">
            Browsers are for browsing. <span className="font-medium text-ink">MultiX is for working.</span>
          </p>
        </div>

        <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-elevated">
          <div className="border-b border-line px-5 py-4">
            <p className="text-xs leading-5 text-ink-secondary">
              Enter the invitation code from your MultiX web dashboard to unlock this desktop.
            </p>
          </div>

          <form onSubmit={handleApply} className="space-y-4 p-5">
            <div>
              <label htmlFor="invite-code" className="mb-1.5 flex items-center justify-between text-xs font-medium text-ink-secondary">
                <span>Invitation code</span>
                <span className="text-[10px] font-normal text-ink-muted">Auto-formatted</span>
              </label>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" aria-hidden="true" />
                <input
                  id="invite-code"
                  autoFocus
                  value={code}
                  onChange={(event) => setCode(normalizeCode(event.target.value))}
                  onPaste={(event) => {
                    event.preventDefault();
                    setCode(normalizeCode(event.clipboardData.getData('text')));
                  }}
                  placeholder="XXXX-XXXX-XXXX"
                  autoCapitalize="characters"
                  autoComplete="off"
                  spellCheck={false}
                  className="h-12 w-full rounded-lg border border-line bg-subtle pl-9 pr-3 text-center font-mono text-[14px] font-semibold tracking-[0.18em] text-ink placeholder:font-normal placeholder:tracking-[0.12em] placeholder:text-ink-muted transition-colors duration-150 ease-standard hover:border-line-strong focus:border-accent focus:bg-surface focus:outline-none focus:ring-2 focus:ring-accent/20 disabled:cursor-not-allowed disabled:opacity-60"
                  disabled={loading}
                  aria-describedby="invite-code-hint"
                />
              </div>
              <p id="invite-code-hint" className="mt-1.5 text-[10px] leading-4 text-ink-muted">
                Free/Basic allows up to 3 accounts per platform. Live translation works on every plan; Pro unlocks unlimited accounts.
              </p>
            </div>

            <Button type="submit" variant="primary" size="lg" icon={KeyRound} loading={loading} className="w-full">
              {loading ? 'Activating…' : 'Activate MultiX'}
            </Button>

            {message ? (
              <div
                role={msgType === 'error' ? 'alert' : 'status'}
                className={cn(
                  'flex items-start gap-2 rounded-lg border px-3 py-2.5 text-xs leading-5',
                  msgType === 'success' && 'border-success/25 bg-success/10 text-success-strong',
                  msgType === 'error' && 'border-danger/25 bg-danger/10 text-danger-strong',
                  msgType === 'info' && 'border-line bg-subtle text-ink-secondary'
                )}
              >
                {msgType === 'success' ? <CheckCircle className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" aria-hidden="true" /> : <AlertCircle className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" aria-hidden="true" />}
                <span>{message}</span>
              </div>
            ) : null}
          </form>
        </div>

        <div className="mt-4 flex items-center justify-between px-1 text-[10px] font-medium text-ink-muted">
          <span className="font-mono tabular-nums">MultiX v{appInfo.version || '2.0.0'}</span>
          <span className="inline-flex items-center gap-1.5" aria-label={torLabel}>
            <StatusDot tone={torTone} pulse={tor.checking} />
            {torLabel}
            {tor.connected ? <ShieldCheck className="h-3 w-3 text-success-strong" aria-hidden="true" /> : null}
          </span>
        </div>
      </div>
    </div>
  );
}
