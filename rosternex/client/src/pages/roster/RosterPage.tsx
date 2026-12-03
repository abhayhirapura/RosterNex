import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  Play, FileDown, RefreshCw, Send, Check, X, Upload, CalendarClock,
} from 'lucide-react';
import { api, apiWithMeta, downloadCsv } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useToast } from '../../components/ui/Toast';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Card, CardContent } from '../../components/ui/Card';
import { Field, Select, Input } from '../../components/ui/Form';
import { EmptyState, Skeleton } from '../../components/ui/Skeleton';
import { Dialog } from '../../components/ui/Dialog';
import type {
  BrandLite, Conflict, EmployeeLite, MonthlyRoster, PodLite, ProcessLite, RosterEntry, RosterVersion,
} from '../../lib/types';
import { cn, monthName, STATUS_LABELS, STATUS_STYLES } from '../../lib/utils';
import { RosterGrid } from './RosterGrid';
import { EntryDialog } from './EntryDialog';

interface RosterResponse {
  roster: MonthlyRoster;
  entries: RosterEntry[];
  blockingConflicts: number;
  warningConflicts: number;
  versions: RosterVersion[];
}

const STATUS_FLOW: Record<string, { next: string; label: string; icon: typeof Send }[]> = {
  draft: [
    { next: 'underReview', label: 'Submit for review', icon: Send },
  ],
  underReview: [
    { next: 'approved', label: 'Approve', icon: Check },
    { next: 'draft', label: 'Request changes', icon: X },
  ],
  approved: [
    { next: 'published', label: 'Publish', icon: Upload },
  ],
  published: [
    { next: 'draft', label: 'Reopen', icon: RefreshCw },
  ],
};

function daysInMonth(year: number, month: number): string[] {
  const days: string[] = [];
  const d = new Date(Date.UTC(year, month - 1, 1));
  while (d.getUTCMonth() === month - 1) {
    days.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return days;
}

export function RosterPage() {
  const params = useParams<{ view?: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const view = params.view || 'employee'; // /my-roster maps to employee view
  const now = new Date();
  const year = Number(searchParams.get('y')) || now.getFullYear();
  const month = Number(searchParams.get('m')) || now.getMonth() + 1;
  const [podFilter, setPodFilter] = useState(searchParams.get('pod') || '');
  const [brandFilter, setBrandFilter] = useState(searchParams.get('brand') || '');
  const [processFilter, setProcessFilter] = useState(searchParams.get('process') || '');
  const [employeeFilter, setEmployeeFilter] = useState(searchParams.get('emp') || '');
  const [search, setSearch] = useState('');
  const [showGapsOnly, setShowGapsOnly] = useState(false);
  const [editing, setEditing] = useState<{ entry: RosterEntry; employee: EmployeeLite } | null>(null);
  const [showVersions, setShowVersions] = useState(false);
  const [confirmAction, setConfirmAction] = useState<{ next: string; label: string } | null>(null);
  const isManager = user?.role === 'operationsManager';

  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(key, value);
    else next.delete(key);
    setSearchParams(next, { replace: true });
  };

  const { data: rosterData, isLoading, error: rosterError } = useQuery({
    queryKey: ['roster', year, month],
    queryFn: () => api<RosterResponse>(`/rosters/by-month?year=${year}&month=${month}`),
    retry: false,
  });

  const { data: employees = [] } = useQuery({
    queryKey: ['employees', 'active'],
    queryFn: () => api<EmployeeLite[]>('/employees?limit=200&status=active'),
  });
  const { data: brands = [] } = useQuery({
    queryKey: ['brands'],
    queryFn: () => api<BrandLite[]>('/brands?limit=200'),
  });
  const { data: processes = [] } = useQuery({
    queryKey: ['processes'],
    queryFn: () => api<ProcessLite[]>('/processes'),
  });
  const { data: pods = [] } = useQuery({
    queryKey: ['pods'],
    queryFn: () => api<PodLite[]>('/pods'),
  });
  const { data: holidays = [] } = useQuery({
    queryKey: ['holidays'],
    queryFn: () => api<{ date: string; name: string }[]>('/holidays'),
  });
  const { data: conflicts = [] } = useQuery({
    queryKey: ['conflicts', rosterData?.roster._id],
    enabled: !!rosterData?.roster._id,
    queryFn: () => apiWithMeta<Conflict[]>(`/rosters/${rosterData!.roster._id}/conflicts?limit=500`).then((r) => r.data),
  });

  const invalidateRoster = () => {
    void queryClient.invalidateQueries({ queryKey: ['roster', year, month] });
    void queryClient.invalidateQueries({ queryKey: ['conflicts', rosterData?.roster._id] });
    void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const generate = useMutation({
    mutationFn: () => api<{ roster: MonthlyRoster }>(`/rosters/generate`, { method: 'POST', body: { year, month } }),
    onSuccess: (d) => {
      toast('success', 'Roster generated', `Coverage ${d.roster.metrics?.coveragePct}%`);
      invalidateRoster();
    },
    onError: (e: Error) => toast('error', 'Generation failed', e.message),
  });

  const transition = useMutation({
    mutationFn: (status: string) =>
      api<MonthlyRoster>(`/rosters/${rosterData!.roster._id}/status`, { method: 'POST', body: { status } }),
    onSuccess: (r) => {
      toast('success', `Status → ${r.status}`);
      setConfirmAction(null);
      invalidateRoster();
    },
    onError: (e: Error) => toast('error', 'Status change failed', e.message),
  });

  const revalidate = useMutation({
    mutationFn: () => api(`/rosters/${rosterData!.roster._id}/revalidate`, { method: 'POST' }),
    onSuccess: () => {
      toast('success', 'Revalidation complete');
      invalidateRoster();
    },
    onError: (e: Error) => toast('error', 'Revalidation failed', e.message),
  });

  const roster = rosterData?.roster;
  const entries = useMemo(() => rosterData?.entries || [], [rosterData]);
  const versions = rosterData?.versions || [];
  const days = useMemo(() => daysInMonth(year, month), [year, month]);
  const holidaySet = useMemo(() => new Set(holidays.map((h) => h.date)), [holidays]);

  const brandById = useMemo(() => new Map(brands.map((b) => [b._id, b])), [brands]);
  const processById = useMemo(() => new Map(processes.map((p) => [p._id, p])), [processes]);
  const podById = useMemo(() => new Map(pods.map((p) => [p._id, p])), [pods]);

  // Conflict lookup for cell markers
  const conflictByCell = useMemo(() => {
    const map = new Map<string, Conflict[]>();
    for (const c of conflicts) {
      const key = `${c.date}|${c.employee?._id || ''}`;
      const arr = map.get(key) || [];
      arr.push(c);
      map.set(key, arr);
      if (c.brand) {
        const bkey = `${c.date}|brand:${c.brand._id}`;
        map.set(bkey, [...(map.get(bkey) || []), c]);
      }
    }
    return map;
  }, [conflicts]);

  // Row filtering by view mode
  const rows = useMemo(() => {
    let list = employees;
    if (view === 'pod') {
      const pid = podFilter || pods[0]?._id || '';
      list = list.filter((e) => (typeof e.pod === 'object' ? e.pod?._id : e.pod) === pid);
    } else if (view === 'brand') {
      const bid = brandFilter || brands[0]?._id || '';
      const assigned = new Set(
        entries.filter((en) => en.allocations.some((a) => a.brand === bid)).map((en) => en.employee)
      );
      list = list.filter((e) => assigned.has(e._id));
    } else if (view === 'process') {
      const prid = processFilter || processes[0]?._id || '';
      const assigned = new Set(
        entries.filter((en) => en.allocations.some((a) => a.process === prid)).map((en) => en.employee)
      );
      list = list.filter((e) => assigned.has(e._id));
    } else if (view === 'employee') {
      const eid = employeeFilter || (user?.employeeId ?? '');
      list = list.filter((e) => e._id === eid);
    }
    if (search) {
      const q = search.toLowerCase();
      list = list.filter(
        (e) => e.name.toLowerCase().includes(q) || e.empCode.toLowerCase().includes(q)
      );
    }
    if (showGapsOnly) {
      const gapDates = new Set(conflicts.filter((c) => c.severity === 'blocking').map((c) => c.date));
      const withGap = new Set(
        entries.filter((en) => gapDates.has(en.date) && en.status === 'working').map((en) => en.employee)
      );
      list = list.filter((e) => withGap.has(e._id));
    }
    return list;
  }, [employees, view, podFilter, pods, brandFilter, brands, processFilter, processes, employeeFilter, user, search, showGapsOnly, entries, conflicts]);

  const entryIndex = useMemo(() => {
    const map = new Map<string, RosterEntry[]>();
    for (const entry of entries) {
      const key = `${entry.employee}|${entry.date}`;
      const day = map.get(key) ?? [];
      day.push(entry);
      map.set(key, day);
    }
    return map;
  }, [entries]);



  const statusBadge = (s: string) => (
    <Badge variant={s === 'published' ? 'success' : s === 'approved' ? 'info' : s === 'underReview' ? 'warning' : 'secondary'}>
      {s}
    </Badge>
  );

  const exportCsv = () => {
    if (!roster) return;
    void downloadCsv(`/rosters/${roster._id}/export`, `roster-${year}-${month}.csv`)
      .catch((error: Error) => toast('error', 'Export failed', error.message));
  };

  if (isLoading) {
    return <div className="space-y-3"><Skeleton className="h-10" /><Skeleton className="h-96" /></div>;
  }

  if (!roster) {
    return (
      <div className="space-y-4">
        <h1 className="text-lg font-semibold">{monthName(month)} {year} roster</h1>
        <EmptyState
          title={rosterError ? 'Could not load roster' : 'No roster for this period'}
          description={rosterError?.message ?? 'Generate a roster for this month to get started.'}
          action={isManager && !rosterError ? (
            <Button onClick={() => generate.mutate()} disabled={generate.isPending}>
              <Play className="h-4 w-4" /> {generate.isPending ? 'Generating…' : 'Generate roster'}
            </Button>
          ) : undefined}
        />
      </div>
    );
  }

  const canEdit = isManager || user?.role === 'podLead';
  const editable = canEdit && roster.status !== 'published';

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-lg font-semibold capitalize">
              {view === 'employee' ? 'Employee' : view}-wise roster
            </h1>
            {statusBadge(roster.status)}
            <Badge variant="outline">v{roster.version}</Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            {monthName(month)} {year} · {roster.metrics?.coveragePct ?? '—'}% coverage ·{' '}
            {rosterData.blockingConflicts} blocking · {rosterData.warningConflicts} warnings
            {roster.lastChangeSummary ? ` · ${roster.lastChangeSummary}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isManager && roster.status === 'draft' && (
            <Button variant="default" size="sm" onClick={() => generate.mutate()} disabled={generate.isPending}>
              <Play className="h-3.5 w-3.5" /> {generate.isPending ? 'Generating…' : 'Generate'}
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={() => revalidate.mutate()} disabled={revalidate.isPending || !editable}>
            <RefreshCw className={cn('h-3.5 w-3.5', revalidate.isPending && 'animate-spin')} /> Revalidate
          </Button>
          <Button variant="outline" size="sm" onClick={exportCsv}>
            <FileDown className="h-3.5 w-3.5" /> Export CSV
          </Button>
          {canEdit && <Link className="self-center text-sm underline" to={`/conflicts?y=${year}&m=${month}`}>View conflicts</Link>}
          {isManager && <Button variant="outline" size="sm" onClick={() => setShowVersions(true)}>
            <CalendarClock className="h-3.5 w-3.5" /> Versions
          </Button>}
          {canEdit && STATUS_FLOW[roster.status]?.filter((flow) => isManager ||
            roster.status === 'draft' || (roster.status === 'underReview' && flow.next === 'draft')).map((f) => (
            <Button
              key={f.next}
              size="sm"
              variant={f.next === 'published' ? 'success' : f.next === 'draft' ? 'secondary' : 'default'}
              onClick={() => setConfirmAction({ next: f.next, label: f.label })}
            >
              <f.icon className="h-3.5 w-3.5" /> {f.label}
            </Button>
          ))}
        </div>
      </div>

      {/* Toolbar */}
      <Card>
        <CardContent className="flex flex-wrap items-end gap-3 p-3">
          <Field label="Month" htmlFor="month" className="w-32">
            <Select id="month" value={month} onChange={(e) => { setParam('m', e.target.value); }}>
              {Array.from({ length: 12 }, (_, i) => (
                <option key={i + 1} value={i + 1}>{monthName(i + 1)}</option>
              ))}
            </Select>
          </Field>
          <Field label="Year" htmlFor="year" className="w-24">
            <Select id="year" value={year} onChange={(e) => { setParam('y', e.target.value); }}>
              {Array.from(new Set([2026, 2027, 2028, now.getFullYear(), year])).sort().map((y) => <option key={y} value={y}>{y}</option>)}
            </Select>
          </Field>
          {view === 'pod' && (
            <Field label="Pod" htmlFor="f-pod" className="w-48">
              <Select id="f-pod" value={podFilter} onChange={(e) => { setPodFilter(e.target.value); setParam('pod', e.target.value); }}>
                {pods.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
              </Select>
            </Field>
          )}
          {view === 'brand' && (
            <Field label="Brand" htmlFor="f-brand" className="w-48">
              <Select id="f-brand" value={brandFilter} onChange={(e) => { setBrandFilter(e.target.value); setParam('brand', e.target.value); }}>
                {brands.map((b) => <option key={b._id} value={b._id}>{b.name}</option>)}
              </Select>
            </Field>
          )}
          {view === 'process' && (
            <Field label="Process" htmlFor="f-process" className="w-48">
              <Select id="f-process" value={processFilter} onChange={(e) => { setProcessFilter(e.target.value); setParam('process', e.target.value); }}>
                {processes.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
              </Select>
            </Field>
          )}
          {view === 'employee' && user?.role !== 'employee' && (
            <Field label="Employee" htmlFor="f-employee" className="w-52">
              <Select id="f-employee" value={employeeFilter} onChange={(e) => { setEmployeeFilter(e.target.value); setParam('emp', e.target.value); }}>
                <option value="">Select employee…</option>
                {employees.map((e) => <option key={e._id} value={e._id}>{e.name} ({e.empCode})</option>)}
              </Select>
            </Field>
          )}
          <Field label="Search" htmlFor="f-search" className="w-44">
            <Input id="f-search" placeholder="Name or code…" value={search} onChange={(e) => setSearch(e.target.value)} />
          </Field>
          <label className="flex h-9 cursor-pointer items-center gap-2 rounded-md border border-border px-3 text-xs font-medium">
            <input type="checkbox" checked={showGapsOnly} onChange={(e) => setShowGapsOnly(e.target.checked)} className="accent-destructive" />
            Blocking gaps only
          </label>
          <div className="ml-auto flex items-center gap-3 text-[11px] text-muted-foreground">
            <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-warning" /> Holiday</span>
            <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm border-2 border-destructive" /> Blocking</span>
            <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm border-2 border-warning" /> Warning</span>
          </div>
        </CardContent>
      </Card>

      {/* Grid */}
      {rows.length === 0 ? (
        <EmptyState
          title="No employees match"
          description="Adjust the filters or generate the roster first."
          action={isManager && !roster ? <Button onClick={() => generate.mutate()}>Generate roster</Button> : undefined}
        />
      ) : (
        <RosterGrid
          rows={rows}
          days={days}
          year={year}
          month={month}
          entries={entryIndex}
          brandById={brandById}
          processById={processById}
          podById={podById}
          holidaySet={holidaySet}
          conflictByCell={conflictByCell}
          view={view}
          brandFilter={view === 'brand' ? brandFilter || brands[0]?._id || '' : ''}
          processFilter={view === 'process' ? processFilter || processes[0]?._id || '' : ''}
          onEdit={editable ? (entry, employee) => setEditing({ entry, employee }) : undefined}
        />
      )}

      {/* Legend / summary */}
      <div className="flex flex-wrap gap-2 text-[11px]">
        {(Object.keys(STATUS_LABELS)).map((s) => (
          <span key={s} className={cn('rounded border px-1.5 py-0.5', STATUS_STYLES[s])}>{STATUS_LABELS[s]}</span>
        ))}
      </div>

      {/* Entry edit dialog */}
      {editing && roster && (
        <EntryDialog
          rosterId={roster._id}
          entry={editing.entry}
          employee={editing.employee}
          brands={brands}
          processes={processes}
          readOnly={roster.status === 'published' || !canEdit}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            invalidateRoster();
          }}
        />
      )}

      {/* Status confirm */}
      <Dialog
        open={!!confirmAction}
        onClose={() => setConfirmAction(null)}
        title={confirmAction?.label || ''}
        description={`Roster ${year}-${String(month).padStart(2, '0')} · current status: ${roster.status}`}
      >
        <p className="text-sm text-muted-foreground">
          {confirmAction?.next === 'published'
            ? 'Publishing makes the roster visible to employees. Continue?'
            : confirmAction?.next === 'underReview'
              ? 'Submit this roster for review?'
              : 'Are you sure?'}
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="outline" size="sm" onClick={() => setConfirmAction(null)}>Cancel</Button>
          <Button
            size="sm"
            disabled={transition.isPending}
            onClick={() => confirmAction && transition.mutate(confirmAction.next)}
          >
            {transition.isPending ? 'Working…' : 'Confirm'}
          </Button>
        </div>
      </Dialog>

      {/* Versions */}
      <Dialog open={showVersions} onClose={() => setShowVersions(false)} title="Roster versions" wide>
        <div className="space-y-2">
          {versions.map((v) => (
            <div key={v._id} className="rounded-md border border-border p-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold">v{v.version} · {v.action}</span>
                <span className="text-muted-foreground">
                  {new Date(v.createdAt).toLocaleString('en-GB')}
                </span>
              </div>
              <p className="mt-1 text-muted-foreground">{v.changeSummary}</p>
              {v.stats && (
                <p className="mt-1 text-[11px] text-muted-foreground">
                  +{v.stats.entriesAdded ?? 0} / −{v.stats.entriesRemoved ?? 0} / ~{v.stats.entriesModified ?? 0} changed ·
                  conflicts {v.stats.conflictsBefore ?? 0} → {v.stats.conflictsAfter ?? 0}
                </p>
              )}
            </div>
          ))}
          {versions.length === 0 && <p className="text-xs text-muted-foreground">No versions recorded.</p>}
        </div>
      </Dialog>
    </div>
  );
}
