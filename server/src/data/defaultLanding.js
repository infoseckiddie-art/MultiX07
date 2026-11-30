export const defaultLanding = {
  key: 'default',
  sectionOrder: ['hero', 'platforms', 'features', 'os', 'pricing', 'comingSoon', 'cta'],
  hero: {
    visible: true,
    eyebrow: '',
    headline: 'Browsers are for Browsing,',
    headlineAccent: 'MultiX is for Working.',
    subheadline:
      'Run every account in its own isolated workspace. Keep sessions clean, switch faster and stop juggling browser profiles.',
    primaryCtaLabel: 'Get started free',
    primaryCtaLink: '/register',
    secondaryCtaLabel: 'How it works',
    secondaryCtaLink: '/',
    trustBadges: [
      { label: 'Free Basic plan', iconKey: 'check', visible: true },
      { label: 'No card required', iconKey: 'check', visible: true },
      { label: 'Windows 10 / 11', iconKey: 'check', visible: true },
    ],
    previewTabs: [
      { platformKey: 'telegram', accountLabel: 'Telegram · Work Account', statusText: 'Active', visible: true },
    ],
  },
  howItWorks: {
    visible: true,
    title: 'How MultiX works',
    subtitle: '',
    steps: [
      { stepNumber: 1, title: 'Create account', description: 'Create your account with an email code.', iconKey: 'user', accent: 'indigo', visible: true },
      { stepNumber: 2, title: 'Copy invitation code', description: 'Copy your unique invitation code from the dashboard.', iconKey: 'key', accent: 'sky', visible: true },
      { stepNumber: 3, title: 'Install client', description: 'Install the Windows client and paste the code.', iconKey: 'download', accent: 'emerald', visible: true },
      { stepNumber: 4, title: 'Open workspaces', description: 'Open a workspace per account and switch instantly.', iconKey: 'rocket', accent: 'violet', visible: true },
    ],
  },
  platformsSection: {
    visible: true,
    eyebrow: 'Isolated multi-account support',
    title: 'Works with the platforms you use every day',
    subtitle:
      'Run every account in its own isolated workspace. Keep sessions clean, switch faster and stop juggling browser profiles.',
    items: [
      { name: 'Telegram', category: 'messaging', iconKey: 'telegram', badge: '', description: 'Separate personal, client & team chats cleanly', accentColor: '#26A5E4', visible: true, sortOrder: 1 },
      { name: 'WhatsApp', category: 'messaging', iconKey: 'whatsapp', badge: '', description: 'Run multiple WhatsApp accounts without crossover', accentColor: '#25D366', visible: true, sortOrder: 2 },
      { name: 'Discord', category: 'messaging', iconKey: 'discord', badge: '', description: 'Isolate servers, bots and communities per workspace', accentColor: '#5865F2', visible: true, sortOrder: 3 },
      { name: 'Facebook', category: 'social', iconKey: 'facebook', badge: '', description: 'Manage pages and profiles in isolated sessions', accentColor: '#1877F2', visible: true, sortOrder: 4 },
      { name: 'Instagram', category: 'social', iconKey: 'instagram', badge: '', description: 'Switch accounts instantly with clean cookies', accentColor: '#DD2A7B', visible: true, sortOrder: 5 },
      { name: 'TikTok', category: 'social', iconKey: 'tiktok', badge: '', description: 'Keep creator and client accounts fully separated', accentColor: '#FE2C55', visible: true, sortOrder: 6 },
      { name: 'Gmail', category: 'email_work', iconKey: 'gmail', badge: '', description: 'Separate work, client and personal inboxes', accentColor: '#EA4335', visible: true, sortOrder: 7 },
      { name: 'X / Twitter', category: 'social', iconKey: 'x', badge: '', description: 'Post and monitor accounts without session bleed', accentColor: '#000000', visible: true, sortOrder: 8 },
    ],
  },
  featuresSection: {
    visible: true,
    eyebrow: 'Why MultiX',
    title: 'Everything you need to stay in flow',
    subtitle:
      'Purpose-built for social media managers, support teams and anyone who lives in more than one account.',
    items: [
      { title: 'Isolated workspaces', description: 'Every profile gets its own cookies, cache and storage. No session bleed, ever.', tag: '01 · Isolation', iconKey: 'layers', accent: 'indigo', widgetType: 'isolation', visible: true, sortOrder: 1 },
      { title: 'Instant switching', description: 'Move between accounts in a click with a lightweight, responsive workspace engine.', tag: '02 · Speed', iconKey: 'zap', accent: 'sky', widgetType: 'switching', visible: true, sortOrder: 2 },
      { title: 'Security first', description: 'Email-code authentication, strict session controls and rate-limited APIs.', tag: '03 · Security', iconKey: 'shield-check', accent: 'emerald', widgetType: 'security', visible: true, sortOrder: 3 },
      { title: 'Built for scale', description: 'Manage a handful of accounts on Basic or go unlimited with Pro.', tag: '04 · Scale', iconKey: 'users-round', accent: 'violet', widgetType: 'scale', visible: true, sortOrder: 4 },
      { title: 'Low overhead', description: 'Careful resource management keeps memory and CPU usage predictable.', tag: '05 · Efficiency', iconKey: 'gauge', accent: 'amber', widgetType: 'performance', visible: true, sortOrder: 5 },
      { title: 'Private by design', description: 'Your local data stays local. We never read the content of your sessions.', tag: '06 · Privacy', iconKey: 'lock-keyhole', accent: 'rose', widgetType: 'privacy', visible: true, sortOrder: 6 },
    ],
  },
  osSection: {
    visible: true,
    eyebrow: '',
    title: '',
    subtitle: '',
    items: [
      { name: 'Windows 10 / 11', statusLabel: 'Optimised desktop client', description: '', iconKey: 'monitor', accent: 'indigo', visible: true, sortOrder: 1 },
      { name: 'Unlimited profiles', statusLabel: 'On the Pro plan', description: '', iconKey: 'layers', accent: 'sky', visible: true, sortOrder: 2 },
      { name: 'Session isolation', statusLabel: 'Separate cookies & cache', description: '', iconKey: 'shield-check', accent: 'emerald', visible: true, sortOrder: 3 },
    ],
  },
  pricingSection: {
    visible: true,
    eyebrow: 'Pricing',
    title: 'Simple, honest plans',
    subtitle:
      'Start free. Upgrade when your workspace grows. Prices are managed from the admin portal and update instantly.',
  },
  comingSoonSection: {
    visible: true,
    eyebrow: '',
    title: '',
    subtitle: '',
    note: 'More platforms coming:',
    items: [
      { name: 'Slack', iconKey: 'slack', category: 'Messaging', visible: true, sortOrder: 1 },
      { name: 'LinkedIn', iconKey: 'linkedin', category: 'Social', visible: true, sortOrder: 2 },
    ],
  },
  ctaSection: {
    visible: true,
    eyebrow: '',
    title: 'Ready when you are',
    subtitle: 'Create a free account, copy your invitation code and be ready for the desktop client.',
    primaryButtonLabel: 'Create free account',
    primaryButtonLink: '/register',
    secondaryButtonLabel: 'What you get',
    secondaryButtonLink: '/',
  },
};

export default defaultLanding;
