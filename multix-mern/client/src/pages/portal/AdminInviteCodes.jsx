import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Pencil, Plus, Search, Ticket, Trash2 } from 'lucide-react';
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
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

const durationPresets = [7, 14, 30, 90, 365];

function durationLabel(days) {
  const value = Number(days) || 30;
  return `${value} ${value === 1 ? 'day' : 'days'}`;
}

const emptyForm = { code: '', planSlug: 'pro', maxDevices: 1, durationDays: 30, expiresAt: '', isUsed: false };

export function AdminInviteCodes() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [plan, setPlan] = useState('');
  const [used, setUsed] = useState('');
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [confirm, setConfirm] = useState(null);
  const [error, setError] = useState('');

  const plansQuery = useQuery({
    queryKey: ['admin', 'plans'],
    queryFn: async () => (await adminApi.plans()).data.data,
  });
  const codesQuery = useQuery({
    queryKey: ['admin', 'invite-codes', page, search, plan, used],
    queryFn: async () => (await adminApi.inviteCodes({ page, limit: 20, search, plan, used })).data,
  });

  const save = useMutation({
    mutationFn: (payload) =>
      editing ? adminApi.updateInviteCode(editing._id, payload) : adminApi.createInviteCode(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'invite-codes'] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'stats'] });
      toast.success(editing ? 'Invite code updated' : 'Invite code created');
      setOpen(false);
      setEditing(null);
      setForm(emptyForm);
    },
    onError: (requestError) => setError(getErrorMessage(requestError, 'Could not save the code')),
  });

  const remove = useMutation({
    mutationFn: (id) => adminApi.deleteInviteCode(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'invite-codes'] });
      toast.success('Invite code deleted');
      setConfirm(null);
    },
    onError: (requestError) => toast.error(getErrorMessage(requestError, 'Could not delete the code')),
  });

  const openCreate = () => {
    setEditing(null);
    setForm({ ...emptyForm, planSlug: 'pro' });
    setError('');
    setOpen(true);
  };

  const openEdit = (code) => {
    setEditing(code);
    setForm({
      code: code.code,
      planSlug: code.planSlug,
      maxDevices: code.maxDevices,
      durationDays: code.durationDays,
      expiresAt: toLocalInput(code.expiresAt),
      isUsed: code.isUsed,
    });
    setError('');
    setOpen(true);
  };

  const submit = (event) => {
    event.preventDefault();
    setError('');
    const payload = {
      planSlug: form.planSlug,
      maxDevices: Number(form.maxDevices) || 1,
      durationDays: Number(form.durationDays) || 30,
      expiresAt: form.expiresAt ? new Date(form.expiresAt).toISOString() : null,
    };
    if (editing) {
      payload.isUsed = form.isUsed;
      save.mutate(payload);
      return;
    }
    if (form.code) payload.code = form.code;
    save.mutate(payload);
  };

  const copy = async (code) => {
    try {
      await navigator.clipboard.writeText(code);
      toast.success('Code copied');
    } catch {
      toast.error('Could not copy');
    }
  };

  const codes = codesQuery.data?.data || [];
  const meta = codesQuery.data?.meta;

  return (
    <div>
      <PageHeader
        eyebrow="Subscriptions"
        title="Pro redeem codes"
        description="Create single-use codes that upgrade users to Pro. Set the duration, device limit and optional claim deadline."
        actions={
          <Button onClick={openCreate}>
            <Plus className="h-4 w-4" /> New Pro code
          </Button>
        }
      />

      <Card variant="elevated" className="mb-5">
        <form
          className="flex flex-col gap-3 sm:flex-row sm:items-end"
          onSubmit={(event) => {
            event.preventDefault();
            setPage(1);
            setSearch(searchInput.trim());
          }}
        >
          <div className="flex-1">
            <Input label="Search code" placeholder="ABCD…" value={searchInput} onChange={(e) => setSearchInput(e.target.value)} />
          </div>
          <div className="sm:w-40">
            <Select label="Plan" value={plan} onChange={(e) => { setPlan(e.target.value); setPage(1); }}>
              <option value="">All plans</option>
              {(plansQuery.data || []).map((item) => (
                <option key={item.slug} value={item.slug}>{item.title}</option>
              ))}
            </Select>
          </div>
          <div className="sm:w-40">
            <Select label="State" value={used} onChange={(e) => { setUsed(e.target.value); setPage(1); }}>
              <option value="">All</option>
              <option value="false">Unused</option>
              <option value="true">Used</option>
            </Select>
          </div>
          <Button type="submit">
            <Search className="h-4 w-4" /> Filter
          </Button>
        </form>
      </Card>

      {codesQuery.isLoading ? (
        <Skeleton className="h-64 rounded-2xl" />
      ) : (
        <>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Plan</th>
                  <th>Duration</th>
                  <th>Expires</th>
                  <th>State</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {codes.map((code) => (
                  <tr key={code._id}>
                    <td>
                      <div className="flex items-center gap-2">
                        <Ticket className="h-4 w-4 text-muted" />
                        <span className="font-mono text-sm font-semibold tracking-wider text-ink">{code.code}</span>
                        <button type="button" onClick={() => copy(code.code)} className="text-muted hover:text-ink" aria-label="Copy code">
                          <Copy className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                    <td><Badge tone="accent">{code.planSlug === 'pro' ? 'Pro' : code.planSlug}</Badge></td>
                    <td className="text-sm text-muted">{durationLabel(code.durationDays)} · {code.maxDevices} device(s)</td>
                    <td className="text-sm text-muted">{code.expiresAt ? formatDate(code.expiresAt) : 'Never'}</td>
                    <td>
                      {code.isUsed ? (
                        <div>
                          <Badge tone="danger">Used</Badge>
                          {code.usedBy ? <p className="mt-1 text-xs text-muted">{code.usedBy.username || code.usedBy.email}</p> : null}
                        </div>
                      ) : (
                        <Badge tone="success">Available</Badge>
                      )}
                    </td>
                    <td>
                      <div className="flex justify-end gap-2">
                        <Button variant="outline" size="sm" onClick={() => openEdit(code)}>
                          <Pencil className="h-3.5 w-3.5" /> Edit
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => setConfirm(code)}>
                          <Trash2 className="h-3.5 w-3.5" /> Delete
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
                {codes.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-sm text-muted">No invite codes yet.</td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
          <Pagination meta={meta} onPage={setPage} />
        </>
      )}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={editing ? 'Edit Pro redeem code' : 'New Pro redeem code'}
        footer={
          <>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" form="code-form" loading={save.isPending}>
              {editing ? 'Save changes' : 'Create code'}
            </Button>
          </>
        }
      >
        <form id="code-form" onSubmit={submit} className="space-y-4">
          <Input
            label={editing ? 'Code' : 'Code (leave blank to generate)'}
            value={form.code}
            onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
            disabled={Boolean(editing)}
            placeholder="ABCD1234EFGH"
          />
          <div>
            <span className="label">Plan</span>
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-elevated/60 px-3 py-2.5">
              <Badge tone="accent">{form.planSlug === 'pro' ? 'Pro' : `${form.planSlug} (legacy)`}</Badge>
              <span className="text-xs text-muted">
                {form.planSlug === 'pro'
                  ? 'Redeem codes upgrade users to Pro. Basic stays free by default.'
                  : 'This existing code keeps its original plan.'}
              </span>
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Input
                label="Subscription duration (days)"
                type="number"
                min="1"
                max="3650"
                step="1"
                value={form.durationDays}
                onChange={(e) => setForm({ ...form, durationDays: e.target.value })}
              />
              <div className="mt-2 flex flex-wrap gap-1.5">
                {durationPresets.map((days) => (
                  <Button
                    key={days}
                    type="button"
                    size="sm"
                    variant={Number(form.durationDays) === days ? 'primary' : 'outline'}
                    onClick={() => setForm({ ...form, durationDays: days })}
                  >
                    {days}d
                  </Button>
                ))}
              </div>
            </div>
            <Input label="Max devices" type="number" min="1" value={form.maxDevices} onChange={(e) => setForm({ ...form, maxDevices: e.target.value })} />
          </div>
          <Input label="Expires at (optional)" type="datetime-local" value={form.expiresAt} onChange={(e) => setForm({ ...form, expiresAt: e.target.value })} />
          {editing ? (
            <label className="flex items-center gap-2 text-sm text-ink">
              <input type="checkbox" className="h-4 w-4 rounded border-line text-accent" checked={form.isUsed} onChange={(e) => setForm({ ...form, isUsed: e.target.checked })} />
              Mark as used
            </label>
          ) : null}
          {error ? (
            <p className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>
          ) : null}
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(confirm)}
        onClose={() => setConfirm(null)}
        onConfirm={() => remove.mutate(confirm._id)}
        title="Delete invite code?"
        message={`Delete ${confirm?.code || 'this code'}? This cannot be undone.`}
        loading={remove.isPending}
      />
    </div>
  );
}
