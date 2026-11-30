import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { adminApi } from '../../api/admin.js';
import { Button, Card, Input, Badge } from '../../components/ui.jsx';
import { Modal } from '../../components/Modal.jsx';
import { getLandingIcon } from '../../components/LandingIcons.jsx';
import { useToast } from '../../context/ToastContext.jsx';

const tabs = ['Hero', 'Platforms', 'Features', 'OS', 'Pricing', 'Coming Soon', 'CTA & Modals', 'Layout'];

const iconOptions = ['sparkles','layers','zap','shield-check','users-round','gauge','lock-keyhole','monitor','rocket','check','telegram','whatsapp','gmail','facebook','instagram','tiktok','discord','x','slack','linkedin'];
const accentOptions = ['indigo','sky','emerald','violet','amber','rose'];

export function AdminLanding() {
  const qc = useQueryClient();
  const toast = useToast();
  const [tab, setTab] = useState('Hero');
  const [modal, setModal] = useState(null);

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
    onSuccess: () => { invalidate(); toast?.success('Saved'); },
  });

  if (!data) return <div className="p-6">Loading...</div>;

  const moveSection = (idx, dir) => {
    const arr = [...(data.sectionOrder || [])];
    const ni = idx + dir;
    if (ni < 0 || ni >= arr.length) return;
    [arr[idx], arr[ni]] = [arr[ni], arr[idx]];
    sectionOrderMut.mutate({ sectionOrder: arr });
  };

  const toggleSectionVis = (key) => {
    const vis = {};
    // build current visibility
    const map = {
      hero: data.hero?.visible,
      platforms: data.platformsSection?.visible,
      features: data.featuresSection?.visible,
      os: data.osSection?.visible,
      pricing: data.pricingSection?.visible,
      comingSoon: data.comingSoonSection?.visible,
      cta: data.ctaSection?.visible,
    };
    // We'll just toggle the one via section update instead
    const fieldMap = { hero: 'hero', platforms: 'platformsSection', features: 'featuresSection', os: 'osSection', pricing: 'pricingSection', comingSoon: 'comingSoonSection', cta: 'ctaSection' };
    const sectionKey = Object.keys(fieldMap).find((k) => fieldMap[k] === key) || key;
    // fallback: call section update with visible toggle using current
    const cur = data[key]?.visible;
    adminApi.updateLandingSection(key, { visible: !cur }).then(() => { invalidate(); toast?.success('Saved'); });
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-ink">Landing Page</h1>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => window.open('/', '_blank')}>Preview Live Site</Button>
          <Button variant="danger" onClick={() => {
            if (confirm('Reset all?')) adminApi.resetLanding({}).then(() => { invalidate(); toast?.success('Reset'); });
          }}>Reset All Defaults</Button>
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
          <h2 className="text-lg font-semibold mb-4">Section Order & Visibility</h2>
          <ul className="space-y-2">
            {(data.sectionOrder || []).map((key, idx) => (
              <li key={key} className="flex items-center justify-between rounded-xl border border-line p-3">
                <span className="font-medium text-ink">{key}</span>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" onClick={() => moveSection(idx, -1)}>Up</Button>
                  <Button size="sm" variant="outline" onClick={() => moveSection(idx, 1)}>Down</Button>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {tab === 'Hero' && <SectionForm title="Hero" data={data.hero} sectionKey="hero" invalidate={invalidate} toast={toast} fields={[
        { name: 'eyebrow', label: 'Eyebrow' },
        { name: 'headline', label: 'Headline' },
        { name: 'headlineAccent', label: 'Headline Accent' },
        { name: 'subheadline', label: 'Subheadline' },
        { name: 'primaryCtaLabel', label: 'Primary CTA Label' },
        { name: 'primaryCtaLink', label: 'Primary CTA Link' },
        { name: 'secondaryCtaLabel', label: 'Secondary CTA Label' },
        { name: 'secondaryCtaLink', label: 'Secondary CTA Link' },
      ]} />}

      {tab === 'Platforms' && <ItemsManager title="Platforms" collection="platforms" items={data.platformsSection?.items || []} invalidate={invalidate} toast={toast} fields={[
        { name: 'name', label: 'Name' },
        { name: 'category', label: 'Category', type: 'select', options: ['messaging','social','email_work','other'] },
        { name: 'iconKey', label: 'Icon', type: 'icon' },
        { name: 'badge', label: 'Badge' },
        { name: 'description', label: 'Description' },
        { name: 'accentColor', label: 'Accent Color', type: 'color' },
      ]} sectionKey="platformsSection" sectionData={data.platformsSection} />}

      {tab === 'Features' && <ItemsManager title="Features" collection="features" items={data.featuresSection?.items || []} invalidate={invalidate} toast={toast} fields={[
        { name: 'title', label: 'Title' },
        { name: 'description', label: 'Description' },
        { name: 'tag', label: 'Tag' },
        { name: 'iconKey', label: 'Icon', type: 'icon' },
        { name: 'accent', label: 'Accent', type: 'accent' },
        { name: 'widgetType', label: 'Widget Type' },
      ]} sectionKey="featuresSection" sectionData={data.featuresSection} />}

      {tab === 'OS' && <ItemsManager title="OS" collection="os" items={data.osSection?.items || []} invalidate={invalidate} toast={toast} fields={[
        { name: 'name', label: 'Name' },
        { name: 'statusLabel', label: 'Status Label' },
        { name: 'description', label: 'Description' },
        { name: 'iconKey', label: 'Icon', type: 'icon' },
        { name: 'accent', label: 'Accent', type: 'accent' },
      ]} sectionKey="osSection" sectionData={data.osSection} />}

      {tab === 'Pricing' && <SectionForm title="Pricing Header" data={data.pricingSection} sectionKey="pricingSection" invalidate={invalidate} toast={toast} fields={[
        { name: 'eyebrow', label: 'Eyebrow' },
        { name: 'title', label: 'Title' },
        { name: 'subtitle', label: 'Subtitle' },
      ]} />}

      {tab === 'Coming Soon' && <ItemsManager title="Coming Soon" collection="comingSoon" items={data.comingSoonSection?.items || []} invalidate={invalidate} toast={toast} fields={[
        { name: 'name', label: 'Name' },
        { name: 'iconKey', label: 'Icon', type: 'icon' },
        { name: 'category', label: 'Category' },
      ]} sectionKey="comingSoonSection" sectionData={data.comingSoonSection} />}

      {tab === 'CTA & Modals' && <SectionForm title="CTA" data={data.ctaSection} sectionKey="ctaSection" invalidate={invalidate} toast={toast} fields={[
        { name: 'eyebrow', label: 'Eyebrow' },
        { name: 'title', label: 'Title' },
        { name: 'subtitle', label: 'Subtitle' },
        { name: 'primaryButtonLabel', label: 'Primary Button Label' },
        { name: 'primaryButtonLink', label: 'Primary Button Link' },
        { name: 'secondaryButtonLabel', label: 'Secondary Button Label' },
        { name: 'secondaryButtonLink', label: 'Secondary Button Link' },
      ]} />}
    </div>
  );
}

function SectionForm({ title, data, sectionKey, invalidate, toast, fields }) {
  const [form, setForm] = useState({ ...data });
  const mut = useMutation({
    mutationFn: (p) => adminApi.updateLandingSection(sectionKey, p),
    onSuccess: () => { invalidate(); toast?.success('Saved'); },
  });
  return (
    <Card>
      <h2 className="text-lg font-semibold mb-4">{title}</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        {fields.map((f) => (
          <div key={f.name}>
            <label className="text-xs text-muted">{f.label}</label>
            <input
              className="w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm"
              value={form?.[f.name] ?? ''}
              onChange={(e) => setForm({ ...form, [f.name]: e.target.value })}
            />
          </div>
        ))}
        <div className="flex items-center gap-2">
          <label className="text-xs text-muted">Visible</label>
          <input type="checkbox" checked={form?.visible !== false} onChange={(e) => setForm({ ...form, visible: e.target.checked })} />
        </div>
      </div>
      <Button className="mt-4" onClick={() => mut.mutate(form)}>Save</Button>
    </Card>
  );
}

function ItemsManager({ title, collection, items, invalidate, toast, fields, sectionKey, sectionData }) {
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({});
  const createMut = useMutation({
    mutationFn: (p) => adminApi.createLandingItem(collection, p),
    onSuccess: () => { invalidate(); toast?.success('Created'); setEditing(null); },
  });
  const updateMut = useMutation({
    mutationFn: ({ id, p }) => adminApi.updateLandingItem(collection, id, p),
    onSuccess: () => { invalidate(); toast?.success('Saved'); setEditing(null); },
  });
  const deleteMut = useMutation({
    mutationFn: (id) => adminApi.deleteLandingItem(collection, id),
    onSuccess: () => { invalidate(); toast?.success('Deleted'); },
  });
  const reorderMut = useMutation({
    mutationFn: (ids) => adminApi.reorderLandingItems(collection, ids),
    onSuccess: () => { invalidate(); toast?.success('Reordered'); },
  });

  const openNew = () => { setForm({}); setEditing('new'); };
  const openEdit = (item) => { setForm({ ...item }); setEditing(item._id); };

  const save = () => {
    if (editing === 'new') createMut.mutate(form);
    else updateMut.mutate({ id: editing, p: form });
  };

  return (
    <Card>
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-lg font-semibold">{title}</h2>
        <Button onClick={openNew}>Add Item</Button>
      </div>
      <ul className="space-y-2">
        {items.map((item, idx) => {
          const Icon = getLandingIcon(item.iconKey);
          return (
            <li key={item._id} className="flex items-center justify-between rounded-xl border border-line p-3">
              <div className="flex items-center gap-3">
                <Icon className="h-5 w-5" />
                <span className="font-medium text-ink">{item.name || item.title}</span>
                <Badge tone="accent">{item.visible === false ? 'Hidden' : 'Visible'}</Badge>
              </div>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={() => {
                  adminApi.updateLandingItem(collection, item._id, { visible: item.visible === false }).then(() => { invalidate(); });
                }}>Toggle</Button>
                <Button size="sm" variant="outline" onClick={() => openEdit(item)}>Edit</Button>
                <Button size="sm" variant="outline" onClick={() => {
                  const ids = items.map((i) => i._id);
                  const ni = idx - 1;
                  if (ni < 0) return;
                  [ids[idx], ids[ni]] = [ids[ni], ids[idx]];
                  reorderMut.mutate(ids);
                }}>Up</Button>
                <Button size="sm" variant="outline" onClick={() => {
                  const ids = items.map((i) => i._id);
                  const ni = idx + 1;
                  if (ni >= ids.length) return;
                  [ids[idx], ids[ni]] = [ids[ni], ids[idx]];
                  reorderMut.mutate(ids);
                }}>Down</Button>
                <Button size="sm" variant="danger" onClick={() => deleteMut.mutate(item._id)}>Delete</Button>
              </div>
            </li>
          );
        })}
      </ul>

      <Modal open={!!editing} onClose={() => setEditing(null)} title={editing === 'new' ? 'Add Item' : 'Edit Item'}>
        <div className="space-y-3">
          {fields.map((f) => (
            <div key={f.name}>
              <label className="text-xs text-muted">{f.label}</label>
              {f.type === 'icon' ? (
                <select className="w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm" value={form?.[f.name] || ''} onChange={(e) => setForm({ ...form, [f.name]: e.target.value })}>
                  {iconOptions.map((i) => <option key={i} value={i}>{i}</option>)}
                </select>
              ) : f.type === 'accent' ? (
                <select className="w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm" value={form?.[f.name] || ''} onChange={(e) => setForm({ ...form, [f.name]: e.target.value })}>
                  {accentOptions.map((i) => <option key={i} value={i}>{i}</option>)}
                </select>
              ) : f.type === 'select' ? (
                <select className="w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm" value={form?.[f.name] || ''} onChange={(e) => setForm({ ...form, [f.name]: e.target.value })}>
                  {f.options.map((i) => <option key={i} value={i}>{i}</option>)}
                </select>
              ) : f.type === 'color' ? (
                <input type="color" className="h-10 w-full" value={form?.[f.name] || '#000000'} onChange={(e) => setForm({ ...form, [f.name]: e.target.value })} />
              ) : (
                <input className="w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm" value={form?.[f.name] ?? ''} onChange={(e) => setForm({ ...form, [f.name]: e.target.value })} />
              )}
            </div>
          ))}
          <div className="flex items-center gap-2">
            <label className="text-xs text-muted">Visible</label>
            <input type="checkbox" checked={form?.visible !== false} onChange={(e) => setForm({ ...form, visible: e.target.checked })} />
          </div>
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="outline" onClick={() => setEditing(null)}>Cancel</Button>
          <Button onClick={save}>Save</Button>
        </div>
      </Modal>
    </Card>
  );
}
