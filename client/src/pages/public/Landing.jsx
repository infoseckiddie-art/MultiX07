import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  Check,
  Chrome,
  CircleDollarSign,
  Gauge,
  Layers,
  LockKeyhole,
  Monitor,
  Rocket,
  ShieldCheck,
  Sparkles,
  UsersRound,
  Zap,
} from 'lucide-react';
import { publicApi } from '../../api/public.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { Badge, Button, Card, Skeleton } from '../../components/ui.jsx';
import {
  TelegramIcon,
  WhatsAppIcon,
  GmailIcon,
  FacebookIcon,
  InstagramIcon,
  TikTokIcon,
  DiscordIcon,
  XIcon,
} from '../../components/BrandIcons.jsx';
import { Modal } from '../../components/Modal.jsx';
import { formatCurrency } from '../../utils/format.js';
import { cn } from '../../utils/cn.js';

const platforms = [
  { name: 'Telegram', icon: TelegramIcon, category: 'Messaging', benefit: 'Separate personal, client & team chats cleanly', accent: '#26A5E4' },
  { name: 'WhatsApp', icon: WhatsAppIcon, category: 'Messaging', benefit: 'Run multiple WhatsApp accounts without crossover', accent: '#25D366' },
  { name: 'Discord', icon: DiscordIcon, category: 'Messaging', benefit: 'Isolate servers, bots and communities per workspace', accent: '#5865F2' },
  { name: 'Facebook', icon: FacebookIcon, category: 'Social', benefit: 'Manage pages and profiles in isolated sessions', accent: '#1877F2' },
  { name: 'Instagram', icon: InstagramIcon, category: 'Social', benefit: 'Switch accounts instantly with clean cookies', accent: '#DD2A7B' },
  { name: 'TikTok', icon: TikTokIcon, category: 'Social', benefit: 'Keep creator and client accounts fully separated', accent: '#FE2C55' },
  { name: 'Gmail', icon: GmailIcon, category: 'Email & Work', benefit: 'Separate work, client and personal inboxes', accent: '#EA4335' },
  { name: 'X / Twitter', icon: XIcon, category: 'Social', benefit: 'Post and monitor accounts without session bleed', accent: '#000000' },
];

const filters = ['All', 'Messaging', 'Social', 'Email & Work'];

const features = [
  {
    icon: Layers,
    title: 'Isolated workspaces',
    body: 'Every profile gets its own cookies, cache and storage. No session bleed, ever.',
    accent: '#4F46E5',
    tag: '01 · Isolation',
    widget: 'isolation',
  },
  {
    icon: Zap,
    title: 'Instant switching',
    body: 'Move between accounts in a click with a lightweight, responsive workspace engine.',
    accent: '#0EA5E9',
    tag: '02 · Speed',
    widget: 'switching',
  },
  {
    icon: ShieldCheck,
    title: 'Security first',
    body: 'Email-code authentication, strict session controls and rate-limited APIs.',
    accent: '#10B981',
    tag: '03 · Security',
    widget: 'security',
  },
  {
    icon: UsersRound,
    title: 'Built for scale',
    body: 'Manage a handful of accounts on Basic or go unlimited with Pro.',
    accent: '#8B5CF6',
    tag: '04 · Scale',
    widget: 'scale',
  },
  {
    icon: Gauge,
    title: 'Low overhead',
    body: 'Careful resource management keeps memory and CPU usage predictable.',
    accent: '#F59E0B',
    tag: '05 · Efficiency',
    widget: 'performance',
  },
  {
    icon: LockKeyhole,
    title: 'Private by design',
    body: 'Your local data stays local. We never read the content of your sessions.',
    accent: '#F43F5E',
    tag: '06 · Privacy',
    widget: 'privacy',
  },
];

export function Landing() {
  const { user } = useAuth();
  const [modal, setModal] = useState(null);
  const [activeFilter, setActiveFilter] = useState('All');
  const [selectedPlatform, setSelectedPlatform] = useState(platforms[0].name);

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

  const latest = releases?.[0];
  const promo = ads?.[0];
  const visiblePlatforms =
    activeFilter === 'All' ? platforms : platforms.filter((p) => p.category === activeFilter);
  const selected = platforms.find((p) => p.name === selectedPlatform) || platforms[0];

  return (
    <div>
      <section className="relative overflow-hidden">
        <div className="pointer-events-none absolute inset-0 -z-10 bg-aurora" />
        <div className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[480px] bg-gradient-to-b from-accent-soft/40 via-transparent to-transparent dark:from-accent-soft/20" />
        <div className="mx-auto w-full max-w-7xl px-4 pb-16 pt-16 sm:px-6 sm:pt-24 lg:px-8">
          <div className="mx-auto max-w-3xl text-center">
            <Badge tone="accent" className="mb-5">
              <Sparkles className="h-3.5 w-3.5" /> Multi-account workspaces for Windows
            </Badge>
            <motion.h1
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
              className="text-balance text-4xl font-extrabold leading-tight tracking-tight text-ink sm:text-5xl lg:text-6xl"
            >
              Browsers are for Browsing,
              <span className="block bg-gradient-to-r from-accent-strong via-accent to-brand bg-clip-text text-transparent dark:from-accent dark:via-secondary dark:to-brand">
                MultiX is for Working.
              </span>
            </motion.h1>
            <p className="mx-auto mt-5 max-w-2xl text-pretty text-base leading-7 text-muted sm:text-lg">
              Run every account in its own isolated workspace. Keep sessions clean, switch faster and
              stop juggling browser profiles.
            </p>
            <p className="mx-auto mt-3 max-w-2xl text-sm leading-6 text-muted/90">
              အကောင့်တစ်ခုချင်းစီအတွက် သီးခြား workspace ဖြင့် အလုပ်လုပ်နိုင်ပြီး session များ မရောထွေးတော့ပါ။
            </p>
            <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
              {user ? (
                <Link to="/app" className="btn-primary w-full sm:w-auto">
                  Open dashboard <ArrowRight className="h-4 w-4" />
                </Link>
              ) : (
                <Link to="/register" className="btn-primary w-full sm:w-auto">
                  Get started free <ArrowRight className="h-4 w-4" />
                </Link>
              )}
              <button type="button" className="btn-outline w-full sm:w-auto" onClick={() => setModal('how')}>
                How it works
              </button>
            </div>
            <div className="mt-8 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs text-muted">
              <span className="inline-flex items-center gap-1.5">
                <Check className="h-3.5 w-3.5 text-success" /> Free Basic plan
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Check className="h-3.5 w-3.5 text-success" /> No card required
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Check className="h-3.5 w-3.5 text-success" /> Windows 10 / 11
              </span>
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
          <div className="mt-10 grid gap-4 sm:grid-cols-3">
            {[
              { icon: Monitor, label: 'Windows 10 / 11', detail: 'Optimised desktop client' },
              { icon: Layers, label: 'Unlimited profiles', detail: 'On the Pro plan' },
              { icon: ShieldCheck, label: 'Session isolation', detail: 'Separate cookies & cache' },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <Card key={item.label} className="flex items-center gap-4">
                  <div className="rounded-xl bg-accent-soft p-3 text-accent-strong dark:text-accent">
                    <Icon className="h-5 w-5" />
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-ink">{item.label}</p>
                    <p className="text-xs text-muted">{item.detail}</p>
                  </div>
                </Card>
              );
            })}
          </div>
        </div>
      </section>

      <section className="mx-auto w-full max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-2xl text-center">
          <Badge tone="accent" className="mb-4">
            <Sparkles className="h-3.5 w-3.5" /> Isolated multi-account support
          </Badge>
          <h2 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl">
            Works with the platforms you use every day
          </h2>
          <p className="mt-3 text-sm leading-6 text-muted">
            Run every account in its own isolated workspace. Keep sessions clean, switch faster and stop
            juggling browser profiles.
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
            const selected = selectedPlatform === platform.name;
            return (
              <button
                key={platform.name}
                type="button"
                onClick={() => setSelectedPlatform(platform.name)}
                aria-pressed={selected}
                className={cn(
                  'group surface-card flex h-full flex-col gap-3 p-5 text-left transition-all duration-300 ease-smooth hover:-translate-y-1 hover:shadow-lift focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent',
                  selected && 'ring-2 ring-accent/40'
                )}
                style={{ boxShadow: selected ? `0 12px 30px -14px ${platform.accent}55` : undefined }}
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
                  <p className="mt-2 text-sm leading-6 text-muted">{platform.benefit}</p>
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

        <div className="mt-8 flex flex-wrap items-center justify-center gap-2 rounded-2xl border border-dashed border-line bg-surface/60 px-4 py-3">
          <span className="text-xs text-muted">More platforms coming:</span>
          {['Slack', 'LinkedIn'].map((name) => (
            <span
              key={name}
              className="rounded-full border border-line bg-elevated px-3 py-1 text-xs text-muted"
            >
              {name}
            </span>
          ))}
        </div>
      </section>


      <section className="relative mx-auto w-full max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(900px_400px_at_50%_0%,rgb(var(--accent)/0.08),transparent_70%)]" />
        <div className="max-w-2xl">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent-strong dark:text-accent">
            Why MultiX
          </p>
          <h2 className="mt-2 text-3xl font-bold tracking-tight text-ink">
            Everything you need to stay in flow
          </h2>
          <p className="mt-3 text-sm leading-6 text-muted">
            Purpose-built for social media managers, support teams and anyone who lives in more than
            one account.
          </p>
        </div>
        <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {features.map((feature, index) => {
            const Icon = feature.icon;
            return (
              <motion.div
                key={feature.title}
                initial={{ opacity: 0, y: 12 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: '-40px' }}
                transition={{ duration: 0.45, delay: index * 0.04, ease: [0.16, 1, 0.3, 1] }}
                className="h-full"
              >
                <div
                  className="group relative flex h-full flex-col justify-between overflow-hidden rounded-2xl border bg-gradient-to-br from-surface to-[var(--card-accent)] p-6 transition-all duration-300 ease-smooth hover:-translate-y-1.5 hover:shadow-lift dark:from-elevated dark:to-[var(--card-accent)]"
                  style={{
                    '--card-accent': `${feature.accent}18`,
                    borderColor: `${feature.accent}33`,
                  }}
                >
                  <div className="absolute inset-0 opacity-0 transition-opacity duration-300 group-hover:opacity-100">
                    <div
                      className="absolute -right-10 -top-10 h-32 w-32 rounded-full blur-2xl"
                      style={{ backgroundColor: `${feature.accent}22` }}
                    />
                  </div>
                  <div className="dark:hidden absolute inset-0 rounded-2xl" />
                  <div className="relative z-10 flex items-start justify-between">
                    <span
                      className="inline-flex h-12 w-12 items-center justify-center rounded-2xl text-white shadow-soft transition-transform duration-300 ease-smooth group-hover:scale-105"
                      style={{
                        background: `linear-gradient(135deg, ${feature.accent}, ${feature.accent}cc)`,
                        boxShadow: `0 8px 20px -8px ${feature.accent}66`,
                      }}
                    >
                      <Icon className="h-6 w-6" />
                    </span>
                    <span
                      className="rounded-full border px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider"
                      style={{
                        borderColor: `${feature.accent}44`,
                        color: feature.accent,
                        backgroundColor: `${feature.accent}14`,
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
                    {feature.widget === 'isolation' && (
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
                    {feature.widget === 'switching' && (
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
                    {feature.widget === 'security' && (
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-success/30 bg-success/10 px-2.5 py-1 text-xs font-semibold text-success">
                        <ShieldCheck className="h-3.5 w-3.5" /> Encrypted
                      </span>
                    )}
                    {feature.widget === 'scale' && (
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-violet-300/40 bg-violet-100/60 px-2.5 py-1 text-xs font-semibold text-violet-700 dark:border-violet-400/30 dark:bg-violet-500/10 dark:text-violet-300">
                        Unlimited Pro
                      </span>
                    )}
                    {feature.widget === 'performance' && (
                      <div className="flex items-center gap-2">
                        <div className="h-2 flex-1 overflow-hidden rounded-full bg-elevated">
                          <div className="h-full w-3/4 rounded-full bg-amber-500" />
                        </div>
                        <span className="text-xs text-muted">Efficient</span>
                      </div>
                    )}
                    {feature.widget === 'privacy' && (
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


      <section id="pricing" className="border-y border-line bg-surface/50 py-16">
        <div className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent-strong dark:text-accent">
              Pricing
            </p>
            <h2 className="mt-2 text-3xl font-bold tracking-tight text-ink">Simple, honest plans</h2>
            <p className="mt-3 text-sm leading-6 text-muted">
              Start free. Upgrade when your workspace grows. Prices are managed from the admin
              portal and update instantly.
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

      <section className="mx-auto w-full max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="grid gap-6 lg:grid-cols-2">
          <Card className="flex flex-col justify-between bg-gradient-to-br from-accent-soft to-surface">
            <div>
              <Rocket className="h-7 w-7 text-accent-strong dark:text-accent" />
              <h2 className="mt-4 text-2xl font-bold text-ink">Ready when you are</h2>
              <p className="mt-2 text-sm leading-6 text-muted">
                Create a free account, copy your invitation code and be ready for the desktop client.
              </p>
            </div>
            <div className="mt-6 flex flex-wrap gap-2">
              <Link to={user ? '/app' : '/register'} className="btn-primary">
                {user ? 'Go to dashboard' : 'Create free account'}
              </Link>
              <button type="button" className="btn-outline" onClick={() => setModal('start')}>
                What you get
              </button>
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

      <Modal open={modal === 'start'} onClose={() => setModal(null)} title="What you get with Basic">
        <div className="space-y-3 text-sm text-muted">
          <p>Basic is free forever and includes:</p>
          <ul className="space-y-2">
            {['Up to 3 connected accounts', 'Isolated workspaces', 'Session security controls', 'Release notifications'].map(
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

      <Modal open={modal === 'how'} onClose={() => setModal(null)} title="How MultiX works">
        <ol className="space-y-4 text-sm text-muted">
          {[
            'Create your account with an email code.',
            'Copy your unique invitation code from the dashboard.',
            'Install the Windows client and paste the code.',
            'Open a workspace per account and switch instantly.',
          ].map((step, index) => (
            <li key={step} className="flex gap-3">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent-soft text-xs font-bold text-accent-strong dark:text-accent">
                {index + 1}
              </span>
              <span className="pt-1">{step}</span>
            </li>
          ))}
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
