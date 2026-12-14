import { useId } from 'react';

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

function Tile({ color, rx = 6, children }) {
  return (
    <>
      <rect x="2" y="2" width="20" height="20" rx={rx} fill={color} />
      {children}
    </>
  );
}

function Glyph({ children, size = 11, fill = '#fff' }) {
  return (
    <text
      x="12"
      y="12.5"
      textAnchor="middle"
      dominantBaseline="central"
      fontSize={size}
      fontWeight="700"
      fill={fill}
      fontFamily="system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"
    >
      {children}
    </text>
  );
}

function makeLetterIcon(color, letter, { fill = '#fff', fontSize = 11, rx = 6 } = {}) {
  function GeneratedIcon({ size = 24, className }) {
    return (
      <IconBase size={size} className={className}>
        <Tile color={color} rx={rx}>
          <Glyph fill={fill} size={fontSize}>
            {letter}
          </Glyph>
        </Tile>
      </IconBase>
    );
  }
  return GeneratedIcon;
}

/* ------------------------------------------------------------------ */
/* Messaging & chat                                                    */
/* ------------------------------------------------------------------ */

export function MessengerIcon({ size = 24, className }) {
  const id = useId();
  return (
    <IconBase size={size} className={className}>
      <defs>
        <linearGradient id={id} x1="0" y1="24" x2="24" y2="0">
          <stop offset="0" stopColor="#006AFF" />
          <stop offset="0.55" stopColor="#0084FF" />
          <stop offset="1" stopColor="#A033FF" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="20" height="20" rx="6" fill={`url(#${id})`} />
      <path
        d="M12 5.2c-3.85 0-6.8 2.72-6.8 6.3 0 2.02.86 3.78 2.3 4.98v2.42l2.24-1.26c.7.18 1.44.28 2.26.28 3.85 0 6.8-2.72 6.8-6.4S15.85 5.2 12 5.2z"
        fill="#fff"
      />
      <path d="M13.2 7.5l-3.5 4.7h1.95l-.75 3.15 3.55-4.75h-2z" fill="#0084FF" />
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

export function WhatsAppBusinessIcon({ size = 24, className }) {
  return (
    <IconBase size={size} className={className}>
      <circle cx="12" cy="12" r="12" fill="#25D366" />
      <path d="M7.2 16.8l.6-2.2a4.9 4.9 0 1 1 1.6 1.6l-2.2.6z" fill="#fff" />
      <path d="M9.5 11.6h5 M9.5 13.7h3.4" stroke="#25D366" strokeWidth="1.3" strokeLinecap="round" />
      <path
        d="M9.5 9.2c.2-.5.4-.5.7-.5h.6c.2 0 .4 0 .5.3l.6 1.4c.1.2 0 .4-.1.5l-.4.5c-.1.1-.1.3 0 .4.3.5.7 1 1.2 1.3.1.1.3.1.4 0l.5-.4c.1-.1.3-.2.5-.1l1.4.6c.3.1.3.3.3.5v.6c0 .3 0 .5-.5.7-.4.1-1.1.1-2.3-.8-1.2-.9-2.1-2.1-2.4-2.6-.3-.5-.4-1.1-.3-1.4z"
        fill="#25D366"
      />
    </IconBase>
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

export function ViberIcon({ size = 24, className }) {
  return (
    <IconBase size={size} className={className}>
      <Tile color="#7360F2">
        <path
          d="M9.2 6.6c.35-.12.72.02.92.32l1.35 1.55c.22.25.24.6.08.88l-.62.98c-.13.2-.12.46.03.65.5.68 1.1 1.28 1.78 1.78.19.15.45.16.65.03l.98-.62c.28-.16.63-.14.88.08l1.55 1.35c.3.2.44.57.32.92-.42 1.2-1.55 2-2.82 2-3.9 0-7.06-3.16-7.06-7.06 0-1.27.8-2.4 2-2.82z"
          fill="#fff"
        />
      </Tile>
    </IconBase>
  );
}

export const LineIcon = makeLetterIcon('#06C755', 'LINE', { fontSize: 6.5 });

export function WeChatIcon({ size = 24, className }) {
  return (
    <IconBase size={size} className={className}>
      <Tile color="#07C160">
        <path
          d="M10 7.2c-3 0-5.4 1.9-5.4 4.3 0 1.3.72 2.47 1.86 3.27l-.46 1.62 1.9-.96c.64.17 1.32.27 2.1.27 3 0 5.4-1.9 5.4-4.2S13 7.2 10 7.2z"
          fill="#fff"
        />
        <path
          d="M14.8 10.6c-2.5 0-4.5 1.6-4.5 3.6 0 1.1.6 2.08 1.55 2.75l-.38 1.35 1.58-.8c.53.14 1.1.22 1.75.22 2.5 0 4.5-1.58 4.5-3.52s-2-3.6-4.5-3.6z"
          fill="#fff"
           opacity="0.85"
        />
        <circle cx="8.4" cy="10.6" r="0.8" fill="#07C160" />
        <circle cx="11.6" cy="10.6" r="0.8" fill="#07C160" />
        <circle cx="13.6" cy="13.7" r="0.65" fill="#07C160" />
        <circle cx="16" cy="13.7" r="0.65" fill="#07C160" />
      </Tile>
    </IconBase>
  );
}

export function SignalIcon({ size = 24, className }) {
  return (
    <IconBase size={size} className={className}>
      <Tile color="#3A76F0">
        <path
          d="M12 5.2c-3.8 0-6.8 2.7-6.8 6.1 0 1.9.9 3.6 2.4 4.8v2.4l2.2-1.22c.7.17 1.44.27 2.2.27 3.8 0 6.8-2.7 6.8-6.1S15.8 5.2 12 5.2z"
          fill="#fff"
        />
        <path d="M9 11.8h6 M9 14h4" stroke="#3A76F0" strokeWidth="1.3" strokeLinecap="round" />
      </Tile>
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

export function SlackIcon({ size = 24, className }) {
  return (
    <IconBase size={size} className={className}>
      <rect x="2" y="2" width="20" height="20" rx="6" fill="#fff" />
      <rect x="10.1" y="4.5" width="3.3" height="6.2" rx="1.65" fill="#36C5F0" />
      <rect x="13.4" y="10.1" width="6.2" height="3.3" rx="1.65" fill="#2EB67D" />
      <rect x="10.6" y="13.4" width="3.3" height="6.2" rx="1.65" fill="#ECB22E" />
      <rect x="4.5" y="10.6" width="6.2" height="3.3" rx="1.65" fill="#E01E5A" />
    </IconBase>
  );
}

export function TeamsIcon({ size = 24, className }) {
  return (
    <IconBase size={size} className={className}>
      <Tile color="#6264A7">
        <circle cx="16.4" cy="8.2" r="1.9" fill="#fff" opacity="0.85" />
        <circle cx="18.6" cy="11.2" r="1.3" fill="#fff" opacity="0.7" />
        <path d="M6.4 8.2h7v2.4h-2.3v5.2H8.7v-5.2H6.4z" fill="#fff" />
        <path d="M14.6 10.4h4.6v5.3c0 1-.8 1.8-1.8 1.8h-2.8z" fill="#fff" opacity="0.8" />
      </Tile>
    </IconBase>
  );
}

export function ZaloIcon({ size = 24, className }) {
  return (
    <IconBase size={size} className={className}>
      <Tile color="#0068FF">
        <path
          d="M12 5.4c-3.8 0-6.9 2.6-6.9 5.9 0 1.9 1 3.5 2.5 4.6v2.7l2.5-1.35c.6.12 1.3.2 1.9.2 3.8 0 6.9-2.6 6.9-5.9S15.8 5.4 12 5.4z"
          fill="#fff"
        />
        <path d="M9.2 9.4h5.6l-5.6 4.2h5.6" stroke="#0068FF" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" fill="none" />
      </Tile>
    </IconBase>
  );
}

export function KakaoTalkIcon({ size = 24, className }) {
  return (
    <IconBase size={size} className={className}>
      <Tile color="#FEE500">
        <path
          d="M12 6.2c-3.3 0-6 2-6 4.6 0 1.55.9 2.94 2.3 3.86l-.6 2.14 2.3-1.2c.63.15 1.3.24 2 .24 3.3 0 6-2 6-4.6s-2.7-4.6-6-4.6z"
          fill="#3C1E1E"
        />
        <circle cx="9.4" cy="10.7" r="0.7" fill="#FEE500" />
        <circle cx="12" cy="10.7" r="0.7" fill="#FEE500" />
        <circle cx="14.6" cy="10.7" r="0.7" fill="#FEE500" />
      </Tile>
    </IconBase>
  );
}

export const SkypeIcon = makeLetterIcon('#00AFF0', 'S', { fontSize: 12 });
export const IMOIcon = makeLetterIcon('#1FA2FF', 'imo', { fontSize: 7 });

export function GoogleChatIcon({ size = 24, className }) {
  return (
    <IconBase size={size} className={className}>
      <Tile color="#00AC47">
        <path
          d="M6 7.5h12c.55 0 1 .45 1 1v6c0 .55-.45 1-1 1h-6.5L8 18v-2.5H6c-.55 0-1-.45-1-1v-6c0-.55.45-1 1-1z"
          fill="#fff"
        />
        <circle cx="9" cy="11.5" r="0.9" fill="#00AC47" />
        <circle cx="12" cy="11.5" r="0.9" fill="#00AC47" />
        <circle cx="15" cy="11.5" r="0.9" fill="#00AC47" />
      </Tile>
    </IconBase>
  );
}

export function ElementIcon({ size = 24, className }) {
  return (
    <IconBase size={size} className={className}>
      <Tile color="#0DBD8B">
        <circle cx="9.3" cy="9.3" r="1.9" fill="#fff" />
        <circle cx="14.7" cy="9.3" r="1.9" fill="#fff" opacity="0.85" />
        <circle cx="9.3" cy="14.7" r="1.9" fill="#fff" opacity="0.85" />
        <circle cx="14.7" cy="14.7" r="1.9" fill="#fff" />
      </Tile>
    </IconBase>
  );
}

export function MattermostIcon({ size = 24, className }) {
  return (
    <IconBase size={size} className={className}>
      <Tile color="#1C58D9">
        <circle cx="9" cy="9" r="2.2" fill="#fff" />
        <circle cx="15" cy="9" r="2.2" fill="#fff" opacity="0.85" />
        <circle cx="9" cy="15" r="2.2" fill="#fff" opacity="0.85" />
        <circle cx="15" cy="15" r="2.2" fill="#fff" />
      </Tile>
    </IconBase>
  );
}

export function RocketChatIcon({ size = 24, className }) {
  return (
    <IconBase size={size} className={className}>
      <Tile color="#F5455C">
        <path
          d="M14.8 6.3c-1.3-.7-2.8-1-4.3-.8-.7.1-1.4.3-2 .6-.4.2-.6.6-.5 1l.5 1.8c-1.4 1-2.3 2.4-2.4 3.9 0 .5.1 1 .3 1.5l-1 2.3c-.1.3.2.6.5.5l2.4-.7c.9.5 1.9.7 3 .7 3.6 0 6.5-2.3 6.5-5.2 0-2.3-1.7-4.3-4-5.1z"
          fill="#fff"
        />
        <circle cx="10" cy="12" r="0.9" fill="#F5455C" />
        <path d="M15.3 7l3.2-1.8-1.4 3.2z" fill="#fff" />
      </Tile>
    </IconBase>
  );
}

/* ------------------------------------------------------------------ */
/* Social media & content                                              */
/* ------------------------------------------------------------------ */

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

export function InstagramIcon({ size = 24, className }) {
  const id = useId();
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

export function XIcon({ size = 24, className }) {
  return (
    <IconBase size={size} className={className}>
      <rect x="2" y="2" width="20" height="20" rx="5" fill="#000" />
      <path d="M7 7l10 10M17 7L7 17" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" />
    </IconBase>
  );
}

export function TikTokIcon({ size = 24, className }) {
  return (
    <IconBase size={size} className={className}>
      <rect x="2" y="2" width="20" height="20" rx="5" fill="#000" />
      <path d="M13.5 6v7.2a2.3 2.3 0 1 1-2.3-2.3" stroke="#25F4EE" strokeWidth="2" strokeLinecap="round" fill="none" />
      <path d="M13.5 6c.5 1.5 1.8 2.6 3.5 2.8" stroke="#FE2C55" strokeWidth="2" strokeLinecap="round" fill="none" />
      <path d="M13.5 6v7.2a2.3 2.3 0 1 1-2.3-2.3" stroke="#fff" strokeWidth="1.2" strokeLinecap="round" fill="none" opacity=".8" />
    </IconBase>
  );
}

export function YouTubeIcon({ size = 24, className }) {
  return (
    <IconBase size={size} className={className}>
      <rect x="2" y="2" width="20" height="20" rx="6" fill="#FF0000" />
      <path d="M10 8.4l5.2 3.6-5.2 3.6z" fill="#fff" />
    </IconBase>
  );
}

export const LinkedInIcon = makeLetterIcon('#0A66C2', 'in', { fontSize: 9 });
export const ThreadsIcon = makeLetterIcon('#000000', '@', { fontSize: 12 });

export function SnapchatIcon({ size = 24, className }) {
  return (
    <IconBase size={size} className={className}>
      <Tile color="#FFFC00">
        <path
          d="M12 5c-2.2 0-3.6 1.7-3.6 3.9v.7c-.6.2-1.2.1-1.6-.1-.4-.2-.8.2-.5.6.4.5 1.1 1 1.6 1.2-.3.9-1 1.7-1.9 2-.3.1-.2.5.1.6.5.2 1 .2 1.3.1.2.7.7 1.3 1.4 1.7.3.2.2.6-.1.7-.4.1-.8.1-1 .3-.2.2.1.5.5.6.7.1 1.4.1 1.8.3.5.2 1.2.8 2 .8s1.5-.6 2-.8c.4-.2 1.1-.2 1.8-.3.4-.1.7-.4.5-.6-.2-.2-.6-.2-1-.3-.3-.1-.4-.5-.1-.7.7-.4 1.2-1 1.4-1.7.3.1.8.1 1.3-.1.3-.1.4-.5.1-.6-.9-.3-1.6-1.1-1.9-2 .5-.2 1.2-.7 1.6-1.2.3-.4-.1-.8-.5-.6-.4.2-1 .3-1.6.1v-.7C15.6 6.7 14.2 5 12 5z"
          fill="#111"
        />
      </Tile>
    </IconBase>
  );
}

export const PinterestIcon = makeLetterIcon('#E60023', 'P', { fontSize: 12 });

export function RedditIcon({ size = 24, className }) {
  return (
    <IconBase size={size} className={className}>
      <Tile color="#FF4500">
        <circle cx="12" cy="13" r="4.6" fill="#fff" />
        <circle cx="10.2" cy="12.6" r="1" fill="#FF4500" />
        <circle cx="13.8" cy="12.6" r="1" fill="#FF4500" />
        <path d="M10.2 14.8c1.1.8 2.5.8 3.6 0" stroke="#FF4500" strokeWidth="0.9" strokeLinecap="round" fill="none" />
        <path d="M12 8.4l.8-2.6 2.3.6" stroke="#fff" strokeWidth="0.9" strokeLinecap="round" fill="none" />
        <circle cx="15.3" cy="6.4" r="0.9" fill="#fff" />
        <circle cx="7.4" cy="11.2" r="1.2" fill="#fff" />
        <circle cx="16.6" cy="11.2" r="1.2" fill="#fff" />
      </Tile>
    </IconBase>
  );
}

export function TwitchIcon({ size = 24, className }) {
  return (
    <IconBase size={size} className={className}>
      <Tile color="#9146FF">
        <path d="M7 5.5h11v7.7l-3.2 3.2h-2.6l-2 2H8.6v-2H6.5V7.2z" fill="#fff" />
        <path d="M10.4 8.2h1.7v4.4h-1.7zM13.6 8.2h1.7v4.4h-1.7z" fill="#9146FF" />
      </Tile>
    </IconBase>
  );
}

export function BlueskyIcon({ size = 24, className }) {
  return (
    <IconBase size={size} className={className}>
      <Tile color="#0085FF">
        <path
          d="M12 10.6c-1.4-2.4-3.4-4.5-5-4.5-1.5 0-2 1.2-1.4 2.9.5 1.4 1.8 2.4 3.1 2.8-1.2.2-2.5.9-2.5 2.1 0 1.3 1.4 2 2.6 1.6 1.2-.4 2.2-1.3 3.2-2.7 1 1.4 2 2.3 3.2 2.7 1.2.4 2.6-.3 2.6-1.6 0-1.2-1.3-1.9-2.5-2.1 1.3-.4 2.6-1.4 3.1-2.8.6-1.7.1-2.9-1.4-2.9-1.6 0-3.6 2.1-5 4.5z"
          fill="#fff"
        />
      </Tile>
    </IconBase>
  );
}

export const MastodonIcon = makeLetterIcon('#6364FF', 'm', { fontSize: 12 });
export const TumblrIcon = makeLetterIcon('#35465C', 't', { fontSize: 12 });
export const QuoraIcon = makeLetterIcon('#B92B27', 'Q', { fontSize: 12 });
export const VKIcon = makeLetterIcon('#0077FF', 'VK', { fontSize: 9 });

export function MediumIcon({ size = 24, className }) {
  return (
    <IconBase size={size} className={className}>
      <Tile color="#000000">
        <ellipse cx="8.6" cy="12" rx="3.1" ry="3.9" fill="#fff" />
        <ellipse cx="14.7" cy="12" rx="1.5" ry="3.6" fill="#fff" opacity="0.9" />
        <ellipse cx="18.3" cy="12" rx="0.8" ry="3.3" fill="#fff" opacity="0.8" />
      </Tile>
    </IconBase>
  );
}

export function DouyinIcon({ size = 24, className }) {
  return (
    <IconBase size={size} className={className}>
      <rect x="2" y="2" width="20" height="20" rx="5" fill="#000" />
      <path d="M13.5 6v7.2a2.3 2.3 0 1 1-2.3-2.3" stroke="#25F4EE" strokeWidth="2" strokeLinecap="round" fill="none" />
      <path d="M13.5 6c.5 1.5 1.8 2.6 3.5 2.8" stroke="#FE2C55" strokeWidth="2" strokeLinecap="round" fill="none" />
      <path d="M13.5 6v7.2a2.3 2.3 0 1 1-2.3-2.3" stroke="#fff" strokeWidth="1.2" strokeLinecap="round" fill="none" opacity=".8" />
    </IconBase>
  );
}

export const XiaohongshuIcon = makeLetterIcon('#FF2442', 'RED', { fontSize: 7.5 });

export function WeiboIcon({ size = 24, className }) {
  return (
    <IconBase size={size} className={className}>
      <Tile color="#E6162D">
        <path
          d="M6.4 13.2c0-2.3 2.3-4.4 4.7-4.9 2.1-.4 3.7.4 3.4 2-.1.6-.5 1.2-1 1.7 1.1-.2 2 .2 1.8 1.1-.3 1.6-2.4 3-4.4 3.2-2 .2-4.5-1-4.5-3.1z"
          fill="#fff"
        />
        <circle cx="10.2" cy="13.1" r="1.7" fill="#E6162D" />
        <circle cx="10.7" cy="13.1" r="0.7" fill="#fff" />
        <path d="M15.4 6.8c1.8-.4 3.4.7 3.7 2.4" stroke="#fff" strokeWidth="1" strokeLinecap="round" fill="none" />
      </Tile>
    </IconBase>
  );
}

export function BilibiliIcon({ size = 24, className }) {
  return (
    <IconBase size={size} className={className}>
      <Tile color="#00A1D6">
        <rect x="5.2" y="9" width="13.6" height="8.4" rx="2.4" fill="#fff" />
        <path d="M8 5.8l2.6 2.4M16 5.8l-2.6 2.4" stroke="#fff" strokeWidth="1.3" strokeLinecap="round" />
        <path d="M9.4 12.2v1.8M14.6 12.2v1.8" stroke="#00A1D6" strokeWidth="1.4" strokeLinecap="round" />
      </Tile>
    </IconBase>
  );
}

/* ------------------------------------------------------------------ */
/* Email, e-commerce, support & business                               */
/* ------------------------------------------------------------------ */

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

export function OutlookIcon({ size = 24, className }) {
  return (
    <IconBase size={size} className={className}>
      <Tile color="#0078D4">
        <rect x="11" y="7" width="8" height="10" rx="1.4" fill="#fff" opacity="0.9" />
        <path d="M11 8l4 3 4-3" stroke="#0078D4" strokeWidth="1" fill="none" />
        <circle cx="8" cy="12" r="3.4" fill="#fff" />
        <circle cx="8" cy="12" r="1.6" fill="#0078D4" />
      </Tile>
    </IconBase>
  );
}

export const YahooIcon = makeLetterIcon('#6001D2', 'Y!', { fontSize: 10 });

export function ProtonMailIcon({ size = 24, className }) {
  return (
    <IconBase size={size} className={className}>
      <Tile color="#6D4AFF">
        <rect x="5.2" y="7.2" width="13.6" height="9.6" rx="1.6" fill="#fff" />
        <path d="M5.2 8.2l6.8 5 6.8-5" stroke="#6D4AFF" strokeWidth="1.1" fill="none" />
        <circle cx="12" cy="13.4" r="2.1" fill="#6D4AFF" />
        <rect x="11.2" y="13.6" width="1.6" height="2.2" rx="0.5" fill="#fff" />
      </Tile>
    </IconBase>
  );
}

export function ShopifyIcon({ size = 24, className }) {
  return (
    <IconBase size={size} className={className}>
      <Tile color="#95BF47">
        <path d="M8 8.4l1.3-3.1c.2-.5.7-.8 1.2-.7l5.1.9c.4.1.7.4.8.8l.7 2.1z" fill="#fff" opacity="0.9" />
        <path d="M6.6 8.8h10.8l1 9.2c.05.5-.3.9-.8.9H6.4c-.5 0-.85-.4-.8-.9z" fill="#fff" />
        <path d="M10.5 13.2c.4-.8 1.1-1.3 1.9-1.3 1.1 0 1.7.8 1.7 2 0 1.4-.8 2.6-1.9 2.6-.7 0-1.2-.4-1.4-1" stroke="#95BF47" strokeWidth="1.1" strokeLinecap="round" fill="none" />
      </Tile>
    </IconBase>
  );
}

export const ShopeeIcon = makeLetterIcon('#EE4D2D', 'S', { fontSize: 12 });
export const LazadaIcon = makeLetterIcon('#F57224', 'L', { fontSize: 12 });

export function AmazonIcon({ size = 24, className }) {
  return (
    <IconBase size={size} className={className}>
      <Tile color="#FF9900">
        <text
          x="12"
          y="11"
          textAnchor="middle"
          dominantBaseline="central"
          fontSize="9"
          fontWeight="700"
          fill="#111"
          fontFamily="system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"
        >
          a
        </text>
        <path d="M6.6 15.4c2.8 1.7 7.2 1.7 10 0" stroke="#111" strokeWidth="1.2" strokeLinecap="round" fill="none" />
        <path d="M15.4 15.2l1.5.4-.4 1.5" stroke="#111" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
      </Tile>
    </IconBase>
  );
}

export function IntercomIcon({ size = 24, className }) {
  return (
    <IconBase size={size} className={className}>
      <Tile color="#1F8DED">
        <path d="M6 7.5h12c.55 0 1 .45 1 1v7c0 .55-.45 1-1 1H6c-.55 0-1-.45-1-1v-7c0-.55.45-1 1-1z" fill="#fff" />
        <path d="M8.6 10v3.2M11.2 9.6v4M13.8 9.6v4M16.4 10v3.2" stroke="#1F8DED" strokeWidth="1.1" strokeLinecap="round" />
      </Tile>
    </IconBase>
  );
}

export const ZendeskIcon = makeLetterIcon('#03363D', 'Z', { fontSize: 12 });

export function CrispIcon({ size = 24, className }) {
  return (
    <IconBase size={size} className={className}>
      <Tile color="#1972F5">
        <path
          d="M12 5.4c-3.7 0-6.7 2.6-6.7 5.9 0 1.9 1 3.6 2.6 4.7v2.6l2.4-1.3c.55.1 1.1.15 1.7.15 3.7 0 6.7-2.6 6.7-5.9S15.7 5.4 12 5.4z"
          fill="#fff"
        />
        <circle cx="12" cy="11.3" r="1.5" fill="#1972F5" />
      </Tile>
    </IconBase>
  );
}

export function HubSpotIcon({ size = 24, className }) {
  return (
    <IconBase size={size} className={className}>
      <Tile color="#FF7A59">
        <circle cx="12" cy="13" r="2.6" fill="none" stroke="#fff" strokeWidth="1.6" />
        <circle cx="12" cy="13" r="0.9" fill="#fff" />
        <path d="M12 10.4V6.8M9.6 11.8l-2.8-1.6M14.4 11.8l2.8-1.6" stroke="#fff" strokeWidth="1.2" strokeLinecap="round" />
        <circle cx="12" cy="6" r="1.1" fill="#fff" />
        <circle cx="6.2" cy="9.9" r="1.1" fill="#fff" />
        <circle cx="17.8" cy="9.9" r="1.1" fill="#fff" />
      </Tile>
    </IconBase>
  );
}

export const NotionIcon = makeLetterIcon('#000000', 'N', { fontSize: 12 });
export const GitHubIcon = makeLetterIcon('#181717', 'GH', { fontSize: 8.5 });

export function GlobeIcon({ size = 24, className }) {
  return (
    <IconBase size={size} className={className}>
      <Tile color="#64748B">
        <circle cx="12" cy="12" r="5.4" fill="none" stroke="#fff" strokeWidth="1.4" />
        <path d="M6.6 12h10.8M12 6.6c1.6 1.5 2.5 3.4 2.5 5.4s-.9 3.9-2.5 5.4c-1.6-1.5-2.5-3.4-2.5-5.4s.9-3.9 2.5-5.4z" stroke="#fff" strokeWidth="1.1" fill="none" />
      </Tile>
    </IconBase>
  );
}

/* ------------------------------------------------------------------ */
/* Centralized registry shared by admin picker and public landing page */
/* ------------------------------------------------------------------ */

export const iconCategories = ['Messaging & Chat', 'Social Media', 'Email & E-commerce', 'Support & Business'];

export const platformIcons = [
  { key: 'messenger', label: 'Facebook Messenger', category: 'Messaging & Chat', color: '#0084FF', Icon: MessengerIcon },
  { key: 'whatsapp', label: 'WhatsApp', category: 'Messaging & Chat', color: '#25D366', Icon: WhatsAppIcon },
  { key: 'whatsapp-business', label: 'WhatsApp Business', category: 'Messaging & Chat', color: '#25D366', Icon: WhatsAppBusinessIcon },
  { key: 'telegram', label: 'Telegram', category: 'Messaging & Chat', color: '#26A5E4', Icon: TelegramIcon },
  { key: 'viber', label: 'Viber', category: 'Messaging & Chat', color: '#7360F2', Icon: ViberIcon },
  { key: 'line', label: 'LINE', category: 'Messaging & Chat', color: '#06C755', Icon: LineIcon },
  { key: 'wechat', label: 'WeChat', category: 'Messaging & Chat', color: '#07C160', Icon: WeChatIcon },
  { key: 'signal', label: 'Signal', category: 'Messaging & Chat', color: '#3A76F0', Icon: SignalIcon },
  { key: 'discord', label: 'Discord', category: 'Messaging & Chat', color: '#5865F2', Icon: DiscordIcon },
  { key: 'slack', label: 'Slack', category: 'Messaging & Chat', color: '#4A154B', Icon: SlackIcon },
  { key: 'teams', label: 'Microsoft Teams', category: 'Messaging & Chat', color: '#6264A7', Icon: TeamsIcon },
  { key: 'zalo', label: 'Zalo', category: 'Messaging & Chat', color: '#0068FF', Icon: ZaloIcon },
  { key: 'kakaotalk', label: 'KakaoTalk', category: 'Messaging & Chat', color: '#FEE500', Icon: KakaoTalkIcon },
  { key: 'skype', label: 'Skype', category: 'Messaging & Chat', color: '#00AFF0', Icon: SkypeIcon },
  { key: 'google-chat', label: 'Google Chat', category: 'Messaging & Chat', color: '#00AC47', Icon: GoogleChatIcon },
  { key: 'imo', label: 'imo', category: 'Messaging & Chat', color: '#1FA2FF', Icon: IMOIcon },
  { key: 'element', label: 'Element (Matrix)', category: 'Messaging & Chat', color: '#0DBD8B', Icon: ElementIcon },
  { key: 'mattermost', label: 'Mattermost', category: 'Messaging & Chat', color: '#1C58D9', Icon: MattermostIcon },
  { key: 'rocketchat', label: 'Rocket.Chat', category: 'Messaging & Chat', color: '#F5455C', Icon: RocketChatIcon },

  { key: 'facebook', label: 'Facebook', category: 'Social Media', color: '#1877F2', Icon: FacebookIcon },
  { key: 'instagram', label: 'Instagram', category: 'Social Media', color: '#DD2A7B', Icon: InstagramIcon },
  { key: 'x', label: 'X (Twitter)', category: 'Social Media', color: '#000000', Icon: XIcon },
  { key: 'tiktok', label: 'TikTok', category: 'Social Media', color: '#000000', Icon: TikTokIcon },
  { key: 'youtube', label: 'YouTube', category: 'Social Media', color: '#FF0000', Icon: YouTubeIcon },
  { key: 'linkedin', label: 'LinkedIn', category: 'Social Media', color: '#0A66C2', Icon: LinkedInIcon },
  { key: 'threads', label: 'Threads', category: 'Social Media', color: '#000000', Icon: ThreadsIcon },
  { key: 'snapchat', label: 'Snapchat', category: 'Social Media', color: '#FFFC00', Icon: SnapchatIcon },
  { key: 'pinterest', label: 'Pinterest', category: 'Social Media', color: '#E60023', Icon: PinterestIcon },
  { key: 'reddit', label: 'Reddit', category: 'Social Media', color: '#FF4500', Icon: RedditIcon },
  { key: 'twitch', label: 'Twitch', category: 'Social Media', color: '#9146FF', Icon: TwitchIcon },
  { key: 'bluesky', label: 'Bluesky', category: 'Social Media', color: '#0085FF', Icon: BlueskyIcon },
  { key: 'mastodon', label: 'Mastodon', category: 'Social Media', color: '#6364FF', Icon: MastodonIcon },
  { key: 'tumblr', label: 'Tumblr', category: 'Social Media', color: '#35465C', Icon: TumblrIcon },
  { key: 'quora', label: 'Quora', category: 'Social Media', color: '#B92B27', Icon: QuoraIcon },
  { key: 'medium', label: 'Medium', category: 'Social Media', color: '#000000', Icon: MediumIcon },
  { key: 'vk', label: 'VK', category: 'Social Media', color: '#0077FF', Icon: VKIcon },
  { key: 'douyin', label: 'Douyin', category: 'Social Media', color: '#000000', Icon: DouyinIcon },
  { key: 'xiaohongshu', label: 'Xiaohongshu (RedNote)', category: 'Social Media', color: '#FF2442', Icon: XiaohongshuIcon },
  { key: 'weibo', label: 'Weibo', category: 'Social Media', color: '#E6162D', Icon: WeiboIcon },
  { key: 'bilibili', label: 'Bilibili', category: 'Social Media', color: '#00A1D6', Icon: BilibiliIcon },

  { key: 'gmail', label: 'Gmail', category: 'Email & E-commerce', color: '#EA4335', Icon: GmailIcon },
  { key: 'outlook', label: 'Outlook', category: 'Email & E-commerce', color: '#0078D4', Icon: OutlookIcon },
  { key: 'yahoo', label: 'Yahoo Mail', category: 'Email & E-commerce', color: '#6001D2', Icon: YahooIcon },
  { key: 'protonmail', label: 'Proton Mail', category: 'Email & E-commerce', color: '#6D4AFF', Icon: ProtonMailIcon },
  { key: 'shopify', label: 'Shopify', category: 'Email & E-commerce', color: '#95BF47', Icon: ShopifyIcon },
  { key: 'shopee', label: 'Shopee', category: 'Email & E-commerce', color: '#EE4D2D', Icon: ShopeeIcon },
  { key: 'lazada', label: 'Lazada', category: 'Email & E-commerce', color: '#F57224', Icon: LazadaIcon },
  { key: 'amazon', label: 'Amazon', category: 'Email & E-commerce', color: '#FF9900', Icon: AmazonIcon },

  { key: 'intercom', label: 'Intercom', category: 'Support & Business', color: '#1F8DED', Icon: IntercomIcon },
  { key: 'zendesk', label: 'Zendesk', category: 'Support & Business', color: '#03363D', Icon: ZendeskIcon },
  { key: 'crisp', label: 'Crisp', category: 'Support & Business', color: '#1972F5', Icon: CrispIcon },
  { key: 'hubspot', label: 'HubSpot', category: 'Support & Business', color: '#FF7A59', Icon: HubSpotIcon },
  { key: 'notion', label: 'Notion', category: 'Support & Business', color: '#000000', Icon: NotionIcon },
  { key: 'github', label: 'GitHub', category: 'Support & Business', color: '#181717', Icon: GitHubIcon },
  { key: 'globe', label: 'Custom / Website', category: 'Support & Business', color: '#64748B', Icon: GlobeIcon },
];

export const platformIconMap = Object.fromEntries(platformIcons.map((item) => [item.key, item.Icon]));

export function getPlatformIcon(key) {
  if (!key) return GlobeIcon;
  return platformIconMap[String(key).toLowerCase()] || GlobeIcon;
}

export function getPlatformIconMeta(key) {
  const normalized = String(key || '').toLowerCase();
  return platformIcons.find((item) => item.key === normalized) || null;
}
