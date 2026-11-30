import { Monitor, Moon, Sun } from 'lucide-react';
import { useTheme } from '../context/ThemeContext.jsx';
import { cn } from '../utils/cn.js';

const options = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'system', label: 'System', icon: Monitor },
];

export function ThemeToggle({ className }) {
  const { preference, setTheme } = useTheme();
  return (
    <div
      className={cn(
        'inline-flex items-center gap-1 rounded-full border border-line bg-surface/80 p-1 shadow-soft backdrop-blur',
        className
      )}
      role="group"
      aria-label="Color theme"
    >
      {options.map((option) => {
        const Icon = option.icon;
        const active = preference === option.value;
        return (
          <button
            key={option.value}
            type="button"
            onClick={() => setTheme(option.value)}
            className={cn(
              'rounded-lg p-1.5 text-muted transition-all duration-300 ease-smooth hover:text-ink',
              active && 'bg-elevated text-accent-strong shadow-sm dark:text-accent'
            )}
            aria-label={`${option.label} theme`}
            aria-pressed={active}
            title={`${option.label} theme`}
          >
            <Icon className="h-4 w-4" />
          </button>
        );
      })}
    </div>
  );
}
