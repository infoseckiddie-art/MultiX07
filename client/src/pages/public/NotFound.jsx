import { Link } from 'react-router-dom';
import { Compass, Home } from 'lucide-react';

export function NotFound() {
  return (
    <div className="mx-auto flex min-h-[70vh] w-full max-w-xl flex-col items-center justify-center px-4 text-center">
      <div className="mb-4 rounded-2xl bg-accent-soft p-3 text-accent-strong dark:text-accent">
        <Compass className="h-7 w-7" />
      </div>
      <p className="text-sm font-semibold uppercase tracking-[0.2em] text-muted">404</p>
      <h1 className="mt-2 text-3xl font-bold text-ink">This page does not exist</h1>
      <p className="mt-2 text-sm text-muted">
        The link may be outdated, or the page may have moved.
      </p>
      <Link to="/" className="btn-primary mt-6">
        <Home className="h-4 w-4" /> Back home
      </Link>
    </div>
  );
}
