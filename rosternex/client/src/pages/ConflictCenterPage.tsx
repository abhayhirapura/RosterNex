import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ShieldCheck, Filter, Sparkles, CheckCircle2, RefreshCw } from 'lucide-react';
import { api, apiWithMeta } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useToast } from '../components/ui/Toast';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../components/ui/Card';
import { Field, Select, Input } from '../components/ui/Form';
import { Dialog } from '../components/ui/Dialog';
import { EmptyState, TableSkeleton } from '../components/ui/Skeleton';
import { useSearchParams } from 'react-router-dom';
import type { Conflict } from '../lib/types';
import { cn, fmtDate } from '../lib/utils';

interface RosterLite {
  _id: string;
  year: number;
  month: number;
  status: string;
}

export function ConflictCenterPage() {
  const { user } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const canEdit = user?.role === 'operationsManager' || user?.role === 'podLead';

  const [params, setParams] = useSearchParams();
  const now = new Date();
  const year = Number(params.get('y')) || now.getFullYear();
  const month = Number(params.get('m')) || now.getMonth() + 1;
  const setPeriod = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    next.set(key, value);
    setParams(next);
  };
  const [severity, setSeverity] = useState('');
  const [type, setType] = useState('');
  const [brandFilter, setBrandFilter] = useState('');
  const [employeeFilter, setEmployeeFilter] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [search, setSearch] = useState('');
  const [applying, setApplying] = useState<{ conflict: Conflict; employeeId: string; name: string } | null>(null);
  const [recommendFor, setRecommendFor] = useState<Conflict | null>(null);

  const { data: rosterResp, isLoading: rosterLoading, error: rosterError } = useQuery({
    queryKey: ['roster', year, month],
    queryFn: () => api<{ roster: RosterLite }>(`/rosters/by-month?year=${year}&month=${month}`),
    retry: false,
  });

  const roster = rosterResp?.roster;

  const { data: conflicts, isLoading, error: conflictsError } = useQuery({
    queryKey: ['conflicts', roster?._id],
    enabled: !!roster,
    queryFn: () =>
      apiWithMeta<Conflict[]>(`/rosters/${roster!._id}/conflicts?limit=500`).then((r) => r.data),
  });

  const { data: brands = [] } = useQuery({
    queryKey: ['brands'],
    queryFn: () => api<{ _id: string; code: string; name: string }[]>('/brands?limit=200'),
  });
  const { data: employees = [] } = useQuery({
    queryKey: ['employees', 'all'],
    queryFn: () => api<{ _id: string; name: string; empCode: string }[]>('/employees?limit=200'),
  });
  const empNameById = useMemo(
    () => new Map(employees.map((e) => [e._id, e.name])),
    [employees]
  );

  const filtered = useMemo(() => {
    let list = conflicts || [];
    if (severity) list = list.filter((c) => c.severity === severity);
    if (type) list = list.filter((c) => c.type === type);
    if (brandFilter) list = list.filter((c) => c.brand?._id === brandFilter);
    if (employeeFilter) list = list.filter((c) => c.employee?._id === employeeFilter);
    if (dateFilter) list = list.filter((c) => c.date === dateFilter);
    if (search) {
      const q = search.toLowerCase();
      list = list.filter(
        (c) =>
          c.message.toLowerCase().includes(q) ||
          (c.employee?.name || '').toLowerCase().includes(q) ||
          (c.brand?.name || '').toLowerCase().includes(q)
      );
    }
    return list;
  }, [conflicts, severity, type, brandFilter, employeeFilter, dateFilter, search]);

  const blocking = (conflicts || []).filter((c) => c.severity === 'blocking');
  const warnings = (conflicts || []).filter((c) => c.severity === 'warning');
  const types = [...new Set((conflicts || []).map((c) => c.type))];

  const applyBackup = useMutation({
    mutationFn: () => {
      const c = applying!.conflict;
      return api(`/rosters/${roster!._id}/backup`, {
        method: 'POST',
        body: {
          date: c.date,
          brandId: c.brand?._id,
          processId: c.process?._id,
          shiftCode: c.shiftCode || 'GEN',
          employeeId: applying!.employeeId,
          asBackup: true,
        },
      });
    },
    onSuccess: () => {
      toast('success', 'Backup applied', `${applying?.name} now covers this demand`);
      setApplying(null);
      queryClient.invalidateQueries({ queryKey: ['conflicts', roster?._id] });
      queryClient.invalidateQueries({ queryKey: ['roster', year, month] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (e: Error) => toast('error', 'Apply failed', e.message),
  });

  const revalidate = useMutation({
    mutationFn: () => api(`/rosters/${roster!._id}/revalidate`, { method: 'POST' }),
    onSuccess: () => {
      toast('success', 'Revalidated', 'Conflicts recomputed against current data');
      queryClient.invalidateQueries({ queryKey: ['conflicts', roster?._id] });
      queryClient.invalidateQueries({ queryKey: ['roster', year, month] });
    },
    onError: (e: Error) => toast('error', 'Revalidation failed', e.message),
  });

  interface RawCandidate {
    employeeId: string;
    score: number;
    reasons: string[];
    employee?: { id: string; code: string; name: string } | null;
  }

  const recommend = useMutation({
    mutationFn: (c: Conflict) =>
      api<RawCandidate[]>(`/rosters/${roster!._id}/recommend?year=${year}&month=${month}`, {
        method: 'POST',
        body: {
          date: c.date,
          brandId: c.brand?._id,
          processId: c.process?._id,
          shiftCode: c.shiftCode || 'GEN',
        },
      }),
    onSuccess: (list, c) => {
      const mapped = list.map((r) => ({
        employeeId: r.employeeId,
        employeeName: r.employee?.name ?? empNameById.get(r.employeeId) ?? r.employeeId,
        empCode: r.employee?.code ?? '',
        podCode: '',
        score: r.score,
        reasons: r.reasons,
      }));
      setRecommendFor({ ...c, suggestedBackups: mapped });
    },
    onError: (e: Error) => toast('error', 'Recommendation failed', e.message),
  });

  const typeLabels: Record<string, string> = {
    uncoveredCoverage: 'Uncovered coverage',
    zeroAvailableStaff: 'No available staff',
    insufficientStaffing: 'Insufficient staffing',
    overlappingShifts: 'Overlapping shifts',
    capacityExceeded: 'Capacity exceeded',
    assignedOnLeave: 'Assigned on leave',
    assignedOnCompOff: 'Assigned on comp-off',
    invalidSkill: 'Skill mismatch',
    invalidAssignment: 'Invalid assignment',
    weeklyOffViolation: 'Weekly-off violation',
    preferenceViolation: 'Preference violation',
    inactiveReference: 'Inactive reference',
    lockedEntryConflict: 'Locked entry conflict',
    availabilityViolation: 'Availability violation',
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-lg font-semibold">Conflict center</h1>
            {roster && <Badge variant="outline">{roster.year}-{String(roster.month).padStart(2, '0')}</Badge>}
          </div>
          <p className="text-xs text-muted-foreground">
            {blocking.length} blocking · {warnings.length} warnings ·{' '}
            {filtered.length} shown
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Select className="h-9 w-32" aria-label="Month" value={month} onChange={(e) => setPeriod('m', e.target.value)}>
            {Array.from({ length: 12 }, (_, i) => (
              <option key={i + 1} value={i + 1}>
                {new Date(2026, i, 1).toLocaleDateString('en-GB', { month: 'long' })}
              </option>
            ))}
          </Select>
          <Select className="h-9 w-24" aria-label="Year" value={year} onChange={(e) => setPeriod('y', e.target.value)}>
            {Array.from(new Set([2026, 2027, 2028, now.getFullYear(), year])).sort().map((y) => <option key={y}>{y}</option>)}
          </Select>
          {canEdit && roster && (
            <Button size="sm" variant="outline" disabled={revalidate.isPending || roster.status === 'published'} onClick={() => revalidate.mutate()}>
              <RefreshCw className={cn('h-3.5 w-3.5', revalidate.isPending && 'animate-spin')} /> Revalidate
            </Button>
          )}
        </div>
      </div>

      {(rosterError || conflictsError) && <p role="alert">{(rosterError || conflictsError)?.message}</p>}

      {/* Summary cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card className={cn('border-destructive/30', blocking.length > 0 && 'bg-destructive/5')}>
          <CardContent className="flex items-center gap-3 p-4">
            <AlertTriangle className="h-5 w-5 text-destructive" />
            <div>
              <p className="text-xl font-semibold">{blocking.length}</p>
              <p className="text-[11px] text-muted-foreground">Blocking</p>
            </div>
          </CardContent>
        </Card>
        <Card className={cn('border-warning/30', warnings.length > 0 && 'bg-warning/5')}>
          <CardContent className="flex items-center gap-3 p-4">
            <AlertTriangle className="h-5 w-5 text-warning" />
            <div>
              <p className="text-xl font-semibold">{warnings.length}</p>
              <p className="text-[11px] text-muted-foreground">Warnings</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center gap-3 p-4">
            <ShieldCheck className="h-5 w-5 text-success" />
            <div>
              <p className="text-xl font-semibold">{(conflicts || []).length - blocking.length - warnings.length}</p>
              <p className="text-[11px] text-muted-foreground">Resolved / other</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center gap-3 p-4">
            <Filter className="h-5 w-5 text-primary" />
            <div>
              <p className="text-xl font-semibold">{filtered.length}</p>
              <p className="text-[11px] text-muted-foreground">Matching filters</p>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Filters */}
      <Card>
        <CardContent className="flex flex-wrap items-end gap-3 p-3">
          <Field label="Severity" htmlFor="c-severity" className="w-36">
            <Select id="c-severity" value={severity} onChange={(e) => setSeverity(e.target.value)}>
              <option value="">All severities</option>
              <option value="blocking">Blocking</option>
              <option value="warning">Warning</option>
            </Select>
          </Field>
          <Field label="Type" htmlFor="c-type" className="w-44">
            <Select id="c-type" value={type} onChange={(e) => setType(e.target.value)}>
              <option value="">All types</option>
              {types.map((t) => <option key={t} value={t}>{typeLabels[t] || t}</option>)}
            </Select>
          </Field>
          <Field label="Brand" htmlFor="c-brand" className="w-44">
            <Select id="c-brand" value={brandFilter} onChange={(e) => setBrandFilter(e.target.value)}>
              <option value="">All brands</option>
              {brands.map((b) => <option key={b._id} value={b._id}>{b.code} · {b.name}</option>)}
            </Select>
          </Field>
          <Field label="Employee" htmlFor="c-employee" className="w-48">
            <Select id="c-employee" value={employeeFilter} onChange={(e) => setEmployeeFilter(e.target.value)}>
              <option value="">All employees</option>
              {employees.map((e) => <option key={e._id} value={e._id}>{e.name}</option>)}
            </Select>
          </Field>
          <Field label="Date" className="w-40">
            <input
              type="date"
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
            />
          </Field>
          <Field label="Search" htmlFor="c-search" className="flex-1 min-w-[180px]">
            <Input id="c-search" placeholder="Message, employee, brand…" value={search} onChange={(e) => setSearch(e.target.value)} />
          </Field>
          {(severity || type || brandFilter || employeeFilter || dateFilter || search) && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => { setSeverity(''); setType(''); setBrandFilter(''); setEmployeeFilter(''); setDateFilter(''); setSearch(''); }}
            >
              Clear
            </Button>
          )}
        </CardContent>
      </Card>

      {/* List */}
      <Card>
        <CardHeader>
          <CardTitle>Conflicts</CardTitle>
          <CardDescription>
            Blocking conflicts prevent publishing. Suggested backups are explainable — ranked by primary fit, pod, fairness and availability.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {rosterLoading || isLoading ? (
            <TableSkeleton rows={8} cols={5} />
          ) : !roster ? (
            <div className="p-6">
              <EmptyState title="No roster for this period" description="Generate a roster first — conflicts appear after generation or revalidation." />
            </div>
          ) : filtered.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={<CheckCircle2 className="h-8 w-8 text-success" />}
                title={blocking.length === 0 ? 'No blocking conflicts 🎉' : 'No conflicts match'}
                description={blocking.length === 0 ? 'This roster is safe to publish.' : 'Adjust your filters.'}
              />
            </div>
          ) : (
            <div className="divide-y divide-border">
              {filtered.map((c) => (
                <div key={c._id} className={cn('flex flex-wrap items-start gap-3 px-5 py-3.5', c.severity === 'blocking' && 'bg-destructive/5')}>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={c.severity === 'blocking' ? 'destructive' : 'warning'}>{c.severity}</Badge>
                      <Badge variant="muted">{typeLabels[c.type] || c.type}</Badge>
                      <span className="text-xs font-medium text-muted-foreground">{fmtDate(c.date)}</span>
                      {c.employee && (
                        <span className="text-xs font-medium">{c.employee.name}</span>
                      )}
                      {c.brand && <span className="text-xs text-muted-foreground">{c.brand.code}</span>}
                      {c.shiftCode && <Badge variant="outline">{c.shiftCode}</Badge>}
                    </div>
                    <p className="mt-1 text-sm">{c.message}</p>
                    {c.resolution && <p className="mt-0.5 text-xs text-muted-foreground">{c.resolution}</p>}
                    {(c.requiredStaffing != null && c.actualStaffing != null) && (
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        required {c.requiredStaffing} · actual {c.actualStaffing}
                      </p>
                    )}
                    {c.suggestedBackups && c.suggestedBackups.length > 0 && !recommendFor && c.brand && c.process && (
                      <div className="mt-2 flex flex-wrap gap-2">
                        {c.suggestedBackups.slice(0, 3).map((b) => {
                          const bEmpId = typeof b.employee === 'string' ? b.employee : (b.employee as { _id?: string })?._id ?? (b as { employeeId?: string }).employeeId ?? '';
                          const bName = empNameById.get(bEmpId) || (b as { employeeName?: string }).employeeName || 'Unknown';
                          return (
                            <Button key={bEmpId + String(b.score)} size="sm" variant="outline" disabled={!canEdit}
                              onClick={() => setApplying({ conflict: c, employeeId: bEmpId, name: bName })}>
                              <Sparkles className="h-3 w-3" /> {bName} ({b.score > 0 ? `+${b.score}` : b.score})
                            </Button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                  <div className="flex shrink-0 flex-col gap-1.5 sm:flex-row">
                    {canEdit && c.brand && c.process && (
                      <Button size="sm" variant="outline" disabled={recommend.isPending && recommend.variables?._id === c._id}
                        onClick={() => recommend.mutate(c)}>
                        <Sparkles className="h-3.5 w-3.5" /> Recommend backup
                      </Button>
                    )}
                    {c.resolved && <Badge variant="success">resolved</Badge>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Recommend dialog */}
      <Dialog
        open={!!recommendFor}
        onClose={() => setRecommendFor(null)}
        title="Suggested backups"
        description={recommendFor ? `${recommendFor.message}` : ''}
        wide
      >
        <div className="space-y-2">
          {(recommendFor?.suggestedBackups || []).length === 0 && (
            <p className="text-sm text-muted-foreground">No eligible backups found for this demand.</p>
          )}
          {(recommendFor?.suggestedBackups || []).map((b) => (
            <div key={b.employeeId} className="flex items-center justify-between gap-3 rounded-md border border-border p-3">
              <div className="min-w-0">
                <p className="text-sm font-medium">
                  {b.employeeName} <span className="text-xs font-normal text-muted-foreground">({b.empCode})</span>
                  {b.podCode && <Badge variant="muted" className="ml-1.5">{b.podCode}</Badge>}
                </p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">{b.reasons.join(' · ')}</p>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant={b.score > 0 ? 'success' : 'secondary'}>score {b.score}</Badge>
                {canEdit && (
                  <Button size="sm" disabled={applyBackup.isPending}
                    onClick={() => {
                      if (!recommendFor) return;
                      setApplying({ conflict: recommendFor, employeeId: b.employeeId ?? '', name: b.employeeName ?? 'Unknown' });
                      setRecommendFor(null);
                    }}>
                    Apply
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      </Dialog>

      {/* Apply confirm */}
      <Dialog
        open={!!applying}
        onClose={() => setApplying(null)}
        title="Apply backup"
        description={applying ? `${applying.conflict.message}` : ''}
      >
        <p className="text-sm text-muted-foreground">
          Replace with <span className="font-medium text-foreground">{applying?.name}</span> on{' '}
          {applying ? fmtDate(applying.conflict.date) : ''}? The entry is revalidated immediately and the change is audited.
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="outline" size="sm" onClick={() => setApplying(null)}>Cancel</Button>
          <Button size="sm" disabled={applyBackup.isPending} onClick={() => applyBackup.mutate()}>
            {applyBackup.isPending ? 'Applying…' : 'Apply backup'}
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
