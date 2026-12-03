const UNIT_MS = { s: 1000, m: 60000, h: 3600000, d: 86400000 };

export function parseDuration(value, fallbackMs = 7 * UNIT_MS.d) {
  if (typeof value === 'number') return value;
  const match = /^(\d+)\s*([smhd])$/i.exec(String(value || '').trim());
  if (!match) return fallbackMs;
  return Number(match[1]) * UNIT_MS[match[2].toLowerCase()];
}
