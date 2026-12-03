/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: [
    'index.html',
    'src/renderer/index.html',
    'src/renderer/src/**/*.{js,jsx}',
  ],
  theme: {
    extend: {
      colors: {
        app: 'rgb(var(--bg-app) / <alpha-value>)',
        panel: 'rgb(var(--bg-panel) / <alpha-value>)',
        surface: 'rgb(var(--bg-surface) / <alpha-value>)',
        elevated: 'rgb(var(--bg-elevated) / <alpha-value>)',
        subtle: 'rgb(var(--bg-subtle) / <alpha-value>)',
        line: 'var(--line)',
        'line-strong': 'var(--line-strong)',
        ink: {
          DEFAULT: 'rgb(var(--text-primary) / <alpha-value>)',
          secondary: 'rgb(var(--text-secondary) / <alpha-value>)',
          muted: 'rgb(var(--text-muted) / <alpha-value>)',
        },
        accent: {
          DEFAULT: 'rgb(var(--accent) / <alpha-value>)',
          hover: 'rgb(var(--accent-hover) / <alpha-value>)',
          soft: 'rgb(var(--accent-soft) / <alpha-value>)',
        },
        'accent-strong': 'rgb(var(--accent-strong) / <alpha-value>)',
        success: 'rgb(var(--status-success) / <alpha-value>)',
        'success-strong': 'rgb(var(--status-success-strong) / <alpha-value>)',
        warning: 'rgb(var(--status-warning) / <alpha-value>)',
        'warning-strong': 'rgb(var(--status-warning-strong) / <alpha-value>)',
        danger: 'rgb(var(--status-danger) / <alpha-value>)',
        'danger-strong': 'rgb(var(--status-danger-strong) / <alpha-value>)',
        pro: 'rgb(var(--pro-gold) / <alpha-value>)',
        'pro-strong': 'rgb(var(--pro-gold-strong) / <alpha-value>)',
        overlay: 'rgb(var(--overlay) / <alpha-value>)',
      },
      fontFamily: {
        sans: ['Inter', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Noto Sans Myanmar', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      boxShadow: {
        card: 'var(--shadow-card)',
        elevated: 'var(--shadow-elevated)',
        modal: 'var(--shadow-modal)',
        'focus-accent': '0 0 0 3px rgb(var(--accent) / 0.18)',
      },
      borderRadius: {
        card: '0.875rem',
      },
      transitionTimingFunction: {
        standard: 'cubic-bezier(0.2, 0, 0, 1)',
      },
      keyframes: {
        'fade-in': {
          from: { opacity: '0' },
          to: { opacity: '1' },
        },
        'scale-in': {
          from: { opacity: '0', transform: 'translateY(6px) scale(0.985)' },
          to: { opacity: '1', transform: 'translateY(0) scale(1)' },
        },
        'slide-up': {
          from: { opacity: '0', transform: 'translateY(12px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
        'pulse-soft': {
          '0%, 100%': { opacity: '1' },
          '50%': { opacity: '0.45' },
        },
      },
      animation: {
        'fade-in': 'fade-in 150ms cubic-bezier(0.2, 0, 0, 1) both',
        'scale-in': 'scale-in 150ms cubic-bezier(0.2, 0, 0, 1) both',
        'slide-up': 'slide-up 180ms cubic-bezier(0.2, 0, 0, 1) both',
        'pulse-soft': 'pulse-soft 1.4s ease-in-out infinite',
      },
    },
  },
  plugins: [],
};
