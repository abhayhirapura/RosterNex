import { NavLink, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  Users,
  Building2,
  Boxes,
  Workflow,
  CalendarRange,
  CalendarOff,
  AlertTriangle,
  Settings,
  GitBranch,
  Bell,
  LogOut,
  ClipboardList,
  ChevronDown,
} from 'lucide-react';
import { useState } from 'react';
import { useAuth } from '../../lib/auth';
import { cn } from '../../lib/utils';

const rosterLinks = [
  { to: '/roster/company', label: 'Company-wide' },
  { to: '/roster/pod', label: 'Pod-wise' },
  { to: '/roster/brand', label: 'Brand-wise' },
  { to: '/roster/process', label: 'Process-wise' },
  { to: '/roster/employee', label: 'Employee-wise' },
];

function Item({ to, icon: Icon, label }: { to: string; icon: typeof Users; label: string }) {
  return (
    <NavLink
      to={to}
      className={({ isActive }) =>
        cn(
          'flex items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium transition-colors',
          isActive
            ? 'bg-primary/10 text-primary'
            : 'text-muted-foreground hover:bg-muted hover:text-foreground'
        )
      }
    >
      <Icon className="h-4 w-4 shrink-0" />
      {label}
    </NavLink>
  );
}

export function Sidebar() {
  const { user, logout } = useAuth();
  const location = useLocation();
  const [rosterOpen, setRosterOpen] = useState(location.pathname.startsWith('/roster'));
  const isManager = user?.role === 'operationsManager';
  const isLeadOrManager = isManager || user?.role === 'podLead';

  const period = new URLSearchParams();
  const current = new URLSearchParams(location.search);
  for (const key of ['y', 'm']) {
    const value = current.get(key);
    if (value) period.set(key, value);
  }

  return (
    <aside className="flex h-screen w-60 shrink-0 flex-col border-r border-border bg-card">
      <div className="flex h-14 items-center gap-2 border-b border-border px-4">
        <div className="flex h-7 w-7 items-center justify-center rounded-md bg-primary text-[13px] font-bold text-primary-foreground">
          RN
        </div>
        <div>
          <p className="text-sm font-semibold leading-tight">RosterNex</p>
          <p className="text-[10px] leading-tight text-muted-foreground">Roster Management</p>
        </div>
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto px-2.5 py-3">
        {isLeadOrManager && <Item to="/" icon={LayoutDashboard} label="Dashboard" />}
        {user?.role === 'employee' && <Item to="/employee-dashboard" icon={LayoutDashboard} label="Dashboard" />}
        {isLeadOrManager && (
          <>
            <button
              onClick={() => setRosterOpen((v) => !v)}
              className="flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <CalendarRange className="h-4 w-4" />
              Rosters
              <ChevronDown className={cn('ml-auto h-3.5 w-3.5 transition-transform', rosterOpen && 'rotate-180')} />
            </button>
            {rosterOpen && (
              <div className="ml-4 space-y-0.5 border-l border-border pl-3">
                {rosterLinks.map((l) => (
                  <NavLink
                    key={l.to}
                    to={period.size ? `${l.to}?${period}` : l.to}
                    className={({ isActive }) =>
                      cn(
                        'block rounded px-2.5 py-1.5 text-[13px] font-medium',
                        isActive ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:text-foreground'
                      )
                    }
                  >
                    {l.label}
                  </NavLink>
                ))}
              </div>
            )}
            <Item to={period.size ? `/conflicts?${period}` : '/conflicts'} icon={AlertTriangle} label="Conflict Center" />
            <Item to="/leaves" icon={CalendarOff} label="Leave & Time-off" />
            <Item to="/assignments" icon={GitBranch} label="Resource Allocation" />
          </>
        )}
        {isManager && (
          <>
            <Item to="/employees" icon={Users} label="Employees" />
            <Item to="/brands" icon={Building2} label="Brands" />
            <Item to="/processes" icon={Workflow} label="Processes" />
            <Item to="/pods" icon={Boxes} label="Pods" />
          </>
        )}
        {user?.role === 'employee' && (
          <>
            <Item to="/my-roster" icon={CalendarRange} label="My Roster" />
            <Item to="/leaves" icon={CalendarOff} label="My Leave" />
          </>
        )}
        {isManager && <Item to="/settings" icon={Settings} label="Settings" />}
        <Item to="/notifications" icon={Bell} label="Notifications" />
        {isManager && <Item to="/audit" icon={ClipboardList} label="Audit Log" />}
      </nav>

      <div className="border-t border-border p-3">
        <div className="mb-2 rounded-md bg-muted p-2.5">
          <p className="truncate text-xs font-semibold">{user?.name}</p>
          <p className="truncate text-[11px] text-muted-foreground">{user?.email}</p>
          <p className="mt-1 text-[10px] uppercase tracking-wide text-primary">
            {user?.role === 'operationsManager' ? 'Operations Manager' : user?.role === 'podLead' ? 'Pod Lead' : 'Employee'}
          </p>
        </div>
        <button
          onClick={logout}
          className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <LogOut className="h-3.5 w-3.5" /> Sign out
        </button>
      </div>
    </aside>
  );
}
