/* =============================================================
   renderer/utils/plan.js
   Plan enforcement helpers sourced from the backend user profile.

   Free/Basic plans cap each platform independently (3 accounts per
   platform); Pro plans are unlimited (maxAccounts === 0).
============================================================= */

export const FREE_ACCOUNT_LIMIT = 3;

const PLATFORM_ALIASES = {
  telegram: 'telegram',
  telegramweb: 'telegram',
  tg: 'telegram',
  whatsapp: 'whatsapp',
  whatsappweb: 'whatsapp',
  wa: 'whatsapp',
  gmail: 'gmail',
  googlemail: 'gmail',
  mail: 'gmail',
  facebook: 'facebook',
  fb: 'facebook',
  messenger: 'messenger',
  msgr: 'messenger',
  facebookmessenger: 'messenger',
  instagram: 'instagram',
  insta: 'instagram',
  ig: 'instagram',
  tiktok: 'tiktok',
  discord: 'discord',
  dc: 'discord',
};

export function normalizePlatform(value) {
  const raw = String(value || '').trim().toLowerCase();
  if (!raw) return '';
  const compact = raw.replace(/[\s_.-]+/g, '');
  return PLATFORM_ALIASES[raw] || PLATFORM_ALIASES[compact] || raw;
}

export function isProUser(user) {
  if (!user) return false;
  if (isExpiredUser(user)) return false;
  return [user.plan, user.planSlug, user.subscriptionPlan]
    .map((value) => String(value || '').trim().toLowerCase())
    .some((value) =>
      value === 'pro'
      || value === 'pro plan'
      || value.startsWith('pro ')
      || value.endsWith(' pro')
      || value.includes('pro plan')
    );
}

export function isExpiredUser(user) {
  if (!user || !user.subscriptionExpiresAt) return false;
  const expiresAt = new Date(user.subscriptionExpiresAt).getTime();
  return Number.isFinite(expiresAt) && expiresAt <= Date.now();
}

export function accountLimit(user) {
  if (!user) return FREE_ACCOUNT_LIMIT;
  if (isExpiredUser(user)) return FREE_ACCOUNT_LIMIT;
  const max = Number(user.maxAccounts);
  if (isProUser(user)) {
    return Number.isFinite(max) && max > 0 ? max : 0;
  }
  return Number.isFinite(max) && max > 0 ? max : FREE_ACCOUNT_LIMIT;
}

export function platformAccountCount(accounts, platform) {
  const target = normalizePlatform(platform);
  return (accounts || []).filter((account) => normalizePlatform(account.platform) === target).length;
}

export function canAddAccount(user, accounts, platform) {
  const max = accountLimit(user);
  if (max === 0) return true;
  return platformAccountCount(accounts, platform) < max;
}

function accountCreatedAt(account) {
  const raw = account && account.createdAt;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : Number.MAX_SAFE_INTEGER;
  if (typeof raw === 'string' && raw.trim()) {
    const parsed = Date.parse(raw);
    return Number.isFinite(parsed) ? parsed : Number.MAX_SAFE_INTEGER;
  }
  return Number.MAX_SAFE_INTEGER;
}

export function getLockedAccountIds(user, accounts) {
  const locked = new Set();
  const max = accountLimit(user);
  if (max === 0) return locked;

  const groups = new Map();
  for (const account of accounts || []) {
    if (!account) continue;
    const platform = normalizePlatform(account.platform);
    if (!groups.has(platform)) groups.set(platform, []);
    groups.get(platform).push(account);
  }

  for (const platformAccounts of groups.values()) {
    const ordered = [...platformAccounts].sort((a, b) => {
      const byCreated = accountCreatedAt(a) - accountCreatedAt(b);
      if (byCreated !== 0) return byCreated;
      const aId = String(a.accountId || a.id || '');
      const bId = String(b.accountId || b.id || '');
      return aId.localeCompare(bId);
    });
    ordered.slice(max).forEach((account) => {
      const id = account.accountId || account.id;
      if (id) locked.add(String(id));
    });
  }

  return locked;
}

export function isAccountLocked(user, accounts, accountId) {
  if (!accountId) return false;
  return getLockedAccountIds(user, accounts).has(String(accountId));
}

export function daysRemaining(expiresAt) {
  if (!expiresAt) return null;
  const diff = new Date(expiresAt) - new Date();
  if (diff <= 0) return 0;
  return Math.ceil(diff / (1000 * 60 * 60 * 24));
}
