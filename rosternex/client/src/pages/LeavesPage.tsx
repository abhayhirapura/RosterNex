import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Check, X, CalendarOff } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useToast } from '../components/ui/Toast';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../components/ui/Card';
import { Field, Select, Textarea } from '../components/ui/Form';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/Table';
import { Dialog } from '../components/ui/Dialog';
import { TableSkeleton, EmptyState } from '../components/ui/Skeleton';
import type { EmployeeLite } from '../lib/types';
import { cn } from '../lib/utils';

interface Leave {
  _id: string;
  employee: { _id: string; empCode: string; name: string };
  startDate: string;
  endDate: string;
  type: string;
  status: string;
  reason: string;
  halfDayStart?: boolean;
  halfDayEnd?: boolean;
  decisionNote?: string;
}

interface CompOff {
  _id: string;
  employee: { _id: string; empCode: string; name: string };
  date: string;
  status: string;
  reason: string;
  againstLeave?: string | null;
}

const STATUS_VARIANT: Record<string, 'success' | 'warning' | 'destructive' | 'secondary'> = {
  approved: 'success',
  pending: 'warning',
  rejected: 'destructive',
  cancelled: 'secondary',
};

export function LeavesPage() {
  const { user } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const canDecide = user?.role === 'operationsManager' || user?.role === 'podLead';
  const [tab, setTab] = useState<'leave' | 'comp'>('leave');
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({
    employeeId: user?.employeeId || '', type: 'planned',
    startDate: '2026-12-22', endDate: '2026-12-22', reason: '',
  });
  const [compForm, setCompForm] = useState({
    employeeId: user?.employeeId || '', date: '2026-12-15', reason: 'Weekend work comp-off',
  });
  const [decision, setDecision] = useState<{ leave: Leave; action: 'approve' | 'reject' | 'cancel' } | null>(null);
  const [note, setNote] = useState('');

  const { data: leaves, isLoading: leavesLoading } = useQuery({
    queryKey: ['leaves'],
    queryFn: () => api<Leave[]>('/leaves?limit=200'),
  });
  const { data: compOffs, isLoading: compLoading } = useQuery({
    queryKey: ['comp-offs'],
    queryFn: () => api<CompOff[]>('/comp-offs?limit=200'),
  });
  const { data: employees = [] } = useQuery({
    queryKey: ['employees', 'all'],
    queryFn: () => api<EmployeeLite[]>('/employees?limit=200'),
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['leaves'] });
    queryClient.invalidateQueries({ queryKey: ['comp-offs'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    queryClient.invalidateQueries({ queryKey: ['roster'] });
    queryClient.invalidateQueries({ queryKey: ['conflicts'] });
  };

  const createLeave = useMutation({
    mutationFn: () =>
      api('/leaves', {
        method: 'POST',
        body: {
          employee: form.employeeId || user?.employeeId,
          type: form.type, startDate: form.startDate, endDate: form.endDate, reason: form.reason,
        },
      }),
    onSuccess: () => {
      toast('success', 'Leave request submitted');
      setCreating(false);
      invalidate();
    },
    onError: (e: Error) => toast('error', 'Request failed', e.message),
  });

  const createComp = useMutation({
    mutationFn: () =>
      api('/comp-offs', {
        method: 'POST',
        body: { employee: compForm.employeeId || user?.employeeId, date: compForm.date, reason: compForm.reason },
      }),
    onSuccess: () => {
      toast('success', 'Comp-off requested');
      invalidate();
    },
    onError: (e: Error) => toast('error', 'Request failed', e.message),
  });

  const decide = useMutation({
    mutationFn: () =>
      api(`/leaves/${decision!.leave._id}/${decision!.action === 'cancel' && !canDecide ? 'cancel' : 'decision'}`, {
        method: 'POST',
        body: { status: decision!.action === 'approve' ? 'approved' : decision!.action === 'reject' ? 'rejected' : 'cancelled', note },
      }),
    onSuccess: (_r, vars) => {
      toast('success', `Leave ${decision!.action === 'approve' ? 'approved' : decision!.action === 'reject' ? 'rejected' : 'cancelled'}`);
      void vars;
      setDecision(null);
      setNote('');
      invalidate();
    },
    onError: (e: Error) => toast('error', 'Decision failed', e.message),
  });

  const decideComp = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'approve' | 'reject' }) =>
      api(`/comp-offs/${id}/decision`, {
        method: 'POST',
        body: { status: action === 'approve' ? 'approved' : 'rejected' },
      }),
    onSuccess: () => {
      toast('success', 'Comp-off decision saved');
      invalidate();
    },
    onError: (e: Error) => toast('error', 'Decision failed', e.message),
  });

  const isLoading = leavesLoading || compLoading;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold">Leave & time-off</h1>
          <p className="text-xs text-muted-foreground">
            {(leaves || []).length} leave requests · {(compOffs || []).length} comp-offs
          </p>
        </div>
        <Button size="sm" onClick={() => setCreating(true)}>
          <Plus className="h-3.5 w-3.5" /> New request
        </Button>
      </div>

      <div className="flex gap-1 rounded-md border border-border bg-muted p-1">
        <button
          onClick={() => setTab('leave')}
          className={cn('flex-1 rounded px-3 py-1.5 text-xs font-medium', tab === 'leave' ? 'bg-background shadow-sm' : 'text-muted-foreground')}
        >
          Leave requests
        </button>
        <button
          onClick={() => setTab('comp')}
          className={cn('flex-1 rounded px-3 py-1.5 text-xs font-medium', tab === 'comp' ? 'bg-background shadow-sm' : 'text-muted-foreground')}
        >
          Comp-offs
        </button>
      </div>

      {tab === 'leave' && (
        <Card>
          <CardContent className="p-0">
            {isLoading ? (
              <TableSkeleton rows={6} cols={6} />
            ) : (leaves || []).length === 0 ? (
              <div className="p-6"><EmptyState icon={<CalendarOff className="h-8 w-8" />} title="No leave requests" /></div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Employee</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Dates</TableHead>
                    <TableHead>Reason</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Decision</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(leaves || []).map((l) => (
                    <TableRow key={l._id}>
                      <TableCell>
                        <span className="font-medium">{l.employee.name}</span>
                        <span className="ml-1.5 text-[11px] text-muted-foreground">{l.employee.empCode}</span>
                      </TableCell>
                      <TableCell><Badge variant="muted">{l.type}</Badge></TableCell>
                      <TableCell className="text-xs">
                        {l.startDate}{l.startDate !== l.endDate ? ` → ${l.endDate}` : ''}
                      </TableCell>
                      <TableCell className="max-w-[220px] truncate text-xs text-muted-foreground">{l.reason}</TableCell>
                      <TableCell><Badge variant={STATUS_VARIANT[l.status] || 'secondary'}>{l.status}</Badge></TableCell>
                      <TableCell className="text-right">
                        {l.status === 'pending' && (canDecide || l.employee._id === user?.employeeId) ? (
                          <div className="flex justify-end gap-1">
                            {canDecide && <><Button size="sm" variant="success" disabled={user?.role === 'podLead' && l.employee._id === user.employeeId} onClick={() => setDecision({ leave: l, action: 'approve' })}>
                              <Check className="h-3.5 w-3.5" /> Approve
                            </Button>
                            <Button size="sm" variant="destructive" onClick={() => setDecision({ leave: l, action: 'reject' })}>
                              <X className="h-3.5 w-3.5" /> Reject
                            </Button></>}
                            <Button size="sm" variant="outline" onClick={() => setDecision({ leave: l, action: 'cancel' })}>Cancel request</Button>
                          </div>
                        ) : (
                          <span className="text-[11px] text-muted-foreground">{l.decisionNote || '—'}</span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      )}

      {tab === 'comp' && (
        <div className="grid gap-4 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle>Comp-off requests</CardTitle>
              <CardDescription>Time off earned from weekend / holiday work</CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              {isLoading ? (
                <TableSkeleton rows={4} cols={5} />
              ) : (compOffs || []).length === 0 ? (
                <div className="p-6"><EmptyState title="No comp-offs" /></div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Employee</TableHead>
                      <TableHead>Date</TableHead>
                      <TableHead>Reason</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Decision</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(compOffs || []).map((c) => (
                      <TableRow key={c._id}>
                        <TableCell className="font-medium">{c.employee.name}</TableCell>
                        <TableCell className="text-xs">{c.date}</TableCell>
                        <TableCell className="text-xs text-muted-foreground">{c.reason}</TableCell>
                        <TableCell><Badge variant={STATUS_VARIANT[c.status] || 'secondary'}>{c.status}</Badge></TableCell>
                        <TableCell className="text-right">
                          {canDecide && c.status === 'pending' ? (
                            <div className="flex justify-end gap-1">
                              <Button size="sm" variant="success" onClick={() => decideComp.mutate({ id: c._id, action: 'approve' })}>
                                <Check className="h-3.5 w-3.5" /> Approve
                              </Button>
                              <Button size="sm" variant="destructive" onClick={() => decideComp.mutate({ id: c._id, action: 'reject' })}>
                                <X className="h-3.5 w-3.5" /> Reject
                              </Button>
                            </div>
                          ) : (
                            <span className="text-[11px] text-muted-foreground">—</span>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Request comp-off</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <Field label="Employee" htmlFor="c-emp">
                <Select id="c-emp" value={compForm.employeeId} onChange={(e) => setCompForm({ ...compForm, employeeId: e.target.value })}>
                  <option value="">Myself</option>
                  {employees.map((em) => <option key={em._id} value={em._id}>{em.name}</option>)}
                </Select>
              </Field>
              <Field label="Date" htmlFor="c-date">
                <input
                  id="c-date" type="date"
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                  value={compForm.date}
                  onChange={(e) => setCompForm({ ...compForm, date: e.target.value })}
                />
              </Field>
              <Field label="Reason" htmlFor="c-reason">
                <Textarea id="c-reason" value={compForm.reason} onChange={(e) => setCompForm({ ...compForm, reason: e.target.value })} />
              </Field>
              <Button className="w-full" size="sm" disabled={createComp.isPending} onClick={() => createComp.mutate()}>
                {createComp.isPending ? 'Submitting…' : 'Submit request'}
              </Button>
            </CardContent>
          </Card>
        </div>
      )}

      {/* New leave dialog */}
      <Dialog open={creating} onClose={() => setCreating(false)} title="New leave request" wide>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Employee" htmlFor="l-emp">
            <Select id="l-emp" value={form.employeeId} onChange={(e) => setForm({ ...form, employeeId: e.target.value })}>
              <option value="">Myself</option>
              {employees.map((em) => <option key={em._id} value={em._id}>{em.name} ({em.empCode})</option>)}
            </Select>
          </Field>
          <Field label="Type" htmlFor="l-type">
            <Select id="l-type" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
              {['planned', 'sick', 'unpaid', 'other'].map((t) => <option key={t}>{t}</option>)}
            </Select>
          </Field>
          <Field label="Start date" htmlFor="l-start">
            <input id="l-start" type="date" className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} />
          </Field>
          <Field label="End date" htmlFor="l-end">
            <input id="l-end" type="date" className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm" value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} />
          </Field>
          <div className="sm:col-span-2">
            <Field label="Reason" htmlFor="l-reason">
              <Textarea id="l-reason" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
            </Field>
          </div>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="outline" size="sm" onClick={() => setCreating(false)}>Cancel</Button>
          <Button size="sm" disabled={createLeave.isPending || !form.reason} onClick={() => createLeave.mutate()}>
            {createLeave.isPending ? 'Submitting…' : 'Submit'}
          </Button>
        </div>
      </Dialog>

      {/* Decision dialog */}
      <Dialog
        open={!!decision}
        onClose={() => setDecision(null)}
        title={`${decision?.action === 'approve' ? 'Approve' : decision?.action === 'reject' ? 'Reject' : 'Cancel'} leave`}
        description={decision ? `${decision.leave.employee.name} · ${decision.leave.startDate} → ${decision.leave.endDate}` : ''}
      >
        <Field label="Decision note" htmlFor="d-note">
          <Textarea id="d-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional note…" />
        </Field>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="outline" size="sm" onClick={() => setDecision(null)}>Cancel</Button>
          <Button
            size="sm"
            variant={decision?.action === 'approve' ? 'success' : 'destructive'}
            disabled={decide.isPending}
            onClick={() => decide.mutate()}
          >
            {decide.isPending ? 'Working…' : 'Confirm'}
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
