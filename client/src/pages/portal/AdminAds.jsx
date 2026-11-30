import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, Megaphone, Pencil, Plus, Trash2 } from 'lucide-react';
import { adminApi } from '../../api/admin.js';
import { getErrorMessage } from '../../api/client.js';
import { useToast } from '../../context/ToastContext.jsx';
import { Badge, Button, Card, Input, PageHeader, Skeleton, Textarea } from '../../components/ui.jsx';
import { ConfirmDialog, Modal } from '../../components/Modal.jsx';

const empty = { title: '', description: '', contactLink: '', active: true };

export function AdminAds() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(empty);
  const [confirm, setConfirm] = useState(null);
  const [error, setError] = useState('');

  const { data: ads, isLoading } = useQuery({
    queryKey: ['admin', 'ads'],
    queryFn: async () => (await adminApi.ads()).data.data,
  });

  const save = useMutation({
    mutationFn: (payload) => (editing ? adminApi.updateAd(editing._id, payload) : adminApi.createAd(payload)),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'ads'] });
      queryClient.invalidateQueries({ queryKey: ['public', 'ads'] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'stats'] });
      toast.success(editing ? 'Promotion updated' : 'Promotion created');
      setOpen(false);
      setEditing(null);
      setForm(empty);
    },
    onError: (requestError) => setError(getErrorMessage(requestError, 'Could not save the promotion')),
  });

  const remove = useMutation({
    mutationFn: (id) => adminApi.deleteAd(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'ads'] });
      queryClient.invalidateQueries({ queryKey: ['public', 'ads'] });
      toast.success('Promotion deleted');
      setConfirm(null);
    },
    onError: (requestError) => toast.error(getErrorMessage(requestError, 'Could not delete the promotion')),
  });

  const openCreate = () => {
    setEditing(null);
    setForm(empty);
    setError('');
    setOpen(true);
  };

  const openEdit = (ad) => {
    setEditing(ad);
    setForm({ title: ad.title, description: ad.description, contactLink: ad.contactLink || '', active: ad.active });
    setError('');
    setOpen(true);
  };

  return (
    <div>
      <PageHeader
        eyebrow="Marketing"
        title="Ads & promotions"
        description="Active promotions appear on the landing page and the user dashboard."
        actions={
          <Button onClick={openCreate}>
            <Plus className="h-4 w-4" /> New promotion
          </Button>
        }
      />

      {isLoading ? (
        <div className="grid gap-4 md:grid-cols-2">
          <Skeleton className="h-40 rounded-2xl" />
          <Skeleton className="h-40 rounded-2xl" />
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {(ads || []).map((ad) => (
            <Card variant="elevated" key={ad._id}>
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="rounded-xl bg-accent-soft p-2.5 text-accent-strong dark:text-accent">
                    <Megaphone className="h-4 w-4" />
                  </div>
                  <div>
                    <h2 className="text-base font-semibold text-ink">{ad.title}</h2>
                    <p className="mt-1 text-sm text-muted">{ad.description}</p>
                  </div>
                </div>
                <Badge tone={ad.active ? 'success' : 'danger'}>{ad.active ? 'Active' : 'Hidden'}</Badge>
              </div>
              {ad.contactLink ? (
                <a href={ad.contactLink} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-accent-strong hover:underline dark:text-accent">
                  {ad.contactLink} <ExternalLink className="h-3.5 w-3.5" />
                </a>
              ) : null}
              <div className="mt-4 flex gap-2">
                <Button variant="outline" size="sm" onClick={() => openEdit(ad)}>
                  <Pencil className="h-3.5 w-3.5" /> Edit
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setConfirm(ad)}>
                  <Trash2 className="h-3.5 w-3.5" /> Delete
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={editing ? 'Edit promotion' : 'New promotion'}
        footer={
          <>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" form="ad-form" loading={save.isPending}>
              {editing ? 'Save changes' : 'Create promotion'}
            </Button>
          </>
        }
      >
        <form
          id="ad-form"
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            setError('');
            if (!form.title.trim() || !form.description.trim()) {
              setError('Title and description are required');
              return;
            }
            save.mutate(form);
          }}
        >
          <Input label="Title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          <Textarea label="Description" rows={4} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          <Input label="Contact link" type="url" placeholder="https://t.me/…" value={form.contactLink} onChange={(e) => setForm({ ...form, contactLink: e.target.value })} />
          <label className="flex items-center gap-2 text-sm text-ink">
            <input type="checkbox" className="h-4 w-4 rounded border-line text-accent" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} />
            Active on site
          </label>
          {error ? <p className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p> : null}
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(confirm)}
        onClose={() => setConfirm(null)}
        onConfirm={() => remove.mutate(confirm._id)}
        title="Delete promotion?"
        message={`Delete “${confirm?.title || ''}”?`}
        loading={remove.isPending}
      />
    </div>
  );
}
