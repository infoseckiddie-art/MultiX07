import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  Download,  Check,
  Chrome,
  CircleDollarSign,
  Gauge,
  Layers,
  Loader2,
  LockKeyhole,
  Rocket,
  ShieldCheck,
  Sparkles,
  UsersRound,
  Zap,
} from 'lucide-react';
import { publicApi } from '../../api/public.js';
import { resolveApiUrl } from '../../api/client.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { Badge, Button, Card, Skeleton } from '../../components/ui.jsx';
import { getLandingIcon } from '../../components/LandingIcons.jsx';
import { LinuxIcon, MacIcon, WindowsIcon } from '../../components/OsIcons.jsx';
import { TelegramIcon } from '../../components/BrandIcons.jsx';
import { Modal } from '../../components/Modal.jsx';
import { formatCurrency } from '../../utils/format.js';
import { cn } from '../../utils/cn.js';

const categoryLabel = { messaging: 'Messaging', social: 'Social', email_work: 'Email & Work', other: 'Other' };
const filters = ['All', 'Messaging', 'Social', 'Email & Work'];

const accentHex = {
  indigo: '#4F46E5',
  sky: '#0EA5E9',
  emerald: '#10B981',
  violet: '#8B5CF6',
  amber: '#F59E0B',
  rose: '#F43F5E',
};

const OS_DOWNLOADS = [
  { key: 'windows', label: 'Windows', extension: '.msi', Icon: WindowsIcon },
  { key: 'linux', label: 'Linux', extension: '.deb', Icon: LinuxIcon },
  { key: 'macos', label: 'macOS', extension: '.dmg', Icon: MacIcon },
];

function detectVisitorOs() {
  if (typeof navigator === 'undefined') return null;
  const platform =
    navigator.userAgentData?.platform || navigator.platform || navigator.userAgent || '';
  const value = String(platform).toLowerCase();
  if (value.includes('win')) return 'windows';
  if (value.includes('mac') || value.includes('darwin') || value.includes('iphone') || value.includes('ipad')) {
    return 'macos';
  }
  if (value.includes('linux') || value.includes('ubuntu') || value.includes('x11')) return 'linux';
  return null;
}

function installerExtension(release, fallback) {
  if (!release?.installerType) return fallback;
  const type = String(release.installerType);
  return `.${type === 'appimage' ? 'AppImage' : type}`;
}

export function Landing() {
  const { user } = useAuth();
  const [modal, setModal] = useState(null);
  const [activeFilter, setActiveFilter] = useState('All');
  const [selectedPlatform, setSelectedPlatform] = useState(null);
  const [detectedOs] = useState(detectVisitorOs);
  const [downloadingOs, setDownloadingOs] = useState(null);

  const handleDownloadStart = (key) => {
    setDownloadingOs(key);
    window.setTimeout(() => {
      setDownloadingOs((current) => (current === key ? null : current));
    }, 1600);
  };

  const { data: plans, isLoading: plansLoading } = useQuery({
    queryKey: ['public', 'plans'],
    queryFn: async () => (await publicApi.plans()).data.data,
  });
  const { data: releases } = useQuery({
    queryKey: ['public', 'releases'],
    queryFn: async () => (await publicApi.releases()).data.data,
  });
  const { data: ads } = useQuery({
    queryKey: ['public', 'ads'],
    queryFn: async () => (await publicApi.activeAds()).data.data,
  });
  const { data: landing, isLoading: landingLoading } = useQuery({
    queryKey: ['landing'],
    queryFn: async () => (await publicApi.landing()).data.data,
  });

  const latest = releases?.[0];
  const releasesByPlatform = landing?.releases || {};
  const promo = ads?.[0];

  const hero = landing?.hero || {};
  const platformsSection = landing?.platformsSection || {};
  const featuresSection = landing?.featuresSection || {};
  const osSection = landing?.osSection || {};
  const pricingSection = landing?.pricingSection || {};
  const comingSoonSection = landing?.comingSoonSection || {};
  const ctaSection = landing?.ctaSection || {};
  const howItWorks = landing?.howItWorks || {};

  const platforms = (platformsSection.items || []).map((p) => ({
    ...p,
    icon: getLandingIcon(p.iconKey),
    category: categoryLabel[p.category] || p.category,
    accent: p.accentColor,
  }));

  const selectedPlatformName = selectedPlatform || platforms[0]?.name;
  const selected = platforms.find((p) => p.name === selectedPlatformName) || platforms[0];

  const visiblePlatforms =
    activeFilter === 'All' ? platforms : platforms.filter((p) => p.category === activeFilter);

  const features = (featuresSection.items || []).map((f) => ({
    ...f,
    icon: getLandingIcon(f.iconKey),
    accent: accentHex[f.accent] || f.accent,
    body: f.description,
  }));

  const osItems = osSection.items || [];
  const comingSoon = comingSoonSection.items || [];

  if (landingLoading) {
    return (
      <div className="mx-auto w-full max-w-7xl px-4 py-16">
        <Skeleton className="h-10 w-1/2" />
        <Skeleton className="mt-4 h-6 w-2/3" />
      </div>
    );
  }

  const sectionOrder = landing?.sectionOrder || ['hero', 'platforms', 'features', 'os', 'pricing', 'comingSoon', 'cta'];

  const renderSection = (key) => {
    switch (key) {
      case 'hero':
        if (hero.visible === false) return null;
        return (
          <section key="hero" className="relative overflow-hidden">
            <div className="pointer-events-none absolute inset-0 -z-10 bg-aurora" />
            <div className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[480px] bg-gradient-to-b from-accent-soft/40 via-transparent to-transparent dark:from-accent-soft/20" />
            <div className="mx-auto w-full max-w-7xl px-4 pb-16 pt-16 sm:px-6 sm:pt-24 lg:px-8">
              <div className="mx-auto max-w-3xl text-center">
                {hero.eyebrow ? (
                  <Badge tone="accent" className="mb-5 max-w-full text-center">
                    <Sparkles className="h-3.5 w-3.5 shrink-0" />
                    <span className="text-balance">{hero.eyebrow}</span>
                  </Badge>
                ) : (
                  <Badge tone="accent" className="mb-5 max-w-full text-center">
                    <Sparkles className="h-3.5 w-3.5 shrink-0" />
                    <span className="text-balance">
                      Multi-account workspaces for Windows, Linux &amp; macOS
                    </span>
                  </Badge>
                )}
                <motion.h1
                  initial={{ opacity: 0, y: 16 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
                  className="text-balance text-4xl font-extrabold leading-tight tracking-tight text-ink sm:text-5xl lg:text-6xl"
                >
                  {hero.headline}
                  <span className="block bg-gradient-to-r from-accent-strong via-accent to-brand bg-clip-text text-transparent dark:from-accent dark:via-secondary dark:to-brand">
                    {hero.headlineAccent}
                  </span>
                </motion.h1>
                <p className="mx-auto mt-5 max-w-2xl text-pretty text-base leading-7 text-muted sm:text-lg">
                  {hero.subheadline}
                </p>
                {hero.trustBadges?.length ? (
                  <div className="mt-8 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs text-muted">
                    {(hero.trustBadges || []).filter((b) => b.visible !== false).map((b) => {
                      const Icon = getLandingIcon(b.iconKey);
                      return (
                        <span key={b._id} className="inline-flex items-center gap-1.5">
                          <Icon className="h-3.5 w-3.5 text-success" /> {b.label}
                        </span>
                      );
                    })}
                  </div>
                ) : null}
                <div className="mt-10">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-muted">
                    Download for desktop
                  </p>
                  <div className="mt-3 grid gap-3 sm:grid-cols-3">
                    {OS_DOWNLOADS.map(({ key, label, extension, Icon }, index) => {
                      const release = releasesByPlatform[key];
                      const available = Boolean(release?.downloadAvailable && release?.downloadUrl);
                      const primary = detectedOs === key;
                      const downloading = downloadingOs === key;
                      const content = (
                        <>
                          <span className="os-download__inner">
                            <span className="os-download__icon">
                              <Icon className="h-5 w-5" />
                            </span>
                            <span className="os-download__text text-left">
                              <span className="os-download__label text-sm font-semibold">{label}</span>
                              <span className="os-download__meta mt-0.5 block text-xs">
                                {available
                                  ? `${installerExtension(release, extension)}${
                                      release.version ? ` · v${release.version}` : ''
                                    }`
                                  : 'Coming Soon'}
                              </span>
                            </span>
                            {available ? (
                              downloading ? (
                                <Loader2 className="os-download__arrow h-4 w-4 shrink-0 animate-spin" />
                              ) : (
                                <Download className="os-download__arrow h-4 w-4 shrink-0" />
                              )
                            ) : null}
                          </span>
                          {primary && available ? (
                            <span className="os-download__badge">Recommended</span>
                          ) : null}
                        </>
                      );

                      return available ? (
                        <a
                          key={key}
                          href={resolveApiUrl(release.downloadUrl)}
                          download
                          onClick={() => handleDownloadStart(key)}
                          style={{ animationDelay: `${index * 70}ms` }}
                          className={cn(
                            'os-download',
                            `os-download--${key}`,
                            primary && 'os-download--primary'
                          )}
                        >
                          {content}
                        </a>
                      ) : (
                        <button
                          key={key}
                          type="button"
                          disabled
                          aria-disabled="true"
                          style={{ animationDelay: `${index * 70}ms` }}
                          className={cn(
                            'os-download os-download--disabled',
                            `os-download--${key}`
                          )}
                        >
                          {content}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
                  {user ? (
                    <Link to="/app" className="btn-primary w-full sm:w-auto">
                      {hero.primaryCtaLabel || 'Open dashboard'} <ArrowRight className="h-4 w-4" />
                    </Link>
                  ) : (
                    <Link to={hero.primaryCtaLink || '/register'} className="btn-primary w-full sm:w-auto">
                      {hero.primaryCtaLabel || 'Get started free'} <ArrowRight className="h-4 w-4" />
                    </Link>
                  )}
                  {hero.secondaryCtaLabel ? (
                    <button type="button" className="btn-outline w-full sm:w-auto" onClick={() => setModal('how')}>
                      {hero.secondaryCtaLabel}
                    </button>
                  ) : null}
                </div>
              </div>

              <div className="mt-14">
                <div className="mx-auto max-w-4xl overflow-hidden rounded-3xl border border-line bg-surface shadow-lift ring-1 ring-white/40 dark:ring-white/5">
                  <div className="flex items-center gap-2 border-b border-line bg-elevated/60 px-4 py-3">
                    <span className="h-3 w-3 rounded-full bg-danger/70" />
                    <span className="h-3 w-3 rounded-full bg-warning/70" />
                    <span className="h-3 w-3 rounded-full bg-success/70" />
                    <span className="ml-3 text-xs font-medium text-muted">MultiX Workspace · Telegram</span>
                    <span className="ml-auto rounded-full border border-line bg-surface px-2 py-0.5 text-[10px] font-semibold text-muted">
                      Isolated
                    </span>
                  </div>
                  <div className="grid gap-0 sm:grid-cols-[220px_1fr]">
                    <aside className="border-b border-line bg-elevated/40 p-4 sm:border-b-0 sm:border-r">
                      <p className="mb-3 text-[10px] font-semibold uppercase tracking-[0.2em] text-muted">Accounts</p>
                      <div className="space-y-2">
                        {['Work Account', 'Client Support', 'Personal'].map((label, index) => (
                          <div
                            key={label}
                            className={cn(
                              'flex items-center gap-2 rounded-xl px-3 py-2 text-sm',
                              index === 0
                                ? 'bg-accent text-white shadow-brand dark:text-slate-950'
                                : 'text-ink hover:bg-surface'
                            )}
                          >
                            <span
                              className={cn(
                                'h-2 w-2 rounded-full',
                                index === 0 ? 'bg-white' : 'bg-success'
                              )}
                            />
                            {label}
                          </div>
                        ))}
                      </div>
                      <div className="mt-6 rounded-xl border border-line bg-surface p-3">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-muted">Switching</p>
                        <div className="mt-2 flex gap-1.5">
                          {['⌘', '1', '⌘', '2'].map((key, i) => (
                            <kbd
                              key={i}
                              className="rounded-md border border-line bg-elevated px-1.5 py-0.5 text-[10px] font-semibold text-ink"
                            >
                              {key}
                            </kbd>
                          ))}
                        </div>
                      </div>
                    </aside>
                    <div className="bg-surface p-5">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <TelegramIcon className="h-6 w-6" />
                          <span className="text-sm font-semibold text-ink">Telegram · Work Account</span>
                        </div>
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-success/30 bg-success/10 px-2 py-0.5 text-[10px] font-semibold text-success">
                          <span className="h-1.5 w-1.5 rounded-full bg-success" /> Active
                        </span>
                      </div>
                      <div className="mt-4 grid gap-3 sm:grid-cols-2">
                        {['Inbox', 'Saved messages', 'Channel updates', 'Draft replies'].map((item) => (
                          <div
                            key={item}
                            className="rounded-xl border border-line bg-elevated/50 px-3 py-3 text-sm text-ink"
                          >
                            {item}
                          </div>
                        ))}
                      </div>
                      <div className="mt-4 flex flex-wrap gap-2">
                        {['Zero cookie crossover', '1-click switch', 'Local only'].map((chip) => (
                          <span
                            key={chip}
                            className="rounded-full border border-accent/20 bg-accent-soft px-2.5 py-1 text-[10px] font-semibold text-accent-strong dark:text-accent"
                          >
                            {chip}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>
        );
      case 'platforms':
        if (platformsSection.visible === false) return null;
        return (
          <section key="platforms" className="mx-auto w-full max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
            <div className="mx-auto max-w-2xl text-center">
              <Badge tone="accent" className="mb-4">
                <Sparkles className="h-3.5 w-3.5" /> {platformsSection.eyebrow || 'Isolated multi-account support'}
              </Badge>
              <h2 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl">
                {platformsSection.title || 'Works with the platforms you use every day'}
              </h2>
              <p className="mt-3 text-sm leading-6 text-muted">
                {platformsSection.subtitle}
              </p>
            </div>

            <div className="mt-8 flex flex-wrap items-center justify-center gap-2">
              {filters.map((filter) => {
                const active = activeFilter === filter;
                return (
                  <button
                    key={filter}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setActiveFilter(filter)}
                    className={cn(
                      'rounded-full border px-4 py-1.5 text-xs font-semibold transition-all duration-300 ease-smooth',
                      active
                        ? 'border-accent/40 bg-accent-soft text-accent-strong dark:text-accent'
                        : 'border-line bg-surface text-muted hover:bg-surface-hover hover:text-ink'
                    )}
                  >
                    {filter}
                  </button>
                );
              })}
            </div>

            <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {visiblePlatforms.map((platform) => {
                const Icon = platform.icon;
                const isSelected = selectedPlatformName === platform.name;
                return (
                  <button
                    key={platform._id || platform.name}
                    type="button"
                    onClick={() => setSelectedPlatform(platform.name)}
                    aria-pressed={isSelected}
                    className={cn(
                      'group surface-card flex h-full flex-col gap-3 p-5 text-left transition-all duration-300 ease-smooth hover:-translate-y-1 hover:shadow-lift focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent',
                      isSelected && 'ring-2 ring-accent/40'
                    )}
                    style={{ boxShadow: isSelected ? `0 12px 30px -14px ${platform.accent}55` : undefined }}
                  >
                    <div className="flex items-center justify-between">
                      <span
                        className="inline-flex h-12 w-12 items-center justify-center rounded-2xl p-2 shadow-sm"
                        style={{ backgroundColor: `${platform.accent}18` }}
                      >
                        <Icon className="h-8 w-8" />
                      </span>
                      <span className="rounded-full border border-line bg-elevated px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-muted">
                        {platform.category}
                      </span>
                    </div>
                    <div>
                      <h3 className="text-base font-semibold text-ink">{platform.name}</h3>
                      <p className="mt-1 text-xs font-medium text-accent-strong dark:text-accent">
                        Multi-Session
                      </p>
                      <p className="mt-2 text-sm leading-6 text-muted">{platform.description || platform.benefit}</p>
                    </div>
                  </button>
                );
              })}

              <Card className="flex flex-col justify-between bg-gradient-to-br from-accent-soft to-surface">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent-strong dark:text-accent">
                    MultiX Hub
                  </p>
                  <h3 className="mt-2 text-xl font-bold text-ink">
                    {selected?.name || 'Select a platform'}
                  </h3>
                  <p className="mt-2 text-sm leading-6 text-muted">
                    {selected
                      ? `Open isolated ${selected.name} workspaces with zero cookie crossover.`
                      : 'Click any platform card to preview its isolated workspace.'}
                  </p>
                </div>
                <div className="mt-4 space-y-2">
                  {['Work Account', 'Client Support', 'Personal'].map((label, index) => (
                    <div
                      key={label}
                      className="flex items-center justify-between rounded-xl border border-line bg-surface px-3 py-2 text-sm"
                    >
                      <span className="text-ink">{label}</span>
                      <span className="inline-flex items-center gap-1.5 text-xs text-success">
                        <span className="h-2 w-2 rounded-full bg-success" />
                        {index === 0 ? 'Active' : 'Ready'}
                      </span>
                    </div>
                  ))}
                </div>
                <p className="mt-3 text-xs text-muted">Zero cookie crossover • 1-click switch</p>
              </Card>
            </div>

            {comingSoon.length ? (
              <div className="mt-8 flex flex-wrap items-center justify-center gap-2 rounded-2xl border border-dashed border-line bg-surface/60 px-4 py-3">
                <span className="text-xs text-muted">{comingSoonSection.note || 'More platforms coming:'}</span>
                {comingSoon.map((c) => (
                  <span
                    key={c._id || c.name}
                    className="rounded-full border border-line bg-elevated px-3 py-1 text-xs text-muted"
                  >
                    {c.name}
                  </span>
                ))}
              </div>
            ) : null}
          </section>
        );
      case 'features':
        if (featuresSection.visible === false) return null;
        return (
          <section key="features" className="relative mx-auto w-full max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
            <div className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(900px_400px_at_50%_0%,rgb(var(--accent)/0.08),transparent_70%)]" />
            <div className="max-w-2xl">
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent-strong dark:text-accent">
                {featuresSection.eyebrow || 'Why MultiX'}
              </p>
              <h2 className="mt-2 text-3xl font-bold tracking-tight text-ink">
                {featuresSection.title || 'Everything you need to stay in flow'}
              </h2>
              <p className="mt-3 text-sm leading-6 text-muted">
                {featuresSection.subtitle}
              </p>
            </div>
            <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {features.map((feature, index) => {
                const Icon = feature.icon;
                const accent = feature.accent;
                return (
                  <motion.div
                    key={feature._id || feature.title}
                    initial={{ opacity: 0, y: 12 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ once: true, margin: '-40px' }}
                    transition={{ duration: 0.45, delay: index * 0.04, ease: [0.16, 1, 0.3, 1] }}
                    className="h-full"
                  >
                    <div
                      className="group relative flex h-full flex-col justify-between overflow-hidden rounded-2xl border bg-gradient-to-br from-surface to-[var(--card-accent)] p-6 transition-all duration-300 ease-smooth hover:-translate-y-1.5 hover:shadow-lift dark:from-elevated dark:to-[var(--card-accent)]"
                      style={{
                        '--card-accent': `${accent}18`,
                        borderColor: `${accent}33`,
                      }}
                    >
                      <div className="absolute inset-0 opacity-0 transition-opacity duration-300 group-hover:opacity-100">
                        <div
                          className="absolute -right-10 -top-10 h-32 w-32 rounded-full blur-2xl"
                          style={{ backgroundColor: `${accent}22` }}
                        />
                      </div>
                      <div className="relative z-10 flex items-start justify-between">
                        <span
                          className="inline-flex h-12 w-12 items-center justify-center rounded-2xl text-white shadow-soft transition-transform duration-300 ease-smooth group-hover:scale-105"
                          style={{
                            background: `linear-gradient(135deg, ${accent}, ${accent}cc)`,
                            boxShadow: `0 8px 20px -8px ${accent}66`,
                          }}
                        >
                          <Icon className="h-6 w-6" />
                        </span>
                        <span
                          className="rounded-full border px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider"
                          style={{
                            borderColor: `${accent}44`,
                            color: accent,
                            backgroundColor: `${accent}14`,
                          }}
                        >
                          {feature.tag}
                        </span>
                      </div>
                      <div className="relative z-10 mt-5">
                        <h3 className="text-base font-semibold text-ink">{feature.title}</h3>
                        <p className="mt-1.5 text-sm leading-6 text-muted">{feature.body}</p>
                      </div>
                      <div className="relative z-10 mt-5 border-t border-line/60 pt-4">
                        {feature.widgetType === 'isolation' && (
                          <div className="flex flex-wrap gap-2">
                            {['Work', 'Client A', 'Personal'].map((label) => (
                              <span
                                key={label}
                                className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface/80 px-2.5 py-1 text-xs text-ink"
                              >
                                <span className="h-1.5 w-1.5 rounded-full bg-success" />
                                {label}
                              </span>
                            ))}
                          </div>
                        )}
                        {feature.widgetType === 'switching' && (
                          <div className="flex gap-2">
                            {['⌘', '1', '⌘', '2'].map((key, i) => (
                              <kbd
                                key={i}
                                className="rounded-lg border border-line bg-surface px-2 py-1 text-xs font-semibold text-ink shadow-sm"
                              >
                                {key}
                              </kbd>
                            ))}
                          </div>
                        )}
                        {feature.widgetType === 'security' && (
                          <span className="inline-flex items-center gap-1.5 rounded-full border border-success/30 bg-success/10 px-2.5 py-1 text-xs font-semibold text-success">
                            <ShieldCheck className="h-3.5 w-3.5" /> Encrypted
                          </span>
                        )}
                        {feature.widgetType === 'scale' && (
                          <span className="inline-flex items-center gap-1.5 rounded-full border border-violet-300/40 bg-violet-100/60 px-2.5 py-1 text-xs font-semibold text-violet-700 dark:border-violet-400/30 dark:bg-violet-500/10 dark:text-violet-300">
                            Unlimited Pro
                          </span>
                        )}
                        {feature.widgetType === 'performance' && (
                          <div className="flex items-center gap-2">
                            <div className="h-2 flex-1 overflow-hidden rounded-full bg-elevated">
                              <div className="h-full w-3/4 rounded-full bg-amber-500" />
                            </div>
                            <span className="text-xs text-muted">Efficient</span>
                          </div>
                        )}
                        {feature.widgetType === 'privacy' && (
                          <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-300/40 bg-rose-100/60 px-2.5 py-1 text-xs font-semibold text-rose-700 dark:border-rose-400/30 dark:bg-rose-500/10 dark:text-rose-300">
                            <LockKeyhole className="h-3.5 w-3.5" /> Local only
                          </span>
                        )}
                      </div>
                    </div>
                  </motion.div>
                );
              })}
            </div>
          </section>
        );
      case 'os':
        if (osSection.visible === false) return null;
        if (!osItems.length) return null;
        return (
          <section key="os" className="mx-auto w-full max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
            <div className="grid gap-4 sm:grid-cols-3">
              {osItems.filter((i) => i.visible !== false).map((item) => {
                const Icon = getLandingIcon(item.iconKey);
                const accent = accentHex[item.accent] || '#4F46E5';
                return (
                  <Card key={item._id || item.name} className="flex items-center gap-4">
                    <div className="rounded-xl bg-accent-soft p-3 text-accent-strong dark:text-accent" style={{ color: accent }}>
                      <Icon className="h-5 w-5" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-ink">{item.name}</p>
                      <p className="text-xs text-muted">{item.statusLabel}</p>
                    </div>
                  </Card>
                );
              })}
            </div>
          </section>
        );
      case 'pricing':
        if (pricingSection.visible === false) return null;
        return (
          <section key="pricing" id="pricing" className="border-y border-line bg-surface/50 py-16">
            <div className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8">
              <div className="mx-auto max-w-2xl text-center">
                <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent-strong dark:text-accent">
                  {pricingSection.eyebrow || 'Pricing'}
                </p>
                <h2 className="mt-2 text-3xl font-bold tracking-tight text-ink">{pricingSection.title || 'Simple, honest plans'}</h2>
                <p className="mt-3 text-sm leading-6 text-muted">
                  {pricingSection.subtitle}
                </p>
              </div>
              <div className="mx-auto mt-10 grid max-w-4xl gap-5 md:grid-cols-2">
                {plansLoading
                  ? [0, 1].map((item) => (
                      <Card key={item}>
                        <Skeleton className="h-6 w-24" />
                        <Skeleton className="mt-4 h-10 w-40" />
                        <Skeleton className="mt-6 h-24" />
                      </Card>
                    ))
                  : (plans || []).map((plan) => (
                      <Card
                        key={plan.slug}
                        className={cn(
                          'relative flex h-full flex-col',
                          plan.isFeatured && 'border-accent/50 shadow-lift ring-1 ring-accent/20'
                        )}
                      >
                        {plan.badgeText ? (
                          <span className="absolute right-5 top-5 rounded-full bg-accent px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-white dark:text-slate-950">
                            {plan.badgeText}
                          </span>
                        ) : null}
                        <h3 className="text-lg font-semibold text-ink">{plan.title}</h3>
                        <p className="mt-1 text-sm text-muted">{plan.subtitle}</p>
                        <p className="mt-5 text-4xl font-extrabold tracking-tight text-ink">
                          {formatCurrency(plan.amount, plan.currency)}
                          <span className="ml-1 text-sm font-medium text-muted">/ {plan.period}</span>
                        </p>
                        <ul className="mt-6 flex-1 space-y-3">
                          {(plan.features || []).map((feature) => (
                            <li key={feature} className="flex items-start gap-2 text-sm text-muted">
                              <Check className="mt-0.5 h-4 w-4 shrink-0 text-success" />
                              {feature}
                            </li>
                          ))}
                        </ul>
                        <Link
                          to={user ? '/app/subscription' : '/register'}
                          className={cn('mt-6 w-full', plan.isFeatured ? 'btn-primary' : 'btn-outline')}
                        >
                          {plan.buttonText || 'Choose plan'}
                        </Link>
                      </Card>
                    ))}
              </div>
            </div>
          </section>
        );
      case 'comingSoon':
        if (comingSoonSection.visible === false) return null;
        return null;
      case 'cta':
        if (ctaSection.visible === false) return null;
        return (
          <section key="cta" className="mx-auto w-full max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
            <div className="grid gap-6 lg:grid-cols-2">
              <Card className="flex flex-col justify-between bg-gradient-to-br from-accent-soft to-surface">
                <div>
                  <Rocket className="h-7 w-7 text-accent-strong dark:text-accent" />
                  <h2 className="mt-4 text-2xl font-bold text-ink">{ctaSection.title || 'Ready when you are'}</h2>
                  <p className="mt-2 text-sm leading-6 text-muted">
                    {ctaSection.subtitle}
                  </p>
                </div>
                <div className="mt-6 flex flex-wrap gap-2">
                  <Link to={user ? '/app' : (ctaSection.primaryButtonLink || '/register')} className="btn-primary">
                    {ctaSection.primaryButtonLabel || (user ? 'Go to dashboard' : 'Create free account')}
                  </Link>
                  {ctaSection.secondaryButtonLabel ? (
                    <button type="button" className="btn-outline" onClick={() => setModal('start')}>
                      {ctaSection.secondaryButtonLabel}
                    </button>
                  ) : null}
                </div>
              </Card>
              <Card variant="elevated">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-muted">Latest release</p>
                    <h2 className="mt-1 text-2xl font-bold text-ink">
                      {latest ? `v${latest.version}` : 'Coming soon'}
                    </h2>
                    <p className="mt-1 text-sm text-muted">
                      {latest?.summary || 'Release notes will appear here once published.'}
                    </p>
                  </div>
                  <Badge tone={latest?.downloadAvailable ? 'success' : 'accent'}>
                    {latest?.downloadAvailable ? 'Download ready' : 'Notify me'}
                  </Badge>
                </div>
                <div className="mt-6 flex flex-wrap gap-2">
                  {latest?.downloadUrl ? (
                    <a href={resolveApiUrl(latest.downloadUrl)} className="btn-primary">
                      <Download className="h-4 w-4" /> Download for Desktop
                    </a>
                  ) : null}
                  <Link to="/releases" className="btn-outline">
                    Release notes
                  </Link>
                  <Link to="/download" className="btn-ghost">
                    Download status <ArrowRight className="h-4 w-4" />
                  </Link>
                </div>
              </Card>
            </div>
          </section>
        );
      default:
        return null;
    }
  };

  return (
    <div>
      {sectionOrder.map((k) => renderSection(k))}
      {promo ? (
        <section className="mx-auto w-full max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
          <Card className="flex flex-col items-start justify-between gap-4 border-accent/30 bg-accent-soft/60 sm:flex-row sm:items-center">
            <div>
              <Badge tone="accent">Promotion</Badge>
              <h2 className="mt-2 text-xl font-bold text-ink">{promo.title}</h2>
              <p className="mt-1 text-sm text-muted">{promo.description}</p>
            </div>
            {promo.contactLink ? (
              <a href={promo.contactLink} target="_blank" rel="noreferrer" className="btn-primary">
                Contact us <ArrowRight className="h-4 w-4" />
              </a>
            ) : null}
          </Card>
        </section>
      ) : null}

      <Modal open={modal === 'start'} onClose={() => setModal(null)} title="What you get with Basic">
        <div className="space-y-3 text-sm text-muted">
          <p>Basic is free forever and includes:</p>
          <ul className="space-y-2">
            {['Up to 3 accounts per platform', 'Isolated workspaces', 'Session security controls', 'Release notifications'].map(
              (item) => (
                <li key={item} className="flex items-center gap-2">
                  <Check className="h-4 w-4 text-success" /> {item}
                </li>
              )
            )}
          </ul>
        </div>
        <div className="mt-6 flex justify-end">
          <Link to={user ? '/app' : '/register'} className="btn-primary" onClick={() => setModal(null)}>
            {user ? 'Open dashboard' : 'Create account'}
          </Link>
        </div>
      </Modal>

      <Modal open={modal === 'how'} onClose={() => setModal(null)} title={howItWorks.title || 'How MultiX works'}>
        <ol className="space-y-4 text-sm text-muted">
          {(howItWorks.steps || []).filter((s) => s.visible !== false).map((step, index) => (
            <li key={step._id || step.title} className="flex gap-3">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent-soft text-xs font-bold text-accent-strong dark:text-accent">
                {step.stepNumber || index + 1}
              </span>
              <span className="pt-1">{step.description}</span>
            </li>
          ))}
          {!(howItWorks.steps || []).length && (
            <li className="pt-1">Create your account with an email code.</li>
          )}
        </ol>
        <div className="mt-6 flex justify-end">
          <Link to="/docs" className="btn-primary" onClick={() => setModal(null)}>
            Read the docs
          </Link>
        </div>
      </Modal>
    </div>
  );
}
