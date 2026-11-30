import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { CalendarClock, Check, CreditCard, ExternalLink, Send, Ticket } from 'lucide-react';
import { userApi } from '../../api/user.js';
import { getErrorMessage } from '../../api/client.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { Badge, Button, Card, Input, PageHeader, Skeleton } from '../../components/ui.jsx';
import { Modal } from '../../components/Modal.jsx';
import { daysLeft, formatCurrency, formatDate } from '../../utils/format.js';
import { cn } from '../../utils/cn.js';

const durations = [
  { months: 1, label: '1 month' },
  { months: 3, label: '3 months' },
  { months: 6, label: '6 months' },
  { months: 12, label: '12 months' },
];

export function Subscription() {
  const toast = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { updateUser } = useAuth();
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState('');
  const [durationMonths, setDurationMonths] = useState(1);
  const [error, setError] = useState('');

  const { data: subscription, isLoading } = useQuery({
    queryKey: ['subscription'],
    queryFn: async () => (await userApi.subscription()).data.data,
  });
  const { data: contact } = useQuery({
    queryKey: ['subscription', 'contact'],
    queryFn: async () => (await userApi.contact()).data.data,
  });

  const plans = contact?.plans || [];
  const current = subscription?.plan;
  const remaining = daysLeft(subscription?.expiresAt);

  const redeem = useMutation({
    mutationFn: () => userApi.redeem({ code, durationMonths }),
    onSuccess: (response) => {
      const result = response.data.data;
      updateUser(result.user);
      queryClient.invalidateQueries({ queryKey: ['subscription'] });
      queryClient.invalidateQueries({ queryKey: ['accounts'] });
      toast.success('Invitation code redeemed successfully');
      setOpen(false);
      setCode('');
      navigate('/app/payment', {
        state: {
          plan: result.plan,
          durationMonths,
          inviteCode: code.toUpperCase(),
          expiresAt: result.expiresAt,
        },
      });
    },
    onError: (requestError) => setError(getErrorMessage(requestError, 'Could not redeem the code')),
  });

  const submit = (event) => {
    event.preventDefault();
    setError('');
    if (!/^[A-Za-z0-9]{8,32}$/.test(code.trim())) {
      setError('Invite codes are 8-32 letters and numbers');
      return;
    }
    redeem.mutate();
  };

  return (
    <div>
      <PageHeader
        eyebrow="Billing"
        title="Subscription"
        description="View your current plan, redeem an invitation code and coordinate payment on Telegram."
        actions={
          <Button onClick={() => setOpen(true)}>
            <Ticket className="h-4 w-4" /> Redeem code
          </Button>
        }
      />

      <div className="grid gap-5 lg:grid-cols-3">
        <Card variant="elevated" className="lg:col-span-2">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-muted">Current plan</p>
              <h2 className="mt-1 text-2xl font-bold text-ink">
                {isLoading ? 'Loading…' : current?.title || 'Basic'}
              </h2>
              <p className="mt-1 text-sm text-muted">
                {subscription?.expiresAt
                  ? `Renews on ${formatDate(subscription.expiresAt)} · ${remaining} days left`
                  : 'Free plan with no expiry'}
              </p>
            </div>
            <Badge tone={current?.isFeatured ? 'accent' : 'default'}>
              {current?.isFeatured ? 'Pro' : 'Free'}
            </Badge>
          </div>

          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-line bg-elevated/60 p-4">
              <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted">
                <CreditCard className="h-3.5 w-3.5" /> Price
              </p>
              <p className="mt-2 text-lg font-bold text-ink">
                {current ? formatCurrency(current.amount, current.currency) : 'Free'}
              </p>
              <p className="text-xs text-muted">{current?.period || 'lifetime'}</p>
            </div>
            <div className="rounded-xl border border-line bg-elevated/60 p-4">
              <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted">
                <CalendarClock className="h-3.5 w-3.5" /> Expiry
              </p>
              <p className="mt-2 text-lg font-bold text-ink">
                {subscription?.expiresAt ? formatDate(subscription.expiresAt) : 'Never'}
              </p>
              <p className="text-xs text-muted">Expired paid plans revert to Basic automatically.</p>
            </div>
          </div>

          <ul className="mt-5 grid gap-2 sm:grid-cols-2">
            {(current?.features || []).map((feature) => (
              <li key={feature} className="flex items-start gap-2 text-sm text-muted">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-success" /> {feature}
              </li>
            ))}
          </ul>
        </Card>

        <Card variant="elevated">
          <h2 className="flex items-center gap-2 text-base font-semibold text-ink">
            <Send className="h-4 w-4 text-accent" /> Need a code?
          </h2>
          <p className="mt-2 text-sm leading-6 text-muted">
            Invitation codes are issued by the team. Message us on Telegram, choose a plan and we
            will send you a single-use code.
          </p>
          {contact?.telegramUrl ? (
            <a href={contact.telegramUrl} target="_blank" rel="noreferrer" className="btn-primary mt-4 w-full">
              Contact on Telegram <ExternalLink className="h-4 w-4" />
            </a>
          ) : (
            <Skeleton className="mt-4 h-10 w-full" />
          )}
          <p className="mt-3 text-center text-xs text-muted">@{contact?.telegramUsername || 'support'}</p>
        </Card>
      </div>

      <div className="mt-8">
        <h2 className="text-lg font-semibold text-ink">Available plans</h2>
        <p className="mt-1 text-sm text-muted">Plan details are managed by the team and update live.</p>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          {plans.map((plan) => {
            const active = plan.slug === current?.slug;
            return (
              <Card
                key={plan.slug}
                className={cn(
                  'relative flex flex-col',
                  plan.isFeatured && 'border-accent/40',
                  active && 'ring-1 ring-accent/30'
                )}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-lg font-semibold text-ink">{plan.title}</h3>
                    <p className="text-sm text-muted">{plan.subtitle}</p>
                  </div>
                  {active ? <Badge tone="accent">Current</Badge> : plan.badgeText ? <Badge>{plan.badgeText}</Badge> : null}
                </div>
                <p className="mt-4 text-3xl font-extrabold text-ink">
                  {formatCurrency(plan.amount, plan.currency)}
                  <span className="ml-1 text-sm font-medium text-muted">/ {plan.period}</span>
                </p>
                <ul className="mt-4 flex-1 space-y-2">
                  {(plan.features || []).map((feature) => (
                    <li key={feature} className="flex items-start gap-2 text-sm text-muted">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-success" /> {feature}
                    </li>
                  ))}
                </ul>
                <Button
                  className="mt-5 w-full"
                  variant={active ? 'outline' : plan.isFeatured ? 'primary' : 'outline'}
                  onClick={() => setOpen(true)}
                  disabled={active}
                >
                  {active ? 'Current plan' : plan.buttonText || 'Choose plan'}
                </Button>
              </Card>
            );
          })}
        </div>
      </div>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Redeem invitation code"
        description="Codes are single-use and must match the plan they were issued for."
        footer={
          <>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="redeem-form" loading={redeem.isPending}>
              Redeem code
            </Button>
          </>
        }
      >
        <form id="redeem-form" onSubmit={submit} className="space-y-4">
          <Input
            label="Invitation code"
            placeholder="ABCD1234EFGH"
            value={code}
            onChange={(event) => setCode(event.target.value.toUpperCase())}
            autoComplete="off"
          />
          <div>
            <span className="label">Duration</span>
            <div className="flex flex-wrap gap-2">
              {durations.map((duration) => {
                const active = durationMonths === duration.months;
                return (
                  <button
                    key={duration.months}
                    type="button"
                    onClick={() => setDurationMonths(duration.months)}
                    className={cn(
                      'rounded-full border px-4 py-1.5 text-xs font-semibold transition-all duration-300 ease-smooth',
                      active
                        ? 'border-accent/40 bg-accent-soft text-accent-strong dark:text-accent'
                        : 'border-line bg-surface text-muted hover:bg-surface-hover hover:text-ink'
                    )}
                    aria-pressed={active}
                  >
                    {duration.label}
                  </button>
                );
              })}
            </div>
          </div>
          {error ? (
            <p className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">
              {error}
            </p>
          ) : null}
          <p className="rounded-lg border border-line bg-elevated/60 px-3 py-2 text-xs text-muted">
            After redeeming, you will see a payment summary with the Telegram handoff.
          </p>
        </form>
      </Modal>
    </div>
  );
}
