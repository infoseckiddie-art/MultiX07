import { cn } from '@renderer/utils/cn';

const sizes = {
  xs: 'h-3 w-3 border',
  sm: 'h-4 w-4 border-2',
  md: 'h-6 w-6 border-2',
  lg: 'h-8 w-8 border-2',
};

export default function Spinner({ size = 'sm', className }) {
  return (
    <span
      role="status"
      aria-label="Loading"
      className={cn('inline-block animate-spin rounded-full border-current border-r-transparent align-[-0.125em]', sizes[size], className)}
    />
  );
}
