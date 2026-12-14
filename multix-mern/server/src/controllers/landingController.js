import { LandingContent } from '../models/LandingContent.js';
import { defaultLanding } from '../data/defaultLanding.js';
import { notFound, badRequest } from '../utils/AppError.js';
import { ok, created } from '../utils/response.js';
import { audit } from '../utils/audit.js';
import { sectionUpdateSchemas, itemSchemas, itemUpdateSchemas } from '../validators/landing.js';
import { getLatestReleaseGroups } from '../utils/releasePublic.js';

const COLLECTION_PATH = {
  platforms: 'platformsSection.items',
  features: 'featuresSection.items',
  os: 'osSection.items',
  comingSoon: 'comingSoonSection.items',
  howItWorksSteps: 'howItWorks.steps',
  trustBadges: 'hero.trustBadges',
  previewTabs: 'hero.previewTabs',
};

const SECTION_FIELD = {
  hero: 'hero',
  howItWorks: 'howItWorks',
  platformsSection: 'platformsSection',
  featuresSection: 'featuresSection',
  osSection: 'osSection',
  pricingSection: 'pricingSection',
  comingSoonSection: 'comingSoonSection',
  ctaSection: 'ctaSection',
};

const LEGACY_WINDOWS_LABEL = 'Windows 10 / 11';
const LEGACY_WINDOWS_EYEBROW = 'Multi-account workspaces for Windows';
const LEGACY_WINDOWS_INSTALL_STEP = 'Install the Windows client and paste the code.';

function syncLegacyWindowsDefaults(doc) {
  let changed = false;

  if (doc.hero?.eyebrow === LEGACY_WINDOWS_EYEBROW) {
    doc.hero.eyebrow = 'Multi-account workspaces for Windows, Linux & macOS';
    changed = true;
  }

  for (const badge of doc.hero?.trustBadges || []) {
    if (badge.label === LEGACY_WINDOWS_LABEL) {
      badge.label = 'Windows · Linux · macOS';
      changed = true;
    }
  }

  for (const step of doc.howItWorks?.steps || []) {
    if (step.description === LEGACY_WINDOWS_INSTALL_STEP) {
      step.description = 'Install the desktop client and paste the code.';
      changed = true;
    }
  }

  for (const item of doc.osSection?.items || []) {
    if (item.name === LEGACY_WINDOWS_LABEL) {
      item.name = 'Windows, Linux & macOS';
      changed = true;
    }
  }

  return changed;
}

async function getOrCreate() {
  let doc = await LandingContent.findOne({ key: 'default' });
  if (!doc) {
    doc = await LandingContent.create(defaultLanding);
    return doc;
  }
  if (syncLegacyWindowsDefaults(doc)) {
    await doc.save();
  }
  return doc;
}

function publicize(doc) {
  const order = Array.isArray(doc.sectionOrder) ? doc.sectionOrder : defaultLanding.sectionOrder;
  const out = { sectionOrder: order };
  // hero
  if (doc.hero?.visible !== false) {
    const h = doc.hero || {};
    out.hero = {
      visible: true,
      eyebrow: h.eyebrow,
      headline: h.headline,
      headlineAccent: h.headlineAccent,
      subheadline: h.subheadline,
      primaryCtaLabel: h.primaryCtaLabel,
      primaryCtaLink: h.primaryCtaLink,
      secondaryCtaLabel: h.secondaryCtaLabel,
      secondaryCtaLink: h.secondaryCtaLink,
      trustBadges: (h.trustBadges || []).filter((x) => x.visible !== false).map((x) => ({ _id: x._id, label: x.label, iconKey: x.iconKey })),
      previewTabs: (h.previewTabs || []).filter((x) => x.visible !== false).map((x) => ({ _id: x._id, platformKey: x.platformKey, accountLabel: x.accountLabel, statusText: x.statusText })),
    };
  } else {
    out.hero = { visible: false };
  }
  // howItWorks
  if (doc.howItWorks?.visible !== false) {
    const s = doc.howItWorks || {};
    out.howItWorks = {
      visible: true,
      title: s.title,
      subtitle: s.subtitle,
      steps: (s.steps || []).filter((x) => x.visible !== false).sort((a, b) => (a.sortOrder ?? a.stepNumber ?? 0) - (b.sortOrder ?? b.stepNumber ?? 0)).map((x) => ({ _id: x._id, stepNumber: x.stepNumber, title: x.title, description: x.description, iconKey: x.iconKey, accent: x.accent })),
    };
  } else {
    out.howItWorks = { visible: false };
  }
  // platforms
  if (doc.platformsSection?.visible !== false) {
    const s = doc.platformsSection || {};
    out.platformsSection = {
      visible: true,
      eyebrow: s.eyebrow,
      title: s.title,
      subtitle: s.subtitle,
      items: (s.items || []).filter((x) => x.visible !== false).sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)).map((x) => ({ _id: x._id, name: x.name, category: x.category, iconKey: x.iconKey, badge: x.badge, description: x.description, accentColor: x.accentColor })),
    };
  } else {
    out.platformsSection = { visible: false };
  }
  // features
  if (doc.featuresSection?.visible !== false) {
    const s = doc.featuresSection || {};
    out.featuresSection = {
      visible: true,
      eyebrow: s.eyebrow,
      title: s.title,
      subtitle: s.subtitle,
      items: (s.items || []).filter((x) => x.visible !== false).sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)).map((x) => ({ _id: x._id, title: x.title, description: x.description, tag: x.tag, iconKey: x.iconKey, accent: x.accent, widgetType: x.widgetType })),
    };
  } else {
    out.featuresSection = { visible: false };
  }
  // os
  if (doc.osSection?.visible !== false) {
    const s = doc.osSection || {};
    out.osSection = {
      visible: true,
      eyebrow: s.eyebrow,
      title: s.title,
      subtitle: s.subtitle,
      items: (s.items || []).filter((x) => x.visible !== false).sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)).map((x) => ({ _id: x._id, name: x.name, statusLabel: x.statusLabel, description: x.description, iconKey: x.iconKey, accent: x.accent })),
    };
  } else {
    out.osSection = { visible: false };
  }
  // pricing
  if (doc.pricingSection?.visible !== false) {
    const s = doc.pricingSection || {};
    out.pricingSection = { visible: true, eyebrow: s.eyebrow, title: s.title, subtitle: s.subtitle };
  } else {
    out.pricingSection = { visible: false };
  }
  // comingSoon
  if (doc.comingSoonSection?.visible !== false) {
    const s = doc.comingSoonSection || {};
    out.comingSoonSection = {
      visible: true,
      eyebrow: s.eyebrow,
      title: s.title,
      subtitle: s.subtitle,
      note: s.note,
      items: (s.items || []).filter((x) => x.visible !== false).sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)).map((x) => ({ _id: x._id, name: x.name, iconKey: x.iconKey, category: x.category })),
    };
  } else {
    out.comingSoonSection = { visible: false };
  }
  // cta
  if (doc.ctaSection?.visible !== false) {
    const s = doc.ctaSection || {};
    out.ctaSection = {
      visible: true,
      eyebrow: s.eyebrow,
      title: s.title,
      subtitle: s.subtitle,
      primaryButtonLabel: s.primaryButtonLabel,
      primaryButtonLink: s.primaryButtonLink,
      secondaryButtonLabel: s.secondaryButtonLabel,
      secondaryButtonLink: s.secondaryButtonLink,
    };
  } else {
    out.ctaSection = { visible: false };
  }
  return out;
}

export async function getLanding(req, res) {
  const doc = await getOrCreate();
  const payload = publicize(doc);
  payload.releases = await getLatestReleaseGroups();
  return ok(res, payload);
}

export async function getLandingAdmin(req, res) {
  const doc = await getOrCreate();
  return ok(res, doc);
}

export async function updateSectionOrder(req, res) {
  const doc = await getOrCreate();
  if (Array.isArray(req.body.sectionOrder)) doc.sectionOrder = req.body.sectionOrder;
  if (req.body.visibility && typeof req.body.visibility === 'object') {
    for (const [k, v] of Object.entries(req.body.visibility)) {
      const field = SECTION_FIELD[k];
      if (!field) continue;
      if (doc[field]) doc[field].visible = !!v;
    }
  }
  doc.updatedBy = req.user?._id || null;
  await doc.save();
  await audit(req, { action: 'admin.landing_section_order', targetType: 'landing', targetId: doc._id });
  return ok(res, doc);
}

export async function updateSection(req, res) {
  const sectionKey = req.params.sectionKey;
  const field = SECTION_FIELD[sectionKey];
  if (!field) throw badRequest('Unknown section');
  const schema = sectionUpdateSchemas[sectionKey];
  if (schema) {
    const parsed = schema.parse(req.body || {});
    req.body = parsed;
  }
  const doc = await getOrCreate();
  const current = doc[field] || {};
  const merged = { ...current.toObject?.() || current, ...req.body };
  doc[field] = merged;
  doc.updatedBy = req.user?._id || null;
  await doc.save();
  await audit(req, { action: 'admin.landing_section_update', targetType: 'landing', targetId: doc._id, metadata: { section: sectionKey } });
  return ok(res, doc[field]);
}

export async function createItem(req, res) {
  const collectionKey = req.params.collectionKey;
  const path = COLLECTION_PATH[collectionKey];
  if (!path) throw badRequest('Unknown collection');
  const schema = itemSchemas[collectionKey];
  if (schema) {
    const parsed = schema.parse(req.body || {});
    req.body = parsed;
  }
  const doc = await getOrCreate();
  const arr = getArr(doc, path);
  if ('sortOrder' in req.body) {
    const max = arr.reduce((top, item) => Math.max(top, Number(item.sortOrder) || 0), 0);
    if (!req.body.sortOrder || req.body.sortOrder <= max) req.body.sortOrder = max + 1;
  }
  if ('stepNumber' in req.body) {
    const max = arr.reduce((top, item) => Math.max(top, Number(item.stepNumber) || 0), 0);
    if (!req.body.stepNumber || req.body.stepNumber <= max) req.body.stepNumber = max + 1;
  }
  arr.push(req.body);
  doc.updatedBy = req.user?._id || null;
  await doc.save();
  await audit(req, { action: 'admin.landing_item_create', targetType: 'landing', targetId: doc._id, metadata: { collection: collectionKey } });
  const createdItem = arr[arr.length - 1];
  return created(res, createdItem);
}

export async function updateItem(req, res) {
  const collectionKey = req.params.collectionKey;
  const path = COLLECTION_PATH[collectionKey];
  if (!path) throw badRequest('Unknown collection');
  const schema = itemUpdateSchemas[collectionKey];
  if (schema) {
    const parsed = schema.parse(req.body || {});
    req.body = parsed;
  }
  const doc = await getOrCreate();
  const arr = getArr(doc, path);
  const item = arr.id(req.params.itemId);
  if (!item) throw notFound('Item not found');
  Object.assign(item, req.body);
  doc.updatedBy = req.user?._id || null;
  await doc.save();
  await audit(req, { action: 'admin.landing_item_update', targetType: 'landing', targetId: doc._id, metadata: { collection: collectionKey, item: req.params.itemId } });
  return ok(res, item);
}

export async function deleteItem(req, res) {
  const collectionKey = req.params.collectionKey;
  const path = COLLECTION_PATH[collectionKey];
  if (!path) throw badRequest('Unknown collection');
  const doc = await getOrCreate();
  const arr = getArr(doc, path);
  const item = arr.id(req.params.itemId);
  if (!item) throw notFound('Item not found');
  item.deleteOne();
  doc.updatedBy = req.user?._id || null;
  await doc.save();
  await audit(req, { action: 'admin.landing_item_delete', targetType: 'landing', targetId: doc._id, metadata: { collection: collectionKey, item: req.params.itemId } });
  return ok(res, { deleted: true });
}

export async function reorderItems(req, res) {
  const collectionKey = req.params.collectionKey;
  const path = COLLECTION_PATH[collectionKey];
  if (!path) throw badRequest('Unknown collection');
  const doc = await getOrCreate();
  const arr = getArr(doc, path);
  const idSet = new Set(req.body.ids);
  const map = new Map(arr.map((x) => [String(x._id), x]));
  const reordered = req.body.ids.map((id) => map.get(id)).filter(Boolean);
  // append any missing
  for (const item of arr) {
    if (!idSet.has(String(item._id))) reordered.push(item);
  }
  // replace array contents
  arr.splice(0, arr.length, ...reordered);
  arr.forEach((item, idx) => {
    if (item.sortOrder !== undefined) item.sortOrder = idx + 1;
    if (item.stepNumber !== undefined) item.stepNumber = idx + 1;
  });
  doc.updatedBy = req.user?._id || null;
  await doc.save();
  await audit(req, { action: 'admin.landing_item_reorder', targetType: 'landing', targetId: doc._id, metadata: { collection: collectionKey } });
  return ok(res, arr);
}

export async function resetLanding(req, res) {
  const doc = await getOrCreate();
  const sectionKey = req.body?.sectionKey;
  if (sectionKey) {
    const field = SECTION_FIELD[sectionKey];
    if (!field) throw badRequest('Unknown section');
    doc[field] = defaultLanding[field];
    doc.updatedBy = req.user?._id || null;
    await doc.save();
    await audit(req, { action: 'admin.landing_reset_section', targetType: 'landing', targetId: doc._id, metadata: { section: sectionKey } });
    return ok(res, doc[field]);
  }
  // full reset
  await LandingContent.deleteOne({ key: 'default' });
  const fresh = await LandingContent.create({ ...defaultLanding, updatedBy: req.user?._id || null });
  await audit(req, { action: 'admin.landing_reset_all', targetType: 'landing', targetId: fresh._id });
  return ok(res, fresh);
}

function getArr(doc, path) {
  const parts = path.split('.');
  let cur = doc;
  for (let i = 0; i < parts.length; i += 1) {
    const key = parts[i];
    if (i === parts.length - 1) {
      if (!Array.isArray(cur[key])) cur[key] = [];
      return cur[key];
    }
    if (!cur[key] || typeof cur[key] !== 'object') cur[key] = {};
    cur = cur[key];
  }
  return [];
}
