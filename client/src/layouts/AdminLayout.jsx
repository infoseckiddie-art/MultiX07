import { useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  BadgePercent,
  BarChart3,
  CircleDollarSign,
  Download,
  FileClock,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  MessageSquareText,
  ShieldCheck,
  Ticket,
  UsersRound,
  X,
} from 'lucide-react';
import { Logo } from '../components/Logo.jsx';
import { ThemeToggle } from '../components/ThemeToggle.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { ADMIN_PATH } from '../config.js';
import { cn } from '../utils/cn.js';

const items = [
  { to: ADMIN_PATH, label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: `${ADMIN_PATH}/users`, label: 'Users', icon: UsersRound },
  { to: `${ADMIN_PATH}/plans`, label: 'Pricing plans', icon: CircleDollarSign },
  { to: `${ADMIN_PATH}/landing`, label: 'Landing Page', icon: LayoutDashboard },
  { to: `${ADMIN_PATH}/invite-codes`, label: 'Invite codes', icon: Ticket },
  { to: `${ADMIN_PATH}/ads`, label: 'Ads & promos', icon: Megaphone },
  { to: `${ADMIN_PATH}/feedback`, label: 'Feedback', icon: MessageSquareText },
  { to: `${ADMIN_PATH}/accounts`, label: 'Connected accounts', icon: BadgePercent },
  { to: `${ADMIN_PATH}/releases`, label: 'Releases', icon: Download },
  { to: `${ADMIN_PATH}/downloads`, label: 'Downloads & interest', icon: BarChart3 },
  { to: `${ADMIN_PATH}/audit-logs`, label: 'Audit logs', icon: FileClock },
];

export function AdminLayout() {
  const [open, setOpen] = useState(false);
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    navigate(`${ADMIN_PATH}/login`);
  };

  return (
    <div className="min-h-screen bg-canvas">
      <aside
        className={cn(
           'fixed inset-y-0 left-0 z-50 w-72 overflow-y-auto border-r border-line bg-elevated/70 p-4 backdrop-blur-xl transition-transform duration-300 ease-smooth lg:translate-x-0',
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
        <div className="mt-4 flex items-center gap-2 rounded-xl border border-accent/30 bg-accent-soft px-3 py-2 text-xs font-semibold text-accent-strong dark:text-accent">
          <ShieldCheck className="h-4 w-4" /> Admin portal
        </div>
        <nav className="mt-5 space-y-1 pb-36" aria-label="Admin navigation">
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
                     'flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-muted transition-all duration-300 ease-smooth hover:bg-surface hover:text-ink',
                     isActive && 'bg-accent text-white shadow-brand dark:text-slate-950'
                  )
                }
              >
                <Icon className="h-4 w-4" />
                {item.label}
              </NavLink>
            );
          })}
        </nav>
        <div className="absolute inset-x-4 bottom-4 space-y-2">
          <p className="truncate px-1 text-xs text-muted">{user?.email}</p>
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
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 glass-nav px-4 sm:px-6">
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="btn-ghost p-2 lg:hidden"
              onClick={() => setOpen(true)}
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <p className="text-sm font-medium text-muted">Operations</p>
          </div>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <Link to="/" className="btn-ghost hidden sm:inline-flex">
              View site
            </Link>
          </div>
        </header>
        <main className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
