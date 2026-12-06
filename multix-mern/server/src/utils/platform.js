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

export function inferPlatform({ platform, platformUrl = '', partitionName = '' } = {}) {
  const explicit = normalizePlatform(platform);
  if (explicit) return explicit;

  const source = `${platformUrl} ${partitionName}`.toLowerCase();
  if (source.includes('telegram')) return 'telegram';
  if (source.includes('whatsapp')) return 'whatsapp';
  if (source.includes('mail.google') || source.includes('gmail')) return 'gmail';
  if (source.includes('messenger')) return 'messenger';
  if (source.includes('facebook')) return 'facebook';
  if (source.includes('instagram')) return 'instagram';
  if (source.includes('tiktok')) return 'tiktok';
  if (source.includes('discord')) return 'discord';
  return 'telegram';
}

export function effectivePlatform(account = {}) {
  return inferPlatform(account);
}
