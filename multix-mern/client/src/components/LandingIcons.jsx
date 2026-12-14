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
  Download,
  KeyRound,
  User,
} from 'lucide-react';
import {
  platformIconMap,
  platformIcons,
  iconCategories,
  getPlatformIcon,
  getPlatformIconMeta,
  GlobeIcon,
} from './BrandIcons.jsx';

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
  download: Download,
  key: KeyRound,
  user: User,
};

export function getLandingIcon(key) {
  if (!key) return GlobeIcon;
  const k = String(key).toLowerCase();
  if (platformIconMap[k]) return platformIconMap[k];
  if (lucideMap[k]) return lucideMap[k];
  return GlobeIcon;
}

export {
  platformIconMap as brandMap,
  platformIcons,
  iconCategories,
  getPlatformIcon,
  getPlatformIconMeta,
  lucideMap,
};
