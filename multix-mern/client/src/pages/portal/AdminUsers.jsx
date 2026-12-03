import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Search, Trash2, UserRound } from 'lucide-react';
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
import { formatDate } from '../../utils/format.js';

function toLocalInput(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

export function AdminUsers() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [plan, setPlan] = useState('');
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({ planSlug: 'basic', subscriptionExpiresAt: '', locked: false, emailVerified: true });
  const [confirm, setConfirm] = useState(null);
  const [error, setError] = useState('');

  const plansQuery = useQuery({
    queryKey: ['admin', 'plans'],
    queryFn: async () => (await adminApi.plans()).data.data,
  });

  const usersQuery = useQuery({
    queryKey: ['admin', 'users', page, search, plan],
    queryFn: async () => (await adminApi.users({ page, limit: 20, search, plan })).data,
  });

  const save = useMutation({
    mutationFn: () =>
      adminApi.updateUser(editing._id, {
        planSlug: form.planSlug,
        subscriptionExpiresAt: form.subscriptionExpiresAt
          ? new Date(form.subscriptionExpiresAt).toISOString()
          : null,
        locked: form.locked,
        emailVerified: form.emailVerified,
      }),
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
    setEditing(user);
    setForm({
      planSlug: user.planSlug || 'basic',
      subscriptionExpiresAt: toLocalInput(user.subscriptionExpiresAt),
      locked: Boolean(user.lockedUntil && new Date(user.lockedUntil) > new Date()),
      emailVerified: Boolean(user.emailVerified),
    });
    setError('');
  };

  const applySearch = (event) => {
    event.preventDefault();
    setPage(1);
    setSearch(searchInput.trim());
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
              placeholder="Username, email or invite code"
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
                  <th>Plan</th>
                  <th>Expires</th>
                  <th>Status</th>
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
                    <td><Badge tone={user.planSlug === 'basic' ? 'default' : 'accent'}>{user.planSlug}</Badge></td>
                    <td className="text-sm text-muted">{user.subscriptionExpiresAt ? formatDate(user.subscriptionExpiresAt) : '—'}</td>
                    <td>
                      {user.lockedUntil && new Date(user.lockedUntil) > new Date() ? (
                        <Badge tone="danger">Locked</Badge>
                      ) : user.emailVerified ? (
                        <Badge tone="success">Verified</Badge>
                      ) : (
                        <Badge tone="warning">Unverified</Badge>
                      )}
                    </td>
                    <td>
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
                    <td colSpan={5} className="py-10 text-center text-sm text-muted">No users match this search.</td>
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
            onChange={(event) => setForm({ ...form, planSlug: event.target.value })}
          >
            {(plansQuery.data || []).map((item) => (
              <option key={item.slug} value={item.slug}>{item.title}</option>
            ))}
          </Select>
          <Input
            label="Subscription expiry"
            type="datetime-local"
            value={form.subscriptionExpiresAt}
            onChange={(event) => setForm({ ...form, subscriptionExpiresAt: event.target.value })}
          />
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
