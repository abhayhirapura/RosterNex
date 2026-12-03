import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useToast } from '../components/ui/Toast';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { Card, CardContent } from '../components/ui/Card';
import { Field, Input, Select } from '../components/ui/Form';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/Table';
import { Dialog, ConfirmDialog } from '../components/ui/Dialog';
import { TableSkeleton, EmptyState } from '../components/ui/Skeleton';
import type { BrandLite, EmployeeLite, ProcessLite } from '../lib/types';

interface Assignment {
  _id: string;
  employee: { _id: string; empCode: string; name: string; status: string };
  brand: { _id: string; code: string; name: string } | null;
  process: { _id: string; code: string; name: string } | null;
  type: 'primary' | 'backup';
  startDate: string;
  endDate: string | null;
  active: boolean;
}

export function AssignmentsPage() {
  const { user } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const isManager = user?.role === 'operationsManager';
  const canDelete = isManager && !user?.email.endsWith('@rosternex.demo');
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<Assignment | null>(null);
  const [deleting, setDeleting] = useState<Assignment | null>(null);
  const [typeFilter, setTypeFilter] = useState('');
  const [form, setForm] = useState({ employeeId: '', brandId: '', processId: '', type: 'primary', startDate: '2026-12-01' });
  const [editForm, setEditForm] = useState({
    employeeId: '', brandId: '', processId: '', type: 'primary', startDate: '', endDate: '', active: true,
  });

  const { data: assignments, isLoading } = useQuery({
    queryKey: ['assignments'],
    queryFn: () => api<Assignment[]>('/assignments?limit=500'),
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

  const list = (assignments || []).filter((a) => !typeFilter || a.type === typeFilter);

  const create = useMutation({
    mutationFn: () =>
      api('/assignments', {
        method: 'POST',
        body: {
          employee: form.employeeId,
          brand: form.brandId,
          process: form.processId || null,
          type: form.type,
          startDate: form.startDate,
        },
      }),
    onSuccess: () => {
      toast('success', 'Assignment created');
      setCreating(false);
      queryClient.invalidateQueries({ queryKey: ['assignments'] });
    },
    onError: (e: Error) => toast('error', 'Create failed', e.message),
  });

  const remove = useMutation({
    mutationFn: (id: string) => api(`/assignments/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast('success', 'Assignment removed');
      setDeleting(null);
      queryClient.invalidateQueries({ queryKey: ['assignments'] });
    },
    onError: (e: Error) => toast('error', 'Delete failed', e.message),
  });

  const update = useMutation({
    mutationFn: () => api(`/assignments/${editing!._id}`, {
      method: 'PUT',
      body: {
        employee: editForm.employeeId,
        brand: editForm.brandId,
        process: editForm.processId || null,
        type: editForm.type,
        startDate: editForm.startDate,
        endDate: editForm.endDate || null,
        active: editForm.active,
      },
    }),
    onSuccess: () => {
      toast('success', 'Assignment updated');
      setEditing(null);
      queryClient.invalidateQueries({ queryKey: ['assignments'] });
    },
    onError: (e: Error) => toast('error', 'Update failed', e.message),
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold">Resource allocation</h1>
          <p className="text-xs text-muted-foreground">
            {(assignments || []).length} assignments · who can work which brand/process
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Select className="h-9 w-40" aria-label="Assignment type" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
            <option value="">All types</option>
            <option value="primary">Primary only</option>
            <option value="backup">Backup only</option>
          </Select>
          {isManager && (
            <Button size="sm" onClick={() => setCreating(true)}>
              <Plus className="h-3.5 w-3.5" /> New assignment
            </Button>
          )}
        </div>
      </div>

      <Card>
        <CardContent className="p-0">
          {isLoading ? (
            <TableSkeleton rows={8} cols={6} />
          ) : list.length === 0 ? (
            <div className="p-6"><EmptyState title="No assignments" description="Create primary and backup assignments so the engine knows who can cover which brand." /></div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Employee</TableHead>
                  <TableHead>Brand</TableHead>
                  <TableHead>Process</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Start</TableHead>
                  <TableHead>End</TableHead>
                  <TableHead>Status</TableHead>
                  {isManager && <TableHead className="text-right">Actions</TableHead>}
                  {canDelete && <TableHead className="text-right" />}
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.map((a) => (
                  <TableRow key={a._id}>
                    <TableCell>
                      <span className="font-medium">{a.employee.name}</span>
                      <span className="ml-1.5 text-[11px] text-muted-foreground">{a.employee.empCode}</span>
                    </TableCell>
                    <TableCell className="text-xs">
                      {a.brand ? <span className="font-medium">{a.brand.code}</span> : <span className="text-muted-foreground">All brands</span>}
                      {a.brand && <span className="ml-1.5 text-muted-foreground">{a.brand.name}</span>}
                    </TableCell>
                    <TableCell className="text-xs">{a.process ? a.process.code : '—'}</TableCell>
                    <TableCell>
                      <Badge variant={a.type === 'primary' ? 'success' : 'warning'}>{a.type}</Badge>
                    </TableCell>
                    <TableCell className="text-xs">{a.startDate}</TableCell>
                    <TableCell className="text-xs">{a.endDate || '—'}</TableCell>
                    <TableCell>
                      <Badge variant={a.active ? 'success' : 'secondary'}>{a.active ? 'active' : 'inactive'}</Badge>
                    </TableCell>
                    {isManager && (
                      <TableCell className="text-right">
                        <Button variant="ghost" size="sm" onClick={() => {
                          setEditing(a);
                          setEditForm({
                            employeeId: a.employee._id,
                            brandId: a.brand?._id || '',
                            processId: a.process?._id || '',
                            type: a.type,
                            startDate: a.startDate,
                            endDate: a.endDate || '',
                            active: a.active,
                          });
                        }} aria-label="Edit assignment">
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                      </TableCell>
                    )}
                    {canDelete && (
                      <TableCell className="text-right">
                        <Button variant="ghost" size="sm" onClick={() => setDeleting(a)} aria-label="Delete assignment">
                          <Trash2 className="h-3.5 w-3.5 text-destructive" />
                        </Button>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Dialog open={creating} onClose={() => setCreating(false)} title="New resource assignment" wide>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Employee" htmlFor="a-emp">
            <Select id="a-emp" value={form.employeeId} onChange={(e) => setForm({ ...form, employeeId: e.target.value })}>
              <option value="">Select…</option>
              {employees.map((e) => <option key={e._id} value={e._id}>{e.name} ({e.empCode})</option>)}
            </Select>
          </Field>
          <Field label="Brand" htmlFor="a-brand">
            <Select id="a-brand" value={form.brandId} onChange={(e) => setForm({ ...form, brandId: e.target.value })}>
              <option value="">Select a brand</option>
              {brands.map((b) => <option key={b._id} value={b._id}>{b.code} · {b.name}</option>)}
            </Select>
          </Field>
          <Field label="Process (optional)" htmlFor="a-proc">
            <Select id="a-proc" value={form.processId} onChange={(e) => setForm({ ...form, processId: e.target.value })}>
              <option value="">Any process</option>
              {processes.map((p) => <option key={p._id} value={p._id}>{p.code} · {p.name}</option>)}
            </Select>
          </Field>
          <Field label="Type" htmlFor="a-type">
            <Select id="a-type" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
              <option value="primary">primary</option>
              <option value="backup">backup</option>
            </Select>
          </Field>
          <Field label="Start date" htmlFor="a-start">
            <input
              id="a-start"
              type="date"
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm shadow-sm"
              value={form.startDate}
              onChange={(e) => setForm({ ...form, startDate: e.target.value })}
            />
          </Field>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="outline" size="sm" onClick={() => setCreating(false)}>Cancel</Button>
          <Button size="sm" disabled={create.isPending || !form.employeeId || !form.brandId || !form.startDate} onClick={() => create.mutate()}>
            {create.isPending ? 'Creating…' : 'Create'}
          </Button>
        </div>
      </Dialog>

      <Dialog open={!!editing} onClose={() => setEditing(null)} title="Edit resource assignment" wide>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Employee" htmlFor="edit-a-emp">
            <Select id="edit-a-emp" value={editForm.employeeId} onChange={(e) => setEditForm({ ...editForm, employeeId: e.target.value })}>
              <option value="">Select…</option>
              {employees.map((e) => <option key={e._id} value={e._id}>{e.name} ({e.empCode})</option>)}
            </Select>
          </Field>
          <Field label="Brand" htmlFor="edit-a-brand">
            <Select id="edit-a-brand" value={editForm.brandId} onChange={(e) => setEditForm({ ...editForm, brandId: e.target.value })}>
              <option value="">Select a brand</option>
              {brands.map((b) => <option key={b._id} value={b._id}>{b.code} · {b.name}</option>)}
            </Select>
          </Field>
          <Field label="Process (optional)" htmlFor="edit-a-proc">
            <Select id="edit-a-proc" value={editForm.processId} onChange={(e) => setEditForm({ ...editForm, processId: e.target.value })}>
              <option value="">Any process</option>
              {processes.map((p) => <option key={p._id} value={p._id}>{p.code} · {p.name}</option>)}
            </Select>
          </Field>
          <Field label="Type" htmlFor="edit-a-type">
            <Select id="edit-a-type" value={editForm.type} onChange={(e) => setEditForm({ ...editForm, type: e.target.value })}>
              <option value="primary">primary</option>
              <option value="backup">backup</option>
            </Select>
          </Field>
          <Field label="Start date" htmlFor="edit-a-start">
            <Input id="edit-a-start" type="date" value={editForm.startDate}
              onChange={(e) => setEditForm({ ...editForm, startDate: e.target.value })} />
          </Field>
          <Field label="End date" htmlFor="edit-a-end">
            <Input id="edit-a-end" type="date" value={editForm.endDate}
              onChange={(e) => setEditForm({ ...editForm, endDate: e.target.value })} />
          </Field>
          <label className="self-end text-sm">
            <input type="checkbox" checked={editForm.active}
              onChange={(e) => setEditForm({ ...editForm, active: e.target.checked })} /> Active assignment
          </label>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="outline" size="sm" onClick={() => setEditing(null)}>Cancel</Button>
          <Button size="sm" disabled={update.isPending || !editForm.employeeId || !editForm.brandId || !editForm.startDate}
            onClick={() => update.mutate()}>
            {update.isPending ? 'Saving…' : 'Save'}
          </Button>
        </div>
      </Dialog>

      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        onConfirm={() => deleting && remove.mutate(deleting._id)}
        title="Delete assignment"
        message={`Remove ${deleting?.employee.name}'s ${deleting?.type} assignment for ${deleting?.brand?.name ?? 'all brands'}? This can affect future roster generation.`}
        confirmLabel="Delete"
        destructive
        busy={remove.isPending}
      />
    </div>
  );
}
