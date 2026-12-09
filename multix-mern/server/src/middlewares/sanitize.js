const FORBIDDEN_KEY = /^\$|\./;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function clean(value, seen = new WeakSet()) {
  if (value === null || typeof value !== 'object') return value;
  if (seen.has(value)) return undefined;
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => clean(item, seen)).filter((item) => item !== undefined);
  }

  const out = {};
  for (const [key, item] of Object.entries(value)) {
    if (FORBIDDEN_KEY.test(key) || FORBIDDEN_KEYS.has(key)) continue;
    out[key] = clean(item, seen);
  }
  return out;
}

export function sanitizeValue(value) {
  return clean(value);
}

export function noSqlSanitize(req, _res, next) {
  if (req.body && typeof req.body === 'object') {
    req.body = sanitizeValue(req.body);
  }
  if (req.params && typeof req.params === 'object') {
    req.params = sanitizeValue(req.params);
  }
  if (req.query && typeof req.query === 'object') {
    const safeQuery = sanitizeValue(req.query);
    try {
      Object.defineProperty(req, 'query', {
        value: safeQuery,
        writable: true,
        configurable: true,
        enumerable: true,
      });
    } catch {
      req.safeQuery = safeQuery;
    }
  }
  next();
}

export default noSqlSanitize;
