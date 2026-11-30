import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ArrowLeft, Check, Copy, ExternalLink, Send } from 'lucide-react';
import { userApi } from '../../api/user.js';
import { useToast } from '../../context/ToastContext.jsx';
import { Badge, Card, PageHeader, Skeleton } from '../../components/ui.jsx';
import { formatCurrency, formatDate } from '../../utils/format.js';

export function Payment() {
  const location = useLocation();
  const [params] = useSearchParams();
  const toast = useToast();
  const state = location.state || {};

  const plan = state.plan || {
    title: params.get('plan') || 'Selected plan',
    amount: Number(params.get('amount')) || 0,
    currency: params.get('currency') || 'MMK',
  };
  const durationMonths = Number(state.durationMonths || params.get('months')) || 1;
  const inviteCode = state.inviteCode || params.get('code') || '';
  const expiresAt = state.expiresAt;

  const { data: contact, isLoading } = useQuery({
    queryKey: ['subscription', 'contact'],
    queryFn: async () => (await userApi.contact()).data.data,
  });

  const total = (Number(plan.amount) || 0) * durationMonths;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(inviteCode);
      toast.success('Invitation code copied');
    } catch {
      toast.error('Could not copy');
    }
  };

  return (
    <div>
      <PageHeader
        eyebrow="Payment"
        title="Complete your upgrade"
        description="Your code has been applied to the account. Confirm the payment on Telegram to finish."
        actions={
          <Link to="/app/subscription" className="btn-outline">
            <ArrowLeft className="h-4 w-4" /> Back to plans
          </Link>
        }
      />

      <div className="grid gap-5 lg:grid-cols-3">
        <Card variant="elevated" className="lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-muted">Summary</p>
              <h2 className="mt-1 text-2xl font-bold text-ink">{plan.title}</h2>
            </div>
            <Badge tone="success">
              <Check className="h-3.5 w-3.5" /> Code applied
            </Badge>
          </div>

          <dl className="mt-6 divide-y divide-line text-sm">
            <div className="flex items-center justify-between py-3">
              <dt className="text-muted">Plan</dt>
              <dd className="font-medium text-ink">{plan.title}</dd>
            </div>
            <div className="flex items-center justify-between py-3">
              <dt className="text-muted">Duration</dt>
              <dd className="font-medium text-ink">
                {durationMonths} month{durationMonths === 1 ? '' : 's'}
              </dd>
            </div>
            <div className="flex items-center justify-between py-3">
              <dt className="text-muted">Invitation code</dt>
              <dd className="flex items-center gap-2 font-mono font-semibold tracking-wider text-ink">
                {inviteCode || '—'}
                {inviteCode ? (
                  <button type="button" onClick={copy} className="text-muted hover:text-ink" aria-label="Copy code">
                    <Copy className="h-3.5 w-3.5" />
                  </button>
                ) : null}
              </dd>
            </div>
            {expiresAt ? (
              <div className="flex items-center justify-between py-3">
                <dt className="text-muted">New expiry</dt>
                <dd className="font-medium text-ink">{formatDate(expiresAt)}</dd>
              </div>
            ) : null}
            <div className="flex items-center justify-between py-3">
              <dt className="text-muted">Total</dt>
              <dd className="text-lg font-bold text-ink">
                {formatCurrency(total, plan.currency || 'MMK')}
              </dd>
            </div>
          </dl>

          <div className="mt-5 flex flex-wrap gap-2">
            {isLoading ? (
              <Skeleton className="h-10 w-48" />
            ) : (
              <a href={contact.telegramUrl} target="_blank" rel="noreferrer" className="btn-primary">
                <Send className="h-4 w-4" /> Confirm on Telegram
              </a>
            )}
            <Link to="/app/subscription" className="btn-outline">
              View subscription
            </Link>
          </div>
        </Card>

        <div className="space-y-5">
          <Card variant="elevated" className="border-warning/30 bg-warning/5">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-ink">
              <AlertTriangle className="h-4 w-4 text-warning" /> Before you pay
            </h3>
            <p className="mt-2 text-sm leading-6 text-muted">
              Only send payment to the official Telegram account shown here. Never share your
              password or email code. Keep your invitation code private.
            </p>
          </Card>
          <Card variant="elevated">
            <h3 className="text-sm font-semibold text-ink">Need help?</h3>
            <p className="mt-1 text-sm text-muted">
              Send the plan name, duration and invitation code to support so we can match your
              payment quickly.
            </p>
            {!isLoading && contact ? (
              <a
                href={contact.telegramUrl}
                target="_blank"
                rel="noreferrer"
                className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-accent-strong hover:underline dark:text-accent"
              >
                @{contact.telegramUsername} <ExternalLink className="h-3.5 w-3.5" />
              </a>
            ) : null}
          </Card>
        </div>
      </div>
    </div>
  );
}
