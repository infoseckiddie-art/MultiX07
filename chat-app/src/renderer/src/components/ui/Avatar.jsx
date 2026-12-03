import { cn } from '@renderer/utils/cn';

const sizes = {
  sm: 'h-7 w-7 text-[10px]',
  md: 'h-8 w-8 text-xs',
  lg: 'h-10 w-10 text-sm',
  xl: 'h-14 w-14 text-lg',
};

export default function Avatar({ name = 'MultiX', src, size = 'md', className, ring = false }) {
  const initials = String(name)
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('') || 'M';

  return (
    <span
      className={cn(
        'inline-flex flex-shrink-0 items-center justify-center overflow-hidden rounded-full border border-line bg-subtle font-semibold text-ink-secondary',
        sizes[size],
        ring && 'ring-2 ring-accent/30',
        className
      )}
    >
      {src ? <img src={src} alt="" className="h-full w-full object-cover" /> : initials}
    </span>
  );
}
