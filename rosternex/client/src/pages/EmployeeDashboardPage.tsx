import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { monthName } from '../lib/utils';
import type { RosterEntry } from '../lib/types';

export function EmployeeDashboardPage() {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const roster = useQuery({
    queryKey: ['roster', year, month],
    queryFn: () => api<{ entries: RosterEntry[] }>(`/rosters/by-month?year=${year}&month=${month}`),
  });
  const leaves = useQuery({
    queryKey: ['leaves'],
    queryFn: () => api<{ status: string }[]>('/leaves?limit=200'),
  });
  const workingDays = new Set(roster.data?.entries.filter((entry) => entry.status === 'working').map((entry) => entry.date));
  return (
    <div className="space-y-4">
      <h1 className="text-lg font-semibold">Employee dashboard</h1>
      <p>{monthName(month)} {year}</p>
      {(roster.error || leaves.error) && <p role="alert">{(roster.error || leaves.error)?.message}</p>}
      {roster.isPending || leaves.isPending ? <p>Loading your schedule…</p> : (
        <div className="grid gap-3 sm:grid-cols-2">
          <Link className="rounded-md border bg-card p-4" to={`/my-roster?y=${year}&m=${month}`}>Working days · {workingDays.size}</Link>
          <Link className="rounded-md border bg-card p-4" to="/leaves">Pending leave requests · {leaves.data?.filter((leave) => leave.status === 'pending').length ?? '—'}</Link>
        </div>
      )}
    </div>
  );
}
