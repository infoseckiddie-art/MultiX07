import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  CalendarClock,
  Check,
  Copy,
  CreditCard,
  KeyRound,
  Layers,
  Megaphone,
  ShieldCheck,
  UsersRound,
} from 'lucide-react';
import { userApi } from '../../api/user.js';
import { publicApi } from '../../api/public.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { Badge, Card, EmptyState, PageHeader, Skeleton, StatCard } from '../../components/ui.jsx';
import { daysLeft, formatDate } from '../../utils/format.js';

export function Overview() {
  const { user } = useAuth();
  const toast = useToast();

  const subscriptionQuery = useQuery({
    queryKey: ['subscription'],
    queryFn: async () => (await userApi.subscription()).data.data,
  });
  const accountsQuery = useQuery({
    queryKey: ['accounts'],
    queryFn: async () => (await userApi.accounts()).data,
  });
  const sessionsQuery = useQuery({
    queryKey: ['sessions'],
    queryFn: async () => (await userApi.sessions()).data.data,
  });
  const adsQuery = useQuery({
    queryKey: ['public', 'ads'],
    queryFn: async () => (await publicApi.activeAds()).data.data,
  });

  const plan = subscriptionQuery.data?.plan;
  const meta = accountsQuery.data?.meta;
  const accounts = accountsQuery.data?.data || [];
  const sessions = sessionsQuery.data || [];
  const promo = adsQuery.data?.[0];
  const remaining = daysLeft(subscriptionQuery.data?.expiresAt);

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(user?.inviteCode || '');
      toast.success('Access key copied');
    } catch {
      toast.error('Could not copy. Select the code manually.');
    }
  };

  return (
    <div>
      <PageHeader
        eyebrow="Dashboard"
        title={`Hello, ${user?.username || 'there'}`}
        description="Your plan, chat access key and workspace usage at a glance."
        actions={
          <Link to="/app/accounts" className="btn-primary">
            <UsersRound className="h-4 w-4" /> Manage accounts
          </Link>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Current plan"
          value={plan?.title || (subscriptionQuery.isLoading ? '…' : 'Basic')}
          hint={
            subscriptionQuery.data?.expiresAt
              ? `${remaining} day${remaining === 1 ? '' : 's'} left`
              : 'No expiry'
          }
          icon={CreditCard}
        />
        <StatCard
          label="Connected accounts"
          value={meta ? meta.used : '—'}
          hint={meta?.max === 0 ? 'Unlimited per platform' : `${meta?.max ?? 3} per platform`}
          icon={Layers}
          tone="success"
        />
        <StatCard
          label="Active sessions"
          value={sessions.length}
          hint="Signed-in web sessions"
          icon={ShieldCheck}
          tone="warning"
        />
        <StatCard
          label="Chat access key"
          value={<span className="text-lg tracking-wider">{user?.inviteCode || '—'}</span>}
          hint="Use this to sign in to the desktop app"
          icon={KeyRound}
        />
      </div>

      <div className="mt-6 grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-ink">Plan & subscription</h2>
              <p className="mt-1 text-sm text-muted">
                {plan?.subtitle || 'Your current access level and renewal status.'}
              </p>
            </div>
            <Badge tone={plan?.isFeatured ? 'accent' : 'default'}>{plan?.title || 'Basic'}</Badge>
          </div>

          {subscriptionQuery.isLoading ? (
            <div className="mt-5 space-y-3">
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-4 w-1/2" />
            </div>
          ) : (
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <div className="rounded-xl border border-line bg-elevated/60 p-4">
                <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted">
                  <CalendarClock className="h-3.5 w-3.5" /> Renewal
                </p>
                <p className="mt-2 text-sm font-medium text-ink">
                  {subscriptionQuery.data?.expiresAt
                    ? formatDate(subscriptionQuery.data.expiresAt)
                    : 'Does not expire'}
                </p>
                <p className="mt-1 text-xs text-muted">
                  {remaining === null ? 'Lifetime access' : remaining > 0 ? `${remaining} days remaining` : 'Expired'}
                </p>
              </div>
              <div className="rounded-xl border border-line bg-elevated/60 p-4">
                <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted">
                  <Layers className="h-3.5 w-3.5" /> Account limit
                </p>
                <p className="mt-2 text-sm font-medium text-ink">
                  {meta?.max === 0 ? 'Unlimited accounts' : `${meta?.max ?? 3} accounts per platform`}
                </p>
                <p className="mt-1 text-xs text-muted">Upgrade any time with a Pro redeem code.</p>
              </div>
            </div>
          )}

          <div className="mt-5 flex flex-wrap gap-2">
            <Link to="/app/subscription" className="btn-primary">
              Manage subscription <ArrowRight className="h-4 w-4" />
            </Link>
            <Link to="/app/payment" className="btn-outline">
              Payment details
            </Link>
          </div>
        </Card>

        <Card>
          <h2 className="text-base font-semibold text-ink">Your chat access key</h2>
          <p className="mt-1 text-sm text-muted">
            Keep it private. Use it to sign in to the desktop app. It is separate from Pro redeem
            codes.
          </p>
          <div className="mt-4 flex items-center justify-between gap-2 rounded-xl border border-line bg-elevated/70 px-3 py-3">
            <code className="text-sm font-semibold tracking-[0.18em] text-ink">
              {user?.inviteCode || '—'}
            </code>
            <button type="button" onClick={copyCode} className="btn-ghost p-2" aria-label="Copy access key">
              <Copy className="h-4 w-4" />
            </button>
          </div>
          <ul className="mt-4 space-y-2 text-xs text-muted">
            <li className="flex items-center gap-2"><Check className="h-3.5 w-3.5 text-success" /> One access key per account</li>
            <li className="flex items-center gap-2"><Check className="h-3.5 w-3.5 text-success" /> Never share it publicly</li>
            <li className="flex items-center gap-2"><Check className="h-3.5 w-3.5 text-success" /> Plan changes sync automatically</li>
          </ul>
        </Card>
      </div>

      <div className="mt-6 grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-ink">Connected accounts</h2>
            <Link to="/app/accounts" className="text-xs font-semibold text-accent-strong hover:underline dark:text-accent">
              View all
            </Link>
          </div>
          {accountsQuery.isLoading ? (
            <div className="mt-4 space-y-3">
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          ) : accounts.length === 0 ? (
            <div className="mt-4">
              <EmptyState
                icon={Layers}
                title="No accounts yet"
                description="Add your first account metadata to keep your workspaces organised."
                action={
                  <Link to="/app/accounts" className="btn-primary">
                    Add account
                  </Link>
                }
              />
            </div>
          ) : (
            <ul className="mt-4 divide-y divide-line">
              {accounts.slice(0, 4).map((account) => (
                <li key={account._id} className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-ink">{account.accountName}</p>
                    <p className="truncate text-xs text-muted">Session Partition: ••••••••••••••••</p>
                  </div>
                  <Badge>{account.platformUrl ? 'Linked' : 'Local'}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <h2 className="flex items-center gap-2 text-base font-semibold text-ink">
            <Megaphone className="h-4 w-4 text-accent" /> Promotion
          </h2>
          {adsQuery.isLoading ? (
            <Skeleton className="mt-4 h-20" />
          ) : promo ? (
            <div className="mt-3">
              <p className="text-sm font-semibold text-ink">{promo.title}</p>
              <p className="mt-1 text-sm leading-6 text-muted">{promo.description}</p>
              {promo.contactLink ? (
                <a href={promo.contactLink} target="_blank" rel="noreferrer" className="btn-outline mt-4 w-full">
                  Learn more <ArrowRight className="h-4 w-4" />
                </a>
              ) : null}
            </div>
          ) : (
            <p className="mt-3 text-sm text-muted">No active promotions right now.</p>
          )}
        </Card>
      </div>
    </div>
  );
}
