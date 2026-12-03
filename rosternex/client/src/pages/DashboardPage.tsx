import { useAuth } from '../lib/auth';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  Users, Building2, AlertTriangle, CheckCircle2, CalendarDays, TrendingUp, History,
} from 'lucide-react';
import { api } from '../lib/api';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/Card';
import { Badge } from '../components/ui/Badge';
import { Skeleton, EmptyState } from '../components/ui/Skeleton';
import { monthName, fmtDate } from '../lib/utils';

interface Dashboard {
  totals: {
    activeEmployees: number; activeBrands: number; activePods: number;
    pendingLeaves: number; employeesOnLeave: number; weeklyOffs: number;
    leaveEntries: number; workingEntries: number;
  };
  coverage: {
    totalDemandUnits: number; filledDemandUnits: number; coveragePct: number;
    month: string; hasRoster: boolean; rosterStatus: string;
  };
  conflicts: { blocking: number; warning: number };
  upcomingHolidays: { _id: string; date: string; name: string }[];
  workload: { employeeId: string; units: number; days: number; name: string; code: string; pod: string }[];
  recentChanges: {
    _id: string; actorEmail: string; action: string; entity: string;
    createdAt: string; before?: Record<string, unknown>; after?: Record<string, unknown>;
  }[];
}

function StatCard({
  title, value, sub, icon: Icon, tone = 'default', to,
}: {
  title: string; value: string | number; sub?: string;
  icon: typeof Users; tone?: 'default' | 'success' | 'warning' | 'destructive'; to?: string;
}) {
  const tones = {
    default: 'bg-primary/10 text-primary',
    success: 'bg-success/10 text-success',
    warning: 'bg-warning/10 text-warning',
    destructive: 'bg-destructive/10 text-destructive',
  };
  const body = (
    <Card className="h-full transition-shadow hover:shadow-md">
      <CardContent className="flex items-start gap-3 p-4">
        <div className={`rounded-md p-2 ${tones[tone]}`}>
          <Icon className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <p className="text-xs font-medium text-muted-foreground">{title}</p>
          <p className="mt-1 truncate text-xl font-semibold leading-tight">{value}</p>
          {sub && <p className="mt-0.5 truncate text-[11px] text-muted-foreground">{sub}</p>}
        </div>
      </CardContent>
    </Card>
  );
  return to ? <Link to={to}>{body}</Link> : body;
}

export function DashboardPage() {
  const { user } = useAuth();
  const { data, isLoading, error } = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => api<Dashboard>('/dashboard'),
  });

  if (error) return <p role="alert">Could not load dashboard. {error.message}</p>;

  if (isLoading || !data) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-24" />)}
        </div>
        <Skeleton className="h-72" />
      </div>
    );
  }

  const { totals, coverage, conflicts, upcomingHolidays, workload, recentChanges } = data;
  const [y, m] = coverage.month.split('-').map(Number);
  const maxUnits = Math.max(...workload.map((w) => w.units), 1);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-semibold">Dashboard</h1>
          <p className="text-xs text-muted-foreground">
            {user?.role === 'podLead' ? 'Pod roster period' : 'Current roster period'}: {monthName(m)} {y} · status{' '}
            <Badge variant={coverage.rosterStatus === 'published' ? 'success' : 'secondary'}>
              {coverage.rosterStatus}
            </Badge>
          </p>
        </div>
        <Link
          to="/roster/company"
          className="rounded-md bg-primary px-3.5 py-2 text-xs font-medium text-primary-foreground shadow-sm hover:bg-primary/90"
        >
          Open company roster
        </Link>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard title="Active employees" value={totals.activeEmployees} icon={Users} sub="across all pods" />
        <StatCard title="Active brands" value={totals.activeBrands} icon={Building2} sub={`${totals.activePods} pods`} />
        <StatCard
          title="Coverage"
          value={`${coverage.coveragePct}%`}
          sub={`${coverage.filledDemandUnits}/${coverage.totalDemandUnits} demand units`}
          icon={coverage.coveragePct >= 100 ? CheckCircle2 : AlertTriangle}
          tone={coverage.coveragePct >= 100 ? 'success' : 'warning'}
        />
        <StatCard
          title="Conflicts"
          value={`${conflicts.blocking} blocking`}
          sub={`${conflicts.warning} warnings`}
          icon={AlertTriangle}
          tone={conflicts.blocking > 0 ? 'destructive' : conflicts.warning > 0 ? 'warning' : 'success'}
          to="/conflicts"
        />
        <StatCard title="Working entries" value={totals.workingEntries} icon={CalendarDays} sub={`${totals.weeklyOffs} weekly offs`} />
        <StatCard title="Leave entries" value={totals.leaveEntries} icon={CalendarDays} sub={`${totals.leaveEntries} leave · ${totals.employeesOnLeave} today`} />
        <StatCard
          title="Pending leaves"
          value={totals.pendingLeaves}
          icon={AlertTriangle}
          tone={totals.pendingLeaves > 0 ? 'warning' : 'default'}
          to="/leaves"
        />
        <StatCard title="Upcoming holidays" value={upcomingHolidays.length} icon={CalendarDays} sub={upcomingHolidays[0] ? `next: ${fmtDate(upcomingHolidays[0].date)}` : 'none scheduled'} />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><TrendingUp className="h-4 w-4" /> Workload distribution</CardTitle>
            <CardDescription>Assigned workload units per employee this roster period</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              {workload.slice(0, 12).map((w) => (
                <div key={w.employeeId} className="flex items-center gap-3">
                  <div className="w-36 shrink-0 truncate text-xs font-medium" title={w.name}>
                    {w.name}
                  </div>
                  <div className="h-4 flex-1 overflow-hidden rounded bg-muted">
                    <div
                      className="h-full rounded bg-primary/70 transition-all"
                      style={{ width: `${(w.units / maxUnits) * 100}%` }}
                    />
                  </div>
                  <div className="w-24 shrink-0 text-right text-[11px] text-muted-foreground">
                    {w.units}u · {w.pod}
                  </div>
                </div>
              ))}
              {workload.length === 0 && <EmptyState title="No workload data yet" />}
            </div>
          </CardContent>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Upcoming holidays</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {upcomingHolidays.slice(0, 5).map((h) => (
                <div key={h._id + h.date} className="flex items-center justify-between rounded-md border border-border px-3 py-2 text-xs">
                  <span className="font-medium">{h.name}</span>
                  <span className="text-muted-foreground">{fmtDate(h.date)}</span>
                </div>
              ))}
              {upcomingHolidays.length === 0 && <p className="text-xs text-muted-foreground">No holidays configured.</p>}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><History className="h-4 w-4" /> Recent changes</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {recentChanges.slice(0, 6).map((c) => (
                <div key={c._id} className="border-l-2 border-primary/40 pl-3 text-xs">
                  <p className="font-medium">{c.action}</p>
                  <p className="text-muted-foreground">
                    {c.actorEmail} · {new Date(c.createdAt).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
                  </p>
                </div>
              ))}
              {recentChanges.length === 0 && <p className="text-xs text-muted-foreground">No changes yet.</p>}
              {user?.role === 'operationsManager' && <Link to="/audit" className="block pt-1 text-xs font-medium text-primary hover:underline">
                View full audit log →
              </Link>}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
