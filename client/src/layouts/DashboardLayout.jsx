import { useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  CreditCard,
  LayoutDashboard,
  LogOut,
  Menu,
  ReceiptText,
  ShieldCheck,
  UserRound,
  UsersRound,
  X,
} from 'lucide-react';
import { Logo } from '../components/Logo.jsx';
import { ThemeToggle } from '../components/ThemeToggle.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { cn } from '../utils/cn.js';
import { initials } from '../utils/format.js';

const items = [
  { to: '/app', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/app/accounts', label: 'Connected accounts', icon: UsersRound },
  { to: '/app/subscription', label: 'Subscription', icon: CreditCard },
  { to: '/app/payment', label: 'Payment', icon: ReceiptText },
  { to: '/app/profile', label: 'Profile & security', icon: UserRound },
];

export function DashboardLayout() {
  const [open, setOpen] = useState(false);
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    navigate('/');
  };

  return (
    <div className="min-h-screen bg-canvas">
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-50 w-72 border-r border-line bg-surface p-4 transition-transform duration-300 ease-smooth lg:translate-x-0',
          open ? 'translate-x-0' : '-translate-x-full'
        )}
      >
        <div className="flex items-center justify-between">
          <Logo compact />
          <button
            type="button"
            className="btn-ghost p-2 lg:hidden"
            onClick={() => setOpen(false)}
            aria-label="Close menu"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="mt-6 space-y-1" aria-label="Dashboard navigation">
          {items.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={() => setOpen(false)}
                className={({ isActive }) =>
                  cn(
                    'flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-muted transition-all duration-300 ease-smooth hover:bg-elevated hover:text-ink',
                    isActive && 'bg-accent-soft text-accent-strong dark:text-accent'
                  )
                }
              >
                <Icon className="h-4 w-4" />
                {item.label}
              </NavLink>
            );
          })}
          {user?.role === 'admin' ? (
            <Link
              to="/portal"
              className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-muted transition hover:bg-elevated hover:text-ink"
            >
              <ShieldCheck className="h-4 w-4" /> Admin portal
            </Link>
          ) : null}
        </nav>

        <div className="absolute inset-x-4 bottom-4 space-y-3">
          <div className="rounded-xl border border-line bg-elevated/60 p-3">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-full bg-accent text-xs font-bold text-white dark:text-slate-950">
                {initials(user?.username)}
              </div>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-ink">{user?.username}</p>
                <p className="truncate text-xs text-muted">{user?.email}</p>
              </div>
            </div>
          </div>
          <button type="button" onClick={handleLogout} className="btn-outline w-full">
            <LogOut className="h-4 w-4" /> Sign out
          </button>
        </div>
      </aside>

      {open ? (
        <button
          type="button"
          className="fixed inset-0 z-40 bg-slate-950/40 backdrop-blur-sm lg:hidden"
          onClick={() => setOpen(false)}
          aria-label="Close menu overlay"
        />
      ) : null}

      <div className="lg:pl-72">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-line bg-canvas/85 px-4 backdrop-blur-md sm:px-6">
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="btn-ghost p-2 lg:hidden"
              onClick={() => setOpen(true)}
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <p className="text-sm font-medium text-muted">Account dashboard</p>
          </div>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <Link to="/" className="btn-ghost hidden sm:inline-flex">
              View site
            </Link>
          </div>
        </header>
        <main className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
