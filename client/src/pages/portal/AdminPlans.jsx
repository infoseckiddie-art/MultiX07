import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Pencil, Plus, Trash2 } from 'lucide-react';
import { adminApi } from '../../api/admin.js';
import { getErrorMessage } from '../../api/client.js';
import { useToast } from '../../context/ToastContext.jsx';
import { Badge, Button, Card, Input, PageHeader, Select, Skeleton, Textarea } from '../../components/ui.jsx';
import { ConfirmDialog, Modal } from '../../components/Modal.jsx';
import { formatCurrency } from '../../utils/format.js';

const emptyPlan = {
  title: '',
  slug: '',
  subtitle: '',
  amount: 0,
  currency: 'MMK',
  period: 'month',
  features: '',
  maxAccounts: 3,
  maxDevices: 1,
  isFeatured: false,
  badgeText: '',
  buttonText: 'Choose plan',
  buttonVariant: 'outline',
  sortOrder: 0,
  active: true,
};

function toForm(plan) {
  return {
    ...plan,
    features: (plan.features || []).join('\n'),
  };
}

export function AdminPlans() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(emptyPlan);
  const [confirm, setConfirm] = useState(null);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});

  const { data: plans, isLoading } = useQuery({
    queryKey: ['admin', 'plans'],
    queryFn: async () => (await adminApi.plans()).data.data,
  });

  const save = useMutation({
    mutationFn: (payload) => (editing ? adminApi.updatePlan(editing._id, payload) : adminApi.createPlan(payload)),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'plans'] });
      queryClient.invalidateQueries({ queryKey: ['public', 'plans'] });
      queryClient.invalidateQueries({ queryKey: ['landing'] });
      queryClient.invalidateQueries({ queryKey: ['subscription'] });
      toast.success(editing ? 'Plan updated' : 'Plan created');
      setOpen(false);
      setEditing(null);
      setForm(emptyPlan);
    },
    onError: (requestError) => {
      const details = requestError?.response?.data?.error?.details;
      const nextFieldErrors = {};
      const unmatched = [];
      if (Array.isArray(details)) {
        details.forEach((d) => {
          const field = d?.field || d?.path;
          if (field && (field in emptyPlan || field === 'features')) {
            nextFieldErrors[field] = d.message;
          } else if (field) {
            unmatched.push(`${field}: ${d.message}`);
          } else {
            unmatched.push(d.message);
          }
        });
      }
      setFieldErrors(nextFieldErrors);
      if (unmatched.length) setError(unmatched.join('; '));
      else if (!Object.keys(nextFieldErrors).length) setError(getErrorMessage(requestError, 'Could not save the plan'));
      else setError('');
    },
  });

  const remove = useMutation({
    mutationFn: (id) => adminApi.deletePlan(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'plans'] });
      queryClient.invalidateQueries({ queryKey: ['public', 'plans'] });
      toast.success('Plan deleted');
      setConfirm(null);
    },
    onError: (requestError) => toast.error(getErrorMessage(requestError, 'Could not delete the plan')),
  });

  const openCreate = () => {
    setEditing(null);
    setForm(emptyPlan);
    setError('');
    setFieldErrors({});
    setOpen(true);
  };

  const openEdit = (plan) => {
    setEditing(plan);
    setForm(toForm(plan));
    setError('');
    setFieldErrors({});
    setOpen(true);
  };

  const submit = (event) => {
    event.preventDefault();
    setError('');
    const payload = {
      title: String(form.title || '').trim(),
      slug: String(form.slug || '').trim(),
      subtitle: String(form.subtitle || '').trim(),
      amount: Number.isFinite(Number(form.amount)) ? Number(form.amount) : 0,
      currency: String(form.currency || 'MMK').trim(),
      period: String(form.period || 'month').trim(),
      features: String(form.features)
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean),
      maxAccounts: Number.isFinite(Number(form.maxAccounts)) ? Number(form.maxAccounts) : 0,
      maxDevices: Number.isFinite(Number(form.maxDevices)) ? Number(form.maxDevices) : 0,
      isFeatured: Boolean(form.isFeatured),
      badgeText: String(form.badgeText || '').trim(),
      buttonText: String(form.buttonText || 'Choose plan').trim(),
      buttonVariant: form.buttonVariant || 'outline',
      sortOrder: Number.isFinite(Number(form.sortOrder)) ? Number(form.sortOrder) : 0,
      active: Boolean(form.active),
    };
    if (!payload.title || !payload.slug) {
      setError('Title and slug are required');
      return;
    }
    save.mutate(payload);
  };

  return (
    <div>
      <PageHeader
        eyebrow="Pricing"
        title="Pricing plans"
        description="These plans power the public pricing section and the subscription page."
        actions={
          <Button onClick={openCreate}>
            <Plus className="h-4 w-4" /> New plan
          </Button>
        }
      />

      {isLoading ? (
        <div className="grid gap-4 md:grid-cols-2">
          <Skeleton className="h-52 rounded-2xl" />
          <Skeleton className="h-52 rounded-2xl" />
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {(plans || []).map((plan) => (
            <Card variant="elevated" key={plan._id} className="flex flex-col">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg font-semibold text-ink">{plan.title}</h2>
                  <p className="text-sm text-muted">{plan.subtitle || 'No subtitle'}</p>
                </div>
                <div className="flex flex-col items-end gap-1">
                  {plan.isFeatured ? <Badge tone="accent">Featured</Badge> : null}
                  <Badge tone={plan.active ? 'success' : 'danger'}>{plan.active ? 'Active' : 'Hidden'}</Badge>
                </div>
              </div>
              <p className="mt-3 text-2xl font-bold text-ink">
                {formatCurrency(plan.amount, plan.currency)}
                <span className="ml-1 text-sm font-medium text-muted">/ {plan.period}</span>
              </p>
              <ul className="mt-3 flex-1 space-y-1.5">
                {(plan.features || []).map((feature) => (
                  <li key={feature} className="flex items-start gap-2 text-sm text-muted">
                    <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" /> {feature}
                  </li>
                ))}
              </ul>
              <div className="mt-4 flex items-center justify-between text-xs text-muted">
                <span>Max accounts: {plan.maxAccounts === 0 ? 'Unlimited' : plan.maxAccounts}</span>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" onClick={() => openEdit(plan)}>
                    <Pencil className="h-3.5 w-3.5" /> Edit
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setConfirm(plan)}>
                    <Trash2 className="h-3.5 w-3.5" /> Delete
                  </Button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={editing ? 'Edit plan' : 'New plan'}
        size="lg"
        footer={
          <>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" form="plan-form" loading={save.isPending}>
              {editing ? 'Save changes' : 'Create plan'}
            </Button>
          </>
        }
      >
        <form id="plan-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
          <Input label="Title" error={fieldErrors.title} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          <Input label="Slug" error={fieldErrors.slug} value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} placeholder="basic" />
          <Input label="Subtitle" className="sm:col-span-2" error={fieldErrors.subtitle} value={form.subtitle} onChange={(e) => setForm({ ...form, subtitle: e.target.value })} />
          <Input label="Amount" type="number" min="0" error={fieldErrors.amount} value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />
          <Input label="Currency" error={fieldErrors.currency} value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })} />
          <Input label="Period" error={fieldErrors.period} value={form.period} onChange={(e) => setForm({ ...form, period: e.target.value })} />
          <Input label="Max accounts (0 = unlimited)" type="number" min="0" error={fieldErrors.maxAccounts} value={form.maxAccounts} onChange={(e) => setForm({ ...form, maxAccounts: e.target.value })} />
          <Input label="Max devices" type="number" min="0" error={fieldErrors.maxDevices} value={form.maxDevices} onChange={(e) => setForm({ ...form, maxDevices: e.target.value })} />
          <Input label="Badge text" error={fieldErrors.badgeText} value={form.badgeText} onChange={(e) => setForm({ ...form, badgeText: e.target.value })} />
          <Input label="Button text" error={fieldErrors.buttonText} value={form.buttonText} onChange={(e) => setForm({ ...form, buttonText: e.target.value })} />
          <Select label="Button variant" error={fieldErrors.buttonVariant} value={form.buttonVariant} onChange={(e) => setForm({ ...form, buttonVariant: e.target.value })}>
            <option value="outline">Outline</option>
            <option value="primary">Primary</option>
            <option value="success">Success</option>
          </Select>
          <Input label="Sort order" type="number" error={fieldErrors.sortOrder} value={form.sortOrder} onChange={(e) => setForm({ ...form, sortOrder: e.target.value })} />
          <Textarea
            label="Features (one per line)"
            className="sm:col-span-2"
            rows={5}
            value={form.features}
            error={fieldErrors.features}
            onChange={(e) => setForm({ ...form, features: e.target.value })}
          />
          <div className="flex flex-wrap gap-4 sm:col-span-2">
            <label className="flex items-center gap-2 text-sm text-ink">
              <input type="checkbox" className="h-4 w-4 rounded border-line text-accent" checked={form.isFeatured} onChange={(e) => setForm({ ...form, isFeatured: e.target.checked })} />
              Featured plan
            </label>
            <label className="flex items-center gap-2 text-sm text-ink">
              <input type="checkbox" className="h-4 w-4 rounded border-line text-accent" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} />
              Visible on site
            </label>
          </div>
          {error ? (
            <p className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger sm:col-span-2">{error}</p>
          ) : null}
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(confirm)}
        onClose={() => setConfirm(null)}
        onConfirm={() => remove.mutate(confirm._id)}
        title="Delete plan?"
        message={`Delete “${confirm?.title || ''}”? Users must be moved off the plan first.`}
        loading={remove.isPending}
      />
    </div>
  );
}
