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
  const max = Number(user.maxAccounts);
  return Number.isFinite(max) ? max : FREE_ACCOUNT_LIMIT;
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

export function daysRemaining(expiresAt) {
  if (!expiresAt) return null;
  const diff = new Date(expiresAt) - new Date();
  if (diff <= 0) return 0;
  return Math.ceil(diff / (1000 * 60 * 60 * 24));
}
