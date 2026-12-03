import { useQuery } from '@tanstack/react-query';
import { Bell, Moon, Sun, Menu } from 'lucide-react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api';
import { useState } from 'react';

export function Topbar({ onMenu }: { onMenu?: () => void }) {
  const { data: notifications } = useQuery({
    queryKey: ['notifications'],
    queryFn: () => api<{ unread: number; length: number }[]>('/notifications').catch(() => [] as never),
    refetchInterval: 60_000,
  });
  const unread = (notifications as unknown as { meta?: { unread: number } }[])?.length
    ? 0
    : 0;
  void notifications;
  void unread;

  const [dark, setDark] = useState(() => localStorage.getItem('rosternex_theme') === 'dark');

  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    localStorage.setItem('rosternex_theme', next ? 'dark' : 'light');
    document.documentElement.classList.toggle('dark', next);
  };

  return (
    <header className="flex h-14 items-center justify-between border-b border-border bg-card px-4 lg:px-6">
      <div className="flex items-center gap-3">
        {onMenu && (
          <button onClick={onMenu} aria-label="Open navigation" className="lg:hidden">
            <Menu className="h-5 w-5" />
          </button>
        )}
        <div>
          <p className="text-sm font-semibold">Smart Roster Management</p>
          <p className="text-[11px] text-muted-foreground">Constraint-aware scheduling for D2C operations</p>
        </div>
      </div>
      <div className="flex items-center gap-2">
        <button
          onClick={toggleTheme}
          aria-label="Toggle dark mode"
          className="rounded-md p-2 text-muted-foreground hover:bg-muted"
        >
          {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>
        <Link
          to="/notifications"
          aria-label="Notifications"
          className="relative rounded-md p-2 text-muted-foreground hover:bg-muted"
        >
          <Bell className="h-4 w-4" />
        </Link>
      </div>
    </header>
  );
}
