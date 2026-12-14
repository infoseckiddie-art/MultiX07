import { useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { adminApi } from '../../api/admin.js';
import { getErrorMessage, getFieldErrors } from '../../api/client.js';
import { Button, Card, Badge } from '../../components/ui.jsx';
import { Modal, ConfirmDialog } from '../../components/Modal.jsx';
import { getLandingIcon } from '../../components/LandingIcons.jsx';
import { platformIcons, iconCategories, GlobeIcon } from '../../components/BrandIcons.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { cn } from '../../utils/cn.js';

const tabs = ['Hero', 'Platforms', 'Features', 'How It Works', 'OS', 'Pricing', 'Coming Soon', 'CTA & Modals', 'Layout'];
const accentOptions = ['indigo', 'sky', 'emerald', 'violet', 'amber', 'rose'];

const platformFields = [
  { name: 'name', label: 'Name' },
  { name: 'category', label: 'Category', type: 'select', options: ['messaging', 'social', 'email_work', 'other'] },
  { name: 'iconKey', label: 'Icon', type: 'icon' },
  { name: 'badge', label: 'Badge' },
  { name: 'description', label: 'Description' },
  { name: 'accentColor', label: 'Accent Color', type: 'color' },
];

const featureFields = [
  { name: 'title', label: 'Title' },
  { name: 'description', label: 'Description' },
  { name: 'tag', label: 'Tag' },
  { name: 'iconKey', label: 'Icon', type: 'icon' },
  { name: 'accent', label: 'Accent', type: 'accent' },
  { name: 'widgetType', label: 'Widget Type' },
];

const osFields = [
  { name: 'name', label: 'Name' },
  { name: 'statusLabel', label: 'Status Label' },
  { name: 'description', label: 'Description' },
  { name: 'iconKey', label: 'Icon', type: 'icon' },
  { name: 'accent', label: 'Accent', type: 'accent' },
];

const comingSoonFields = [
  { name: 'name', label: 'Name' },
  { name: 'iconKey', label: 'Icon', type: 'icon' },
  { name: 'category', label: 'Category' },
];

const stepFields = [
  { name: 'stepNumber', label: 'Step Number', type: 'number' },
  { name: 'title', label: 'Title' },
  { name: 'description', label: 'Description' },
  { name: 'iconKey', label: 'Icon', type: 'icon' },
  { name: 'accent', label: 'Accent', type: 'accent' },
];

const trustBadgeFields = [
  { name: 'label', label: 'Label' },
  { name: 'iconKey', label: 'Icon', type: 'icon' },
];

const previewTabFields = [
  { name: 'platformKey', label: 'Platform Icon', type: 'icon' },
  { name: 'accountLabel', label: 'Account Label' },
  { name: 'statusText', label: 'Status Text' },
];

const defaultItems = {
  platforms: { name: '', category: 'other', iconKey: 'globe', badge: '', description: '', accentColor: '#26A5E4', visible: true },
  features: { title: '', description: '', tag: '', iconKey: 'layers', accent: 'indigo', widgetType: 'isolation', visible: true },
  os: { name: '', statusLabel: '', description: '', iconKey: 'monitor', accent: 'indigo', visible: true },
  comingSoon: { name: '', iconKey: 'globe', category: 'Messaging', visible: true },
  howItWorksSteps: { stepNumber: 1, title: '', description: '', iconKey: 'rocket', accent: 'indigo', visible: true },
  trustBadges: { label: '', iconKey: 'check', visible: true },
  previewTabs: { platformKey: 'telegram', accountLabel: '', statusText: 'Active', visible: true },
};

const sectionFieldMap = {
  hero: 'hero',
  howItWorks: 'howItWorks',
  platforms: 'platformsSection',
  features: 'featuresSection',
  os: 'osSection',
  pricing: 'pricingSection',
  comingSoon: 'comingSoonSection',
  cta: 'ctaSection',
};

const sectionLabels = {
  hero: 'Hero',
  howItWorks: 'How It Works',
  platforms: 'Platforms',
  features: 'Features',
  os: 'Operating Systems',
  pricing: 'Pricing',
  comingSoon: 'Coming Soon',
  cta: 'Call To Action',
};

function describeError(error, fallback) {
  const details = error?.response?.data?.error?.details;
  if (Array.isArray(details) && details.length) {
    return details.map((d) => `${d.field || 'field'}: ${d.message}`).join(' • ');
  }
  return getErrorMessage(error, fallback);
}

function buildItemPayload(fields, form, fallback = {}) {
  const payload = {};
  for (const field of fields) {
    let value = form?.[field.name];
    if (field.type === 'number') {
      const num = Number(value);
      if (!Number.isFinite(num) || num < 1) continue;
      payload[field.name] = Math.trunc(num);
      continue;
    }
    if (typeof value === 'string') value = value.trim();
    payload[field.name] = value ?? '';
  }
  payload.visible = form?.visible !== false;
  return { ...fallback, ...payload };
}

export function AdminLanding() {
  const qc = useQueryClient();
  const toast = useToast();
  const [tab, setTab] = useState('Hero');

  const { data } = useQuery({
    queryKey: ['admin', 'landing'],
    queryFn: async () => (await adminApi.landing()).data.data,
  });

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['admin', 'landing'] });
    qc.invalidateQueries({ queryKey: ['landing'] });
  };

  const sectionOrderMut = useMutation({
    mutationFn: (payload) => adminApi.updateLandingSectionOrder(payload),
    onSuccess: () => {
      invalidate();
      toast?.success('Section order saved');
    },
    onError: (error) => toast?.error(describeError(error, 'Could not reorder sections')),
  });

  const resetMut = useMutation({
    mutationFn: (payload) => adminApi.resetLanding(payload),
    onSuccess: () => {
      invalidate();
      toast?.success('Landing page reset to defaults');
    },
    onError: (error) => toast?.error(describeError(error, 'Could not reset the landing page')),
  });

  const toggleVisibility = (key) => {
    const field = sectionFieldMap[key];
    if (!field) return;
    const current = data?.[field]?.visible;
    adminApi
      .updateLandingSection(field, { visible: current === false })
      .then(() => {
        invalidate();
        toast?.success('Visibility updated');
      })
      .catch((error) => toast?.error(describeError(error, 'Could not update visibility')));
  };

  if (!data) return <div className="p-6 text-muted">Loading...</div>;

  const moveSection = (idx, dir) => {
    const arr = [...(data.sectionOrder || [])];
    const ni = idx + dir;
    if (ni < 0 || ni >= arr.length) return;
    [arr[idx], arr[ni]] = [arr[ni], arr[idx]];
    sectionOrderMut.mutate({ sectionOrder: arr });
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-ink">Landing Page</h1>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => window.open('/', '_blank')}>
            Preview Live Site
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              if (confirm('Reset all landing page content to defaults?')) resetMut.mutate({});
            }}
          >
            Reset All Defaults
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {tabs.map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`rounded-full border px-4 py-1.5 text-xs font-semibold ${tab === t ? 'border-accent/40 bg-accent-soft text-accent-strong' : 'border-line bg-surface text-muted'}`}
          >
            {t}
          </button>
        ))}
      </div>

      {tab === 'Layout' && (
        <Card>
          <h2 className="mb-4 text-lg font-semibold text-ink">Section Order &amp; Visibility</h2>
          <ul className="space-y-2">
            {(data.sectionOrder || []).map((key, idx) => {
              const field = sectionFieldMap[key];
              const isVisible = data?.[field]?.visible !== false;
              return (
                <li key={key} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line p-3">
                  <div className="flex items-center gap-3">
                    <span className="font-medium text-ink">{sectionLabels[key] || key}</span>
                    <Badge tone={isVisible ? 'success' : 'danger'}>{isVisible ? 'Visible' : 'Hidden'}</Badge>
                  </div>
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" onClick={() => toggleVisibility(key)}>
                      {isVisible ? 'Hide' : 'Show'}
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => moveSection(idx, -1)}>
                      Up
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => moveSection(idx, 1)}>
                      Down
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      {tab === 'Hero' && (
        <div className="space-y-6">
          <SectionForm
            title="Hero"
            data={data.hero}
            sectionKey="hero"
            invalidate={invalidate}
            toast={toast}
            fields={[
              { name: 'eyebrow', label: 'Eyebrow' },
              { name: 'headline', label: 'Headline' },
              { name: 'headlineAccent', label: 'Headline Accent' },
              { name: 'subheadline', label: 'Subheadline' },
              { name: 'primaryCtaLabel', label: 'Primary CTA Label' },
              { name: 'primaryCtaLink', label: 'Primary CTA Link' },
              { name: 'secondaryCtaLabel', label: 'Secondary CTA Label' },
              { name: 'secondaryCtaLink', label: 'Secondary CTA Link' },
            ]}
          />
          <ItemsManager
            title="Trust Badges"
            collection="trustBadges"
            items={data.hero?.trustBadges || []}
            invalidate={invalidate}
            toast={toast}
            fields={trustBadgeFields}
          />
          <ItemsManager
            title="Preview Tabs"
            collection="previewTabs"
            items={data.hero?.previewTabs || []}
            invalidate={invalidate}
            toast={toast}
            fields={previewTabFields}
          />
        </div>
      )}

      {tab === 'Platforms' && (
        <div className="space-y-6">
          <SectionForm
            title="Platforms Header"
            data={data.platformsSection}
            sectionKey="platformsSection"
            invalidate={invalidate}
            toast={toast}
            fields={[
              { name: 'eyebrow', label: 'Eyebrow' },
              { name: 'title', label: 'Title' },
              { name: 'subtitle', label: 'Subtitle' },
            ]}
          />
          <ItemsManager
            title="Platforms"
            collection="platforms"
            items={data.platformsSection?.items || []}
            invalidate={invalidate}
            toast={toast}
            fields={platformFields}
          />
        </div>
      )}

      {tab === 'Features' && (
        <div className="space-y-6">
          <SectionForm
            title="Features Header"
            data={data.featuresSection}
            sectionKey="featuresSection"
            invalidate={invalidate}
            toast={toast}
            fields={[
              { name: 'eyebrow', label: 'Eyebrow' },
              { name: 'title', label: 'Title' },
              { name: 'subtitle', label: 'Subtitle' },
            ]}
          />
          <ItemsManager
            title="Features"
            collection="features"
            items={data.featuresSection?.items || []}
            invalidate={invalidate}
            toast={toast}
            fields={featureFields}
          />
        </div>
      )}

      {tab === 'How It Works' && (
        <div className="space-y-6">
          <SectionForm
            title="How It Works Header"
            data={data.howItWorks}
            sectionKey="howItWorks"
            invalidate={invalidate}
            toast={toast}
            fields={[
              { name: 'title', label: 'Title' },
              { name: 'subtitle', label: 'Subtitle' },
            ]}
          />
          <ItemsManager
            title="How It Works Steps"
            collection="howItWorksSteps"
            items={data.howItWorks?.steps || []}
            invalidate={invalidate}
            toast={toast}
            fields={stepFields}
          />
        </div>
      )}

      {tab === 'OS' && (
        <div className="space-y-6">
          <SectionForm
            title="Operating Systems Header"
            data={data.osSection}
            sectionKey="osSection"
            invalidate={invalidate}
            toast={toast}
            fields={[
              { name: 'eyebrow', label: 'Eyebrow' },
              { name: 'title', label: 'Title' },
              { name: 'subtitle', label: 'Subtitle' },
            ]}
          />
          <ItemsManager
            title="Operating Systems"
            collection="os"
            items={data.osSection?.items || []}
            invalidate={invalidate}
            toast={toast}
            fields={osFields}
          />
        </div>
      )}

      {tab === 'Pricing' && (
        <SectionForm
          title="Pricing Header"
          data={data.pricingSection}
          sectionKey="pricingSection"
          invalidate={invalidate}
          toast={toast}
          fields={[
            { name: 'eyebrow', label: 'Eyebrow' },
            { name: 'title', label: 'Title' },
            { name: 'subtitle', label: 'Subtitle' },
          ]}
        />
      )}

      {tab === 'Coming Soon' && (
        <div className="space-y-6">
          <SectionForm
            title="Coming Soon Header"
            data={data.comingSoonSection}
            sectionKey="comingSoonSection"
            invalidate={invalidate}
            toast={toast}
            fields={[
              { name: 'eyebrow', label: 'Eyebrow' },
              { name: 'title', label: 'Title' },
              { name: 'subtitle', label: 'Subtitle' },
              { name: 'note', label: 'Note' },
            ]}
          />
          <ItemsManager
            title="Coming Soon"
            collection="comingSoon"
            items={data.comingSoonSection?.items || []}
            invalidate={invalidate}
            toast={toast}
            fields={comingSoonFields}
          />
        </div>
      )}

      {tab === 'CTA & Modals' && (
        <SectionForm
          title="CTA"
          data={data.ctaSection}
          sectionKey="ctaSection"
          invalidate={invalidate}
          toast={toast}
          fields={[
            { name: 'eyebrow', label: 'Eyebrow' },
            { name: 'title', label: 'Title' },
            { name: 'subtitle', label: 'Subtitle' },
            { name: 'primaryButtonLabel', label: 'Primary Button Label' },
            { name: 'primaryButtonLink', label: 'Primary Button Link' },
            { name: 'secondaryButtonLabel', label: 'Secondary Button Label' },
            { name: 'secondaryButtonLink', label: 'Secondary Button Link' },
          ]}
        />
      )}
    </div>
  );
}

function SectionForm({ title, data, sectionKey, invalidate, toast, fields }) {
  const [form, setForm] = useState(() => ({ visible: true, ...data }));
  const [fieldErrors, setFieldErrors] = useState({});
  const mut = useMutation({
    mutationFn: (p) => adminApi.updateLandingSection(sectionKey, p),
    onSuccess: () => {
      invalidate();
      setFieldErrors({});
      toast?.success('Saved');
    },
    onError: (error) => {
      setFieldErrors(getFieldErrors(error));
      toast?.error(describeError(error, 'Could not save changes'));
    },
  });

  const save = () => {
    const payload = { visible: form?.visible !== false };
    for (const field of fields) {
      const value = form?.[field.name];
      payload[field.name] = typeof value === 'string' ? value.trim() : value ?? '';
    }
    mut.mutate(payload);
  };

  return (
    <Card>
      <h2 className="mb-4 text-lg font-semibold text-ink">{title}</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        {fields.map((f) => (
          <div key={f.name}>
            <label className="text-xs text-muted">{f.label}</label>
            <input
              className={cn(
                'w-full rounded-xl border bg-surface px-3 py-2 text-sm text-ink outline-none transition focus:border-accent focus:ring-2 focus:ring-accent/20',
                fieldErrors[f.name] ? 'border-danger' : 'border-line'
              )}
              value={form?.[f.name] ?? ''}
              onChange={(e) => setForm({ ...form, [f.name]: e.target.value })}
            />
            {fieldErrors[f.name] ? <p className="mt-1 text-xs text-danger">{fieldErrors[f.name]}</p> : null}
          </div>
        ))}
        <div className="flex items-center gap-2">
          <label className="text-xs text-muted">Visible</label>
          <input
            type="checkbox"
            className="h-4 w-4 rounded border-line text-accent"
            checked={form?.visible !== false}
            onChange={(e) => setForm({ ...form, visible: e.target.checked })}
          />
        </div>
      </div>
      <Button className="mt-4" onClick={save} loading={mut.isPending}>
        Save
      </Button>
    </Card>
  );
}

function IconPicker({ value, onChange }) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('All');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return platformIcons.filter((item) => {
      if (category !== 'All' && item.category !== category) return false;
      if (!q) return true;
      return (
        item.label.toLowerCase().includes(q) ||
        item.key.includes(q) ||
        item.category.toLowerCase().includes(q)
      );
    });
  }, [query, category]);

  const selected = platformIcons.find((item) => item.key === value);

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-line bg-elevated">
          {selected ? <selected.Icon className="h-6 w-6" /> : <GlobeIcon className="h-6 w-6" />}
        </span>
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <input
            className="w-full rounded-xl border border-line bg-surface py-2 pl-9 pr-3 text-sm text-ink outline-none transition focus:border-accent focus:ring-2 focus:ring-accent/20"
            placeholder="Search icons by name or category…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {['All', ...iconCategories].map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setCategory(cat)}
            className={cn(
              'rounded-full border px-2.5 py-1 text-[11px] font-semibold transition',
              category === cat
                ? 'border-accent/40 bg-accent-soft text-accent-strong'
                : 'border-line bg-surface text-muted hover:bg-elevated hover:text-ink'
            )}
          >
            {cat}
          </button>
        ))}
      </div>

      <div className="max-h-60 overflow-y-auto rounded-xl border border-line bg-surface p-2">
        <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-6">
          {filtered.map((item) => {
            const active = value === item.key;
            return (
              <button
                key={item.key}
                type="button"
                title={`${item.label} (${item.key})`}
                onClick={() => onChange(item.key)}
                className={cn(
                  'flex flex-col items-center gap-1 rounded-lg border p-2 text-[10px] leading-tight transition',
                  active
                    ? 'border-accent bg-accent-soft text-accent-strong ring-1 ring-accent/30'
                    : 'border-transparent text-muted hover:border-line hover:bg-elevated hover:text-ink'
                )}
              >
                <item.Icon className="h-5 w-5" />
                <span className="w-full truncate text-center">{item.label}</span>
              </button>
            );
          })}
          {!filtered.length ? (
            <p className="col-span-full py-4 text-center text-xs text-muted">No icons match your search.</p>
          ) : null}
        </div>
      </div>

      <p className="text-[11px] text-muted">
        Selected: <span className="font-semibold text-ink">{selected?.label || value || 'None'}</span>
      </p>
    </div>
  );
}

function ItemsManager({ title, collection, items, invalidate, toast, fields }) {
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({});
  const [fieldErrors, setFieldErrors] = useState({});
  const [confirm, setConfirm] = useState(null);

  const defaults = defaultItems[collection] || { visible: true };

  const handleError = (error, fallback) => {
    setFieldErrors(getFieldErrors(error));
    toast?.error(describeError(error, fallback));
  };

  const createMut = useMutation({
    mutationFn: (p) => adminApi.createLandingItem(collection, p),
    onSuccess: () => {
      invalidate();
      toast?.success('Created');
      setEditing(null);
      setFieldErrors({});
    },
    onError: (error) => handleError(error, 'Could not create item'),
  });
  const updateMut = useMutation({
    mutationFn: ({ id, p }) => adminApi.updateLandingItem(collection, id, p),
    onSuccess: () => {
      invalidate();
      toast?.success('Saved');
      setEditing(null);
      setFieldErrors({});
    },
    onError: (error) => handleError(error, 'Could not save item'),
  });
  const deleteMut = useMutation({
    mutationFn: (id) => adminApi.deleteLandingItem(collection, id),
    onSuccess: () => {
      invalidate();
      toast?.success('Deleted');
      setConfirm(null);
    },
    onError: (error) => toast?.error(describeError(error, 'Could not delete item')),
  });
  const reorderMut = useMutation({
    mutationFn: (ids) => adminApi.reorderLandingItems(collection, ids),
    onSuccess: () => {
      invalidate();
      toast?.success('Reordered');
    },
    onError: (error) => toast?.error(describeError(error, 'Could not reorder items')),
  });

  const openNew = () => {
    setFieldErrors({});
    setForm({ ...defaults, ...(collection === 'howItWorksSteps' ? { stepNumber: items.length + 1 } : {}) });
    setEditing('new');
  };

  const openEdit = (item) => {
    setFieldErrors({});
    setForm({ ...item });
    setEditing(item._id);
  };

  const save = () => {
    const payload = buildItemPayload(fields, form);
    if (editing === 'new') createMut.mutate(payload);
    else updateMut.mutate({ id: editing, p: payload });
  };

  const toggleVisible = (item) => {
    adminApi
      .updateLandingItem(collection, item._id, { visible: item.visible === false })
      .then(() => {
        invalidate();
        toast?.success('Saved');
      })
      .catch((error) => toast?.error(describeError(error, 'Could not update visibility')));
  };

  const move = (idx, dir) => {
    const ids = items.map((i) => i._id);
    const ni = idx + dir;
    if (ni < 0 || ni >= ids.length) return;
    [ids[idx], ids[ni]] = [ids[ni], ids[idx]];
    reorderMut.mutate(ids);
  };

  return (
    <Card>
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-lg font-semibold text-ink">{title}</h2>
        <Button onClick={openNew}>Add Item</Button>
      </div>
      {!items.length ? (
        <p className="rounded-xl border border-dashed border-line bg-surface/60 px-4 py-8 text-center text-sm text-muted">
          No items yet. Use “Add Item” to create the first one.
        </p>
      ) : null}
      <ul className="space-y-2">
        {items.map((item, idx) => {
          const Icon = getLandingIcon(item.iconKey || item.platformKey);
          const label =
            item.name || item.title || item.label || item.accountLabel || item.platformKey || 'Untitled';
          return (
            <li
              key={item._id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line p-3"
            >
              <div className="flex min-w-0 items-center gap-3">
                <Icon className="h-5 w-5 shrink-0" />
                <span className="truncate font-medium text-ink">{label}</span>
                <Badge tone={item.visible === false ? 'danger' : 'success'}>
                  {item.visible === false ? 'Hidden' : 'Visible'}
                </Badge>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={() => toggleVisible(item)}>
                  {item.visible === false ? 'Show' : 'Hide'}
                </Button>
                <Button size="sm" variant="outline" onClick={() => openEdit(item)}>
                  Edit
                </Button>
                <Button size="sm" variant="outline" onClick={() => move(idx, -1)} disabled={idx === 0}>
                  Up
                </Button>
                <Button size="sm" variant="outline" onClick={() => move(idx, 1)} disabled={idx === items.length - 1}>
                  Down
                </Button>
                <Button size="sm" variant="danger" onClick={() => setConfirm(item)}>
                  Delete
                </Button>
              </div>
            </li>
          );
        })}
      </ul>

      <Modal
        open={!!editing}
        onClose={() => setEditing(null)}
        title={editing === 'new' ? `Add ${title} Item` : `Edit ${title} Item`}
        size="lg"
      >
        <div className="space-y-3">
          {fields.map((f) => (
            <div key={f.name}>
              <label className="text-xs text-muted">{f.label}</label>
              {f.type === 'icon' ? (
                <IconPicker
                  value={form?.[f.name] || ''}
                  onChange={(key) => setForm({ ...form, [f.name]: key })}
                />
              ) : f.type === 'accent' ? (
                <select
                  className="w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink"
                  value={form?.[f.name] || ''}
                  onChange={(e) => setForm({ ...form, [f.name]: e.target.value })}
                >
                  {accentOptions.map((i) => (
                    <option key={i} value={i}>
                      {i}
                    </option>
                  ))}
                </select>
              ) : f.type === 'select' ? (
                <select
                  className="w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink"
                  value={form?.[f.name] || ''}
                  onChange={(e) => setForm({ ...form, [f.name]: e.target.value })}
                >
                  {f.options.map((i) => (
                    <option key={i} value={i}>
                      {i}
                    </option>
                  ))}
                </select>
              ) : f.type === 'color' ? (
                <input
                  type="color"
                  className="h-10 w-full rounded-lg border border-line bg-surface"
                  value={form?.[f.name] || '#000000'}
                  onChange={(e) => setForm({ ...form, [f.name]: e.target.value })}
                />
              ) : f.type === 'number' ? (
                <input
                  type="number"
                  min="1"
                  className={cn(
                    'w-full rounded-xl border bg-surface px-3 py-2 text-sm text-ink outline-none transition focus:border-accent focus:ring-2 focus:ring-accent/20',
                    fieldErrors[f.name] ? 'border-danger' : 'border-line'
                  )}
                  value={form?.[f.name] ?? ''}
                  onChange={(e) => setForm({ ...form, [f.name]: e.target.value })}
                />
              ) : (
                <input
                  className={cn(
                    'w-full rounded-xl border bg-surface px-3 py-2 text-sm text-ink outline-none transition focus:border-accent focus:ring-2 focus:ring-accent/20',
                    fieldErrors[f.name] ? 'border-danger' : 'border-line'
                  )}
                  value={form?.[f.name] ?? ''}
                  onChange={(e) => setForm({ ...form, [f.name]: e.target.value })}
                />
              )}
              {fieldErrors[f.name] ? <p className="mt-1 text-xs text-danger">{fieldErrors[f.name]}</p> : null}
            </div>
          ))}
          <div className="flex items-center gap-2">
            <label className="text-xs text-muted">Visible</label>
            <input
              type="checkbox"
              className="h-4 w-4 rounded border-line text-accent"
              checked={form?.visible !== false}
              onChange={(e) => setForm({ ...form, visible: e.target.checked })}
            />
          </div>
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="outline" onClick={() => setEditing(null)}>
            Cancel
          </Button>
          <Button onClick={save} loading={createMut.isPending || updateMut.isPending}>
            Save
          </Button>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(confirm)}
        onClose={() => setConfirm(null)}
        onConfirm={() => deleteMut.mutate(confirm._id)}
        title="Delete item?"
        message={`Remove “${confirm?.name || confirm?.title || confirm?.label || 'this item'}”? This cannot be undone.`}
        loading={deleteMut.isPending}
      />
    </Card>
  );
}
