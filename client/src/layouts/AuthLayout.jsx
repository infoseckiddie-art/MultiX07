import { Link, Outlet } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { Logo } from '../components/Logo.jsx';
import { ThemeToggle } from '../components/ThemeToggle.jsx';

export function AuthLayout() {
  return (
    <div className="relative flex min-h-screen flex-col bg-canvas">
      <div className="pointer-events-none absolute inset-0 -z-10 bg-aurora-soft" />
      <div className="pointer-events-none absolute inset-0 -z-10 opacity-60 bg-[radial-gradient(700px_400px_at_50%_110%,rgb(var(--violet)/0.10),transparent_70%)]" />
      <header className="flex h-16 items-center justify-between px-4 sm:px-6 lg:px-8">
        <Logo />
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <Link to="/" className="btn-ghost hidden sm:inline-flex">
            <ArrowLeft className="h-4 w-4" /> Back to site
          </Link>
        </div>
      </header>
      <main className="flex flex-1 items-center justify-center px-4 py-10">
        <div className="w-full max-w-md animate-fade-up">
          <Outlet />
        </div>
      </main>
      <footer className="px-4 py-6 text-center text-xs text-muted">
        Secure email-code authentication · MultiX 07
      </footer>
    </div>
  );
}
