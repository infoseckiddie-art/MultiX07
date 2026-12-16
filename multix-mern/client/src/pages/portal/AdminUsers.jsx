import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, Eye, EyeOff, Pencil, Search, Trash2, UserRound } from 'lucide-react';
import { adminApi } from '../../api/admin.js';
import { getErrorMessage } from '../../api/client.js';
import { useToast } from '../../context/ToastContext.jsx';
import {
  Badge,
  Button,
  Card,
  Input,
  PageHeader,
  Pagination,
  Select,
  Skeleton,
} from '../../components/ui.jsx';
import { ConfirmDialog, Modal } from '../../components/Modal.jsx';
import { formatDate, formatDateTime } from '../../utils/format.js';

function toLocalInput(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

function isFreePlanSlug(slug) {
  return slug === 'basic' || slug === 'free';
}

function expiryLabel(user) {
  if (user.subscriptionExpiresAt) return formatDate(user.subscriptionExpiresAt);
  if (!isFreePlanSlug(user.planSlug)) return 'Lifetime';
  return '—';
}

function inviteCodeLabel(item) {
  const days = Number(item?.durationDays);
  return Number.isFinite(days) && days > 0 ? `${item.code} : ${days}d` : item.code;
}

function maskAccessKey(key) {
  const value = String(key || '');
  if (!value) return '';
  return `${'•'.repeat(8)}${value.slice(-4)}`;
}

function AccessKeyCell({ user, revealed, copied, onToggle, onCopy }) {
  const key = user.accessKey || null;
  const hint = user.accessKeyHint || (key ? key.slice(-4) : '');
  const hashOnly = Boolean(user.accessKeyHashOnly);

  if (!key && !hint) return <span className="text-sm text-muted">—</span>;

  if (hashOnly || !key) {
    return (
      <code className="rounded-md border border-line bg-elevated px-2 py-1 font-mono text-xs tracking-wider text-ink">
        {maskAccessKey(hint)}
      </code>
    );
  }

  return (
    <div className="flex items-center gap-2">
      <code className="rounded-md border border-line bg-elevated px-2 py-1 font-mono text-xs tracking-wider text-ink">
        {revealed ? key : maskAccessKey(key)}
      </code>
      <button
        type="button"
        onClick={onToggle}
        className="text-muted hover:text-ink"
        aria-label={revealed ? 'Hide access key' : 'Reveal access key'}
        title={revealed ? 'Hide' : 'Reveal'}
      >
        {revealed ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
      </button>
      <button
        type="button"
        onClick={onCopy}
        className="text-muted hover:text-ink"
        aria-label="Copy access key"
        title="Copy access key"
      >
        {copied ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}
      </button>
    </div>
  );
}

function ProCodeCell({ user, copied, onCopy, onShowHistory }) {
  const codes = user.inviteCodes || [];
  const latest = user.latestInviteCode || codes[0] || null;
  if (!latest) return <span className="text-sm text-muted">—</span>;

  const previousCount = codes.length > 1 ? codes.length - 1 : 0;

  return (
    <div className="flex items-center gap-2">
      <code className="rounded-md border border-line bg-elevated px-2 py-1 font-mono text-xs text-ink">
        {inviteCodeLabel(latest)}
      </code>
      <button
        type="button"
        onClick={() => onCopy(latest.code)}
        className="text-muted hover:text-ink"
        aria-label={`Copy invite code ${latest.code}`}
        title="Copy code"
      >
        {copied ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}
      </button>
      {previousCount > 0 ? (
        <button
          type="button"
          onClick={() => onShowHistory(user)}
          className="rounded-full border border-line bg-elevated px-2 py-0.5 text-xs text-muted transition hover:border-accent hover:text-ink"
          aria-label={`View ${previousCount} older invite code${previousCount > 1 ? 's' : ''}`}
          title="View redeemed code history"
        >
          +{previousCount}
        </button>
      ) : null}
    </div>
  );
}

const durationOptions = [
  { value: '30', label: '30 days' },
  { value: '90', label: '90 days' },
  { value: '365', label: '365 days' },
  { value: 'lifetime', label: 'Lifetime' },
  { value: 'custom', label: 'Custom expiry date' },
];

export function AdminUsers() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [plan, setPlan] = useState('');
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({
    planSlug: 'basic',
    duration: '30',
    subscriptionExpiresAt: '',
    locked: false,
    emailVerified: true,
  });
  const [confirm, setConfirm] = useState(null);
  const [error, setError] = useState('');
  const [copiedCode, setCopiedCode] = useState('');
  const [copiedKey, setCopiedKey] = useState('');
  const [revealedKeys, setRevealedKeys] = useState({});
  const [historyUser, setHistoryUser] = useState(null);

  const plansQuery = useQuery({
    queryKey: ['admin', 'plans'],
    queryFn: async () => (await adminApi.plans()).data.data,
  });

  const usersQuery = useQuery({
    queryKey: ['admin', 'users', page, search, plan],
    queryFn: async () => (await adminApi.users({ page, limit: 20, search, plan })).data,
  });

  const save = useMutation({
    mutationFn: () => {
      const payload = {
        planSlug: form.planSlug,
        locked: form.locked,
        emailVerified: form.emailVerified,
      };
      if (isFreePlanSlug(form.planSlug)) {
        payload.subscriptionExpiresAt = null;
      } else if (form.duration === 'lifetime') {
        payload.lifetime = true;
      } else if (form.duration === 'custom') {
        payload.subscriptionExpiresAt = form.subscriptionExpiresAt
          ? new Date(form.subscriptionExpiresAt).toISOString()
          : null;
      } else {
        payload.durationDays = Number(form.duration);
      }
      return adminApi.updateUser(editing._id, payload);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'stats'] });
      toast.success('User updated');
      setEditing(null);
    },
    onError: (requestError) => setError(getErrorMessage(requestError, 'Could not update user')),
  });

  const remove = useMutation({
    mutationFn: (id) => adminApi.deleteUser(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'stats'] });
      toast.success('User deleted');
      setConfirm(null);
    },
    onError: (requestError) => toast.error(getErrorMessage(requestError, 'Could not delete user')),
  });

  const openEdit = (user) => {
    const free = isFreePlanSlug(user.planSlug);
    setEditing(user);
    setForm({
      planSlug: user.planSlug || 'basic',
      duration: free ? '30' : user.subscriptionExpiresAt ? 'custom' : 'lifetime',
      subscriptionExpiresAt: toLocalInput(user.subscriptionExpiresAt),
      locked: Boolean(user.lockedUntil && new Date(user.lockedUntil) > new Date()),
      emailVerified: Boolean(user.emailVerified),
    });
    setError('');
  };

  const changePlan = (slug) => {
    setForm((prev) => ({
      ...prev,
      planSlug: slug,
      duration:
        isFreePlanSlug(slug) || prev.planSlug === slug
          ? prev.duration
          : '30',
    }));
  };

  const applySearch = (event) => {
    event.preventDefault();
    setPage(1);
    setSearch(searchInput.trim());
  };

  const copyInviteCode = async (code) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      toast.success('Code copied');
      window.setTimeout(() => {
        setCopiedCode((current) => (current === code ? '' : current));
      }, 1500);
    } catch {
      toast.error('Could not copy');
    }
  };

  const toggleAccessKey = (userId) => {
    setRevealedKeys((current) => ({ ...current, [userId]: !current[userId] }));
  };

  const copyAccessKey = async (key) => {
    try {
      await navigator.clipboard.writeText(key);
      setCopiedKey(key);
      toast.success('Access key copied');
      window.setTimeout(() => {
        setCopiedKey((current) => (current === key ? '' : current));
      }, 1500);
    } catch {
      toast.error('Could not copy');
    }
  };

  const users = usersQuery.data?.data || [];
  const meta = usersQuery.data?.meta;

  return (
    <div>
      <PageHeader
        eyebrow="Users"
        title="User management"
        description="Search users, adjust plans and expiry dates, or remove accounts."
      />

      <Card variant="elevated" className="mb-5">
        <form onSubmit={applySearch} className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1">
            <Input
              label="Search"
              placeholder="Name, email, access key or Pro code"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
            />
          </div>
          <div className="sm:w-44">
            <Select
              label="Plan"
              value={plan}
              onChange={(event) => {
                setPlan(event.target.value);
                setPage(1);
              }}
            >
              <option value="">All plans</option>
              {(plansQuery.data || []).map((item) => (
                <option key={item.slug} value={item.slug}>{item.title}</option>
              ))}
            </Select>
          </div>
          <Button type="submit">
            <Search className="h-4 w-4" /> Search
          </Button>
        </form>
      </Card>

      {usersQuery.isLoading ? (
        <Skeleton className="h-64 rounded-2xl" />
      ) : (
        <>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>User</th>
                  <th>Access key</th>
                  <th>Pro code</th>
                  <th>Plan</th>
                  <th>Expires</th>
                  <th>Status</th>
                  <th>Created</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {users.map((user) => (
                  <tr key={user._id}>
                    <td>
                      <div className="flex items-center gap-3">
                        <div className="flex h-9 w-9 items-center justify-center rounded-full bg-elevated text-muted">
                          <UserRound className="h-4 w-4" />
                        </div>
                        <div>
                          <p className="font-medium text-ink">{user.username}</p>
                          <p className="text-xs text-muted">{user.email}</p>
                        </div>
                      </div>
                    </td>
                    <td className="whitespace-nowrap">
                      <AccessKeyCell
                        user={user}
                        revealed={Boolean(revealedKeys[user._id])}
                        copied={Boolean(user.accessKey) && copiedKey === user.accessKey}
                        onToggle={() => toggleAccessKey(user._id)}
                        onCopy={() => copyAccessKey(user.accessKey)}
                      />
                    </td>
                    <td className="whitespace-nowrap">
                      <ProCodeCell
                        user={user}
                        copied={copiedCode === (user.latestInviteCode?.code || user.inviteCodes?.[0]?.code)}
                        onCopy={copyInviteCode}
                        onShowHistory={setHistoryUser}
                      />
                    </td>
                    <td><Badge tone={isFreePlanSlug(user.planSlug) ? 'default' : 'accent'}>{user.planSlug}</Badge></td>
                    <td className="whitespace-nowrap text-sm text-muted">{expiryLabel(user)}</td>
                    <td>
                      {user.lockedUntil && new Date(user.lockedUntil) > new Date() ? (
                        <Badge tone="danger">Locked</Badge>
                      ) : user.emailVerified ? (
                        <Badge tone="success">Verified</Badge>
                      ) : (
                        <Badge tone="warning">Unverified</Badge>
                      )}
                    </td>
                    <td className="whitespace-nowrap text-sm text-muted">
                      {user.createdAt ? (
                        <span title={new Date(user.createdAt).toLocaleString()}>
                          {formatDate(user.createdAt)}
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="whitespace-nowrap">
                      <div className="flex justify-end gap-2">
                        <Button variant="outline" size="sm" onClick={() => openEdit(user)}>
                          <Pencil className="h-3.5 w-3.5" /> Edit
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => setConfirm(user)}>
                          <Trash2 className="h-3.5 w-3.5" /> Delete
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
                {users.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-sm text-muted">No users match this search.</td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
          <Pagination meta={meta} onPage={setPage} />
        </>
      )}

      <Modal
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title={`Edit ${editing?.username || 'user'}`}
        description="Changes apply immediately and are recorded in the audit log."
        footer={
          <>
            <Button variant="outline" onClick={() => setEditing(null)}>Cancel</Button>
            <Button type="submit" form="user-form" loading={save.isPending}>Save changes</Button>
          </>
        }
      >
        <form
          id="user-form"
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            setError('');
            save.mutate();
          }}
        >
          <Select
            label="Plan"
            value={form.planSlug}
            onChange={(event) => changePlan(event.target.value)}
          >
            {(plansQuery.data || []).map((item) => (
              <option key={item.slug} value={item.slug}>{item.title}</option>
            ))}
          </Select>
          {isFreePlanSlug(form.planSlug) ? (
            <p className="rounded-lg border border-line bg-elevated/60 px-3 py-2 text-xs text-muted">
              Free plans have no subscription expiry.
            </p>
          ) : (
            <>
              <Select
                label="Subscription duration"
                value={form.duration}
                onChange={(event) => setForm({ ...form, duration: event.target.value })}
              >
                {durationOptions.map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </Select>
              {form.duration === 'custom' ? (
                <Input
                  label="Subscription expiry"
                  type="datetime-local"
                  value={form.subscriptionExpiresAt}
                  onChange={(event) =>
                    setForm({ ...form, subscriptionExpiresAt: event.target.value })
                  }
                />
              ) : (
                <p className="text-xs text-muted">
                  {form.duration === 'lifetime'
                    ? 'Lifetime access never expires.'
                    : 'Extends from the current expiry when the Pro subscription is still active.'}
                </p>
              )}
            </>
          )}
          <div className="flex flex-wrap gap-4">
            <label className="flex items-center gap-2 text-sm text-ink">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-line text-accent focus:ring-accent"
                checked={form.emailVerified}
                onChange={(event) => setForm({ ...form, emailVerified: event.target.checked })}
              />
              Email verified
            </label>
            <label className="flex items-center gap-2 text-sm text-ink">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-line text-accent focus:ring-accent"
                checked={form.locked}
                onChange={(event) => setForm({ ...form, locked: event.target.checked })}
              />
              Lock account
            </label>
          </div>
          {error ? (
            <p className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>
          ) : null}
        </form>
      </Modal>

      <Modal
        open={Boolean(historyUser)}
        onClose={() => setHistoryUser(null)}
        title="Redeemed invite codes"
        description={
          historyUser ? `${historyUser.username} · ${historyUser.email}` : ''
        }
        size="md"
      >
        <ul className="space-y-2">
          {(historyUser?.inviteCodes || []).map((entry, index) => (
            <li
              key={`${entry.code}-${index}`}
              className="flex flex-col gap-2 rounded-xl border border-line bg-elevated px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <code className="rounded-md border border-line bg-surface px-2 py-1 font-mono text-xs text-ink">
                    {inviteCodeLabel(entry)}
                  </code>
                  {entry.plan ? <Badge tone="accent">{entry.plan}</Badge> : null}
                </div>
                <p className="mt-1 text-xs text-muted">
                  Redeemed {formatDateTime(entry.redeemedAt)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => copyInviteCode(entry.code)}
                className="inline-flex items-center gap-1 self-start rounded-md border border-line px-2 py-1 text-xs text-muted transition hover:border-accent hover:text-ink sm:self-auto"
                aria-label={`Copy invite code ${entry.code}`}
              >
                {copiedCode === entry.code ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-success" /> Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" /> Copy
                  </>
                )}
              </button>
            </li>
          ))}
        </ul>
      </Modal>

      <ConfirmDialog
        open={Boolean(confirm)}
        onClose={() => setConfirm(null)}
        onConfirm={() => remove.mutate(confirm._id)}
        title="Delete user?"
        message={`Delete ${confirm?.username || 'this user'} and their connected accounts? This cannot be undone.`}
        loading={remove.isPending}
      />
    </div>
  );
}
