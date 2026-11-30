import {
  Layers,
  Zap,
  ShieldCheck,
  UsersRound,
  Gauge,
  LockKeyhole,
  Monitor,
  Rocket,
  Sparkles,
  Check,
  Chrome,
  CircleDollarSign,
  ArrowRight,
  Slack,
  Linkedin,
  Download,
  KeyRound,
  User,
} from 'lucide-react';
import {
  TelegramIcon,
  WhatsAppIcon,
  GmailIcon,
  FacebookIcon,
  InstagramIcon,
  TikTokIcon,
  DiscordIcon,
  XIcon,
} from './BrandIcons.jsx';

const brandMap = {
  telegram: TelegramIcon,
  whatsapp: WhatsAppIcon,
  gmail: GmailIcon,
  facebook: FacebookIcon,
  instagram: InstagramIcon,
  tiktok: TikTokIcon,
  discord: DiscordIcon,
  x: XIcon,
  twitter: XIcon,
};

const lucideMap = {
  layers: Layers,
  zap: Zap,
  'shield-check': ShieldCheck,
  'users-round': UsersRound,
  gauge: Gauge,
  'lock-keyhole': LockKeyhole,
  monitor: Monitor,
  rocket: Rocket,
  sparkles: Sparkles,
  check: Check,
  chrome: Chrome,
  'circle-dollar-sign': CircleDollarSign,
  'arrow-right': ArrowRight,
  slack: Slack,
  linkedin: Linkedin,
  download: Download,
  key: KeyRound,
  user: User,
};

export function getLandingIcon(key) {
  if (!key) return Sparkles;
  const k = String(key).toLowerCase();
  if (brandMap[k]) return brandMap[k];
  if (lucideMap[k]) return lucideMap[k];
  return Sparkles;
}

export { brandMap, lucideMap };
