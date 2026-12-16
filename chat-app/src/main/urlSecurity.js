/* =============================================================
   main/urlSecurity.js
   Shared URL security helpers.

   HTTPS is always allowed. Plain HTTP is allowed only for loopback
   hosts (localhost / 127.0.0.1 / ::1) so local-dev `.deb` builds can
   reach a local backend, while non-loopback HTTP is always rejected.
============================================================= */

// `new URL('http://[::1]:5000').hostname` keeps the IPv6 brackets, so strip
// them before comparing. Trims are ignored; this is a host-only check.
function isLoopbackHost(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  return host === 'localhost' || host === '127.0.0.1' || host === '::1';
}

// Normalize trailing slashes so relative endpoint joining never doubles them.
function normalizeBaseUrl(value) {
  return String(value || '').trim().replace(/\/+$/, '');
}

// True when a URL is safe to contact: HTTPS anywhere, or HTTP on loopback only.
function isSecureOrLoopbackUrl(value) {
  try {
    const url = new URL(String(value || ''));
    if (url.protocol === 'https:') return true;
    return url.protocol === 'http:' && isLoopbackHost(url.hostname);
  } catch {
    return false;
  }
}

// Google hosts Gmail requires for in-app reload, sign-in and its cross-domain
// session checks. Exact hosts only; `www.google.com` is trusted solely for its
// `/accounts` auth paths. Non-HTTPS schemes are never accepted.
const GMAIL_GOOGLE_HOSTS = new Set([
  'mail.google.com',
  'accounts.google.com',
  'myaccount.google.com',
  'ogs.google.com',
  'contacts.google.com',
  'accounts.youtube.com',
]);

function isGmailGoogleUrl(value) {
  try {
    const url = new URL(String(value || ''));
    if (url.protocol !== 'https:') return false;
    const host = url.hostname.toLowerCase();
    if (GMAIL_GOOGLE_HOSTS.has(host)) return true;
    if (host === 'www.google.com') return /^\/accounts(?:\/|$)/i.test(url.pathname);
    return false;
  } catch {
    return false;
  }
}

// Normalize and validate a base URL, throwing a descriptive error when the
// transport is plaintext HTTP to a non-loopback host.
function requireSecureHttpUrl(value, name) {
  const raw = normalizeBaseUrl(value);
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`${name} must be a valid URL`);
  }
  if (url.protocol === 'https:') return raw;
  if (url.protocol === 'http:' && isLoopbackHost(url.hostname)) return raw;
  throw new Error(`${name} must use https:// (http:// is allowed only for localhost/127.0.0.1)`);
}

module.exports = {
  isLoopbackHost,
  normalizeBaseUrl,
  isSecureOrLoopbackUrl,
  isGmailGoogleUrl,
  requireSecureHttpUrl,
};
