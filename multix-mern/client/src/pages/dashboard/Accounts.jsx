import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, Layers, Pencil, Plus, Trash2 } from 'lucide-react';
import { userApi } from '../../api/user.js';
import { getErrorMessage } from '../../api/client.js';
import { useToast } from '../../context/ToastContext.jsx';
import { Badge, Button, Card, EmptyState, Input, PageHeader, Skeleton } from '../../components/ui.jsx';
import { formatDate } from '../../utils/format.js';
import {
  TelegramIcon,
  WhatsAppIcon,
  GmailIcon,
  FacebookIcon,
  InstagramIcon,
  TikTokIcon,
  DiscordIcon,
  XIcon,
} from '../../components/BrandIcons.jsx';
import { ConfirmDialog, Modal } from '../../components/Modal.jsx';

function platformIconFor(url = '') {
  const value = url.toLowerCase();
  if (value.includes('telegram')) return TelegramIcon;
  if (value.includes('whatsapp')) return WhatsAppIcon;
  if (value.includes('mail.google') || value.includes('gmail')) return GmailIcon;
  if (value.includes('facebook')) return FacebookIcon;
  if (value.includes('instagram')) return InstagramIcon;
  if (value.includes('tiktok')) return TikTokIcon;
  if (value.includes('discord')) return DiscordIcon;
  if (value.includes('twitter') || value.includes('x.com')) return XIcon;
  return null;
}

const emptyForm = { accountName: '', partitionName: '', platformUrl: '' };

export function Accounts() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [confirm, setConfirm] = useState(null);
  const [formError, setFormError] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['accounts'],
    queryFn: async () => (await userApi.accounts()).data,
  });
  const accounts = data?.data || [];
  const meta = data?.meta;

  const save = useMutation({
    mutationFn: (payload) =>
      editing ? userApi.updateAccount(editing._id, payload) : userApi.createAccount(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['accounts'] });
      toast.success(editing ? 'Account updated' : 'Account added');
      setOpen(false);
      setEditing(null);
      setForm(emptyForm);
    },
    onError: (error) => setFormError(getErrorMessage(error, 'Could not save the account')),
  });

  const remove = useMutation({
    mutationFn: (id) => userApi.deleteAccount(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['accounts'] });
      toast.success('Account removed');
      setConfirm(null);
    },
    onError: (error) => toast.error(getErrorMessage(error, 'Could not remove the account')),
  });

  const openCreate = () => {
    setEditing(null);
    setForm(emptyForm);
    setFormError('');
    setOpen(true);
  };

  const openEdit = (account) => {
    setEditing(account);
    setForm({
      accountName: account.accountName,
      partitionName: account.partitionName,
      platformUrl: account.platformUrl || '',
    });
    setFormError('');
    setOpen(true);
  };

  const submit = (event) => {
    event.preventDefault();
    setFormError('');
    if (!form.accountName.trim() || !form.partitionName.trim()) {
      setFormError('Account name and partition name are required');
      return;
    }
    save.mutate({
      accountName: form.accountName.trim(),
      partitionName: form.partitionName.trim(),
      platformUrl: form.platformUrl.trim(),
    });
  };

  return (
    <div>
      <PageHeader
        eyebrow="Workspaces"
        title="Connected accounts"
        description="Keep a record of the accounts you use in MultiX. No hardware binding or desktop handshake is required."
        actions={
          <Button onClick={openCreate}>
            <Plus className="h-4 w-4" /> Add account
          </Button>
        }
      />

      <Card className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-ink">
            {meta
              ? meta.max === 0
                ? `${meta.used} accounts · unlimited per platform`
                : `${meta.used} accounts · up to ${meta.max} per platform`
              : 'Loading usage…'}
          </p>
          <p className="text-xs text-muted">Plan: {meta?.planSlug || 'basic'}</p>
        </div>
        <Badge tone="accent">
          {meta && meta.max === 0 ? 'Unlimited' : meta ? `${meta.max} per platform` : '—'}
        </Badge>
      </Card>

      {isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2">
          {[0, 1, 2, 3].map((item) => (
            <Skeleton key={item} className="h-36 rounded-2xl" />
          ))}
        </div>
      ) : accounts.length === 0 ? (
        <EmptyState
          icon={Layers}
          title="No connected accounts"
          description="Add account metadata for the profiles you use in MultiX. This is just an organisational record."
          action={
            <Button onClick={openCreate}>
              <Plus className="h-4 w-4" /> Add your first account
            </Button>
          }
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {accounts.map((account) => (
            <Card key={account._id} className="transition-all duration-300 ease-smooth hover:-translate-y-0.5 hover:shadow-lift">
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-start gap-3">
                  {(() => {
                    const Icon = platformIconFor(account.platformUrl);
                    return Icon ? (
                      <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/90 p-1.5 shadow-sm dark:bg-white">
                        <Icon className="h-7 w-7" />
                      </span>
                    ) : (
                      <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent-strong dark:text-accent">
                        <Layers className="h-5 w-5" />
                      </span>
                    );
                  })()}
                  <div className="min-w-0">
                    <h2 className="truncate text-base font-semibold text-ink">{account.accountName}</h2>
                    <p className="mt-0.5 truncate text-sm text-muted">{account.partitionName}</p>
                  </div>
                </div>
                <Badge tone="accent">Active</Badge>
              </div>
              {account.platformUrl ? (
                <a
                  href={account.platformUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-accent-strong hover:underline dark:text-accent"
                >
                  Open platform <ExternalLink className="h-3.5 w-3.5" />
                </a>
              ) : null}
              <p className="mt-3 text-xs text-muted">Added {formatDate(account.createdAt)}</p>
              <div className="mt-4 flex gap-2">
                <Button variant="outline" size="sm" onClick={() => openEdit(account)}>
                  <Pencil className="h-3.5 w-3.5" /> Edit
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setConfirm(account)}>
                  <Trash2 className="h-3.5 w-3.5" /> Remove
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={editing ? 'Edit account' : 'Add account'}
        description="This metadata is stored in your account so your workspaces stay organised."
        footer={
          <>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="account-form" loading={save.isPending}>
              {editing ? 'Save changes' : 'Add account'}
            </Button>
          </>
        }
      >
        <form id="account-form" onSubmit={submit} className="space-y-4">
          <Input
            label="Account name"
            placeholder="e.g. Support team"
            value={form.accountName}
            onChange={(event) => setForm({ ...form, accountName: event.target.value })}
          />
          <Input
            label="Partition name"
            placeholder="e.g. partition-01"
            value={form.partitionName}
            onChange={(event) => setForm({ ...form, partitionName: event.target.value })}
          />
          <Input
            label="Platform URL (optional)"
            type="url"
            placeholder="https://web.telegram.org"
            value={form.platformUrl}
            onChange={(event) => setForm({ ...form, platformUrl: event.target.value })}
          />
          {formError ? (
            <p className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">
              {formError}
            </p>
          ) : null}
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(confirm)}
        onClose={() => setConfirm(null)}
        onConfirm={() => remove.mutate(confirm._id)}
        title="Remove account?"
        message={`Remove “${confirm?.accountName || ''}” from your account list? This does not delete anything in the desktop app.`}
        loading={remove.isPending}
      />
    </div>
  );
}
