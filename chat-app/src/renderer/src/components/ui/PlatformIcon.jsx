/* =============================================================
   renderer/components/ui/PlatformIcon.jsx
   Official inline SVG brand marks for the 8 isolated platforms,
   with authentic brand colors and contrasting fills.
============================================================= */

function IconBase({ size = 24, className, children }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

export function TelegramIcon({ size = 24, className }) {
  return (
    <IconBase size={size} className={className}>
      <circle cx="12" cy="12" r="12" fill="#26A5E4" />
      <path
        d="M5.5 11.8l9.7-3.7c.4-.2.8.1.7.6l-1.6 7.7c-.1.5-.7.7-1.1.4l-2.7-2-1.3 1.3c-.2.2-.5.2-.6 0l-.5-1.8-2.6-.9c-.5-.2-.5-.9 0-1.1z"
        fill="#fff"
      />
    </IconBase>
  );
}

export function WhatsAppIcon({ size = 24, className }) {
  return (
    <IconBase size={size} className={className}>
      <circle cx="12" cy="12" r="12" fill="#25D366" />
      <path d="M7.2 16.8l.6-2.2a4.9 4.9 0 1 1 1.6 1.6l-2.2.6z" fill="#fff" />
      <path
        d="M9.5 9.2c.2-.5.4-.5.7-.5h.6c.2 0 .4 0 .5.3l.6 1.4c.1.2 0 .4-.1.5l-.4.5c-.1.1-.1.3 0 .4.3.5.7 1 1.2 1.3.1.1.3.1.4 0l.5-.4c.1-.1.3-.2.5-.1l1.4.6c.3.1.3.3.3.5v.6c0 .3 0 .5-.5.7-.4.1-1.1.1-2.3-.8-1.2-.9-2.1-2.1-2.4-2.6-.3-.5-.4-1.1-.3-1.4z"
        fill="#25D366"
      />
    </IconBase>
  );
}

export function GmailIcon({ size = 24, className }) {
  return (
    <IconBase size={size} className={className}>
      <rect x="2" y="4" width="20" height="16" rx="2" fill="#fff" />
      <path d="M4 6l8 6 8-6" stroke="#EA4335" strokeWidth="2" strokeLinecap="round" />
      <path d="M4 6v12" stroke="#4285F4" strokeWidth="2" />
      <path d="M20 6v12" stroke="#34A853" strokeWidth="2" />
      <path d="M4 18h16" stroke="#FBBC05" strokeWidth="2" />
      <path d="M4 6l8 6 8-6" stroke="#C5221F" strokeWidth="1" opacity=".4" />
    </IconBase>
  );
}

export function FacebookIcon({ size = 24, className }) {
  return (
    <IconBase size={size} className={className}>
      <circle cx="12" cy="12" r="12" fill="#1877F2" />
      <path
        d="M13.3 18v-5.3h1.8l.3-2.1h-2.1v-1.3c0-.6.2-1 1.1-1h1.1V6.4c-.2 0-.9-.1-1.7-.1-1.7 0-2.9 1-2.9 2.9v1.6H9.1v2.1h1.8V18h2.4z"
        fill="#fff"
      />
    </IconBase>
  );
}

export function MessengerIcon({ size = 24, className }) {
  return (
    <IconBase size={size} className={className}>
      <defs>
        <linearGradient id="multix-messenger-gradient" x1="2" y1="22" x2="22" y2="2" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#0099FF" />
          <stop offset="1" stopColor="#A033FF" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="20" height="20" rx="6" fill="url(#multix-messenger-gradient)" />
      <path d="M13 2 L3 14 L9 14 L7 22 L19 10 L12 10 Z" fill="#fff" />
    </IconBase>
  );
}

export function InstagramIcon({ size = 24, className }) {
  const id = 'multix-instagram-gradient';
  return (
    <IconBase size={size} className={className}>
      <defs>
        <linearGradient id={id} x1="0" y1="24" x2="24" y2="0">
          <stop offset="0" stopColor="#F58529" />
          <stop offset="0.5" stopColor="#DD2A7B" />
          <stop offset="1" stopColor="#8134AF" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="20" height="20" rx="6" fill={`url(#${id})`} />
      <circle cx="12" cy="12" r="4" stroke="#fff" strokeWidth="2" fill="none" />
      <circle cx="17" cy="7" r="1.2" fill="#fff" />
    </IconBase>
  );
}

export function TikTokIcon({ size = 24, className }) {
  return (
    <IconBase size={size} className={className}>
      <rect x="2" y="2" width="20" height="20" rx="5" fill="#0F172A" />
      <path d="M13.5 6v7.2a2.3 2.3 0 1 1-2.3-2.3" stroke="#25F4EE" strokeWidth="2" strokeLinecap="round" fill="none" />
      <path d="M13.5 6c.5 1.5 1.8 2.6 3.5 2.8" stroke="#FE2C55" strokeWidth="2" strokeLinecap="round" fill="none" />
      <path d="M13.5 6v7.2a2.3 2.3 0 1 1-2.3-2.3" stroke="#fff" strokeWidth="1.2" strokeLinecap="round" fill="none" opacity=".8" />
    </IconBase>
  );
}

export function DiscordIcon({ size = 24, className }) {
  return (
    <IconBase size={size} className={className}>
      <circle cx="12" cy="12" r="12" fill="#5865F2" />
      <path
        d="M16.2 8.6c-1-.5-2.1-.8-3.2-.9l-.2.4c1 .2 2 .6 2.8 1.1-1.2-.6-2.5-.9-3.9-.9s-2.7.3-3.9.9c.8-.5 1.8-.9 2.8-1.1l-.2-.4c-1.1.1-2.2.4-3.2.9-1.7 2.4-2.2 4.7-1.9 7 .9 1.2 2.2 1.9 3.6 2.2l.4-.7c-.6-.2-1.2-.5-1.7-.9.1.1.3.2.4.2 1.3.6 2.7.9 4.1.9s2.8-.3 4.1-.9c.1 0 .3-.1.4-.2-.5.4-1.1.7-1.7.9l.4.7c1.4-.3 2.7-1 3.6-2.2.4-2.6-.6-4.9-1.9-7z"
        fill="#fff"
      />
    </IconBase>
  );
}

const PLATFORM_ICONS = {
  telegram: TelegramIcon,
  whatsapp: WhatsAppIcon,
  gmail: GmailIcon,
  facebook: FacebookIcon,
  messenger: MessengerIcon,
  instagram: InstagramIcon,
  tiktok: TikTokIcon,
  discord: DiscordIcon,
};

export default function PlatformIcon({ platform, size = 24, className }) {
  const Icon = PLATFORM_ICONS[platform] || TelegramIcon;
  const px = Number(size) || 24;
  return <Icon size={px} className={className} />;
}
