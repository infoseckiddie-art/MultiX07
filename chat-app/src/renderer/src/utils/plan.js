/* =============================================================
   renderer/utils/plan.js
   Plan enforcement helpers sourced from the backend user profile.
============================================================= */

export const FREE_ACCOUNT_LIMIT = 3;

export function isProUser(user) {
  return Boolean(user && (user.planSlug === 'pro' || user.subscriptionPlan === 'Pro'));
}

export function isExpiredUser(user) {
  if (!user || !user.subscriptionExpiresAt) return false;
  return new Date(user.subscriptionExpiresAt).getTime() <= Date.now();
}

export function accountLimit(user) {
  if (!user) return FREE_ACCOUNT_LIMIT;
  const max = Number(user.maxAccounts);
  return Number.isFinite(max) ? max : FREE_ACCOUNT_LIMIT;
}

export function canAddAccount(user, currentCount) {
  const max = accountLimit(user);
  return max === 0 || currentCount < max;
}

export function daysRemaining(expiresAt) {
  if (!expiresAt) return null;
  const diff = new Date(expiresAt) - new Date();
  if (diff <= 0) return 0;
  return Math.ceil(diff / (1000 * 60 * 60 * 24));
}
