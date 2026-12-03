import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Search, Pencil } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useToast } from '../components/ui/Toast';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { Card, CardContent } from '../components/ui/Card';
import { Field, Input, Select } from '../components/ui/Form';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/Table';
import { Dialog } from '../components/ui/Dialog';
import { EmptyState, TableSkeleton } from '../components/ui/Skeleton';
import type { EmployeeLite, PodLite } from '../lib/types';

interface FormState {
  name: string; email: string; empCode: string; jobTitle: string;
  podId: string; status: string; dailyCapacity: string; maxBrandsPerDay: string;
}

const empty: FormState = {
  name: '', email: '', empCode: '', jobTitle: '', podId: '',
  status: 'active', dailyCapacity: '3', maxBrandsPerDay: '3',
};

export function EmployeesPage() {
  const { user } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const isManager = user?.role === 'operationsManager';
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<EmployeeLite | 'new' | null>(null);
  const [form, setForm] = useState<FormState>(empty);

  const { data: employees, isLoading } = useQuery({
    queryKey: ['employees', 'all'],
    queryFn: () => api<EmployeeLite[]>('/employees?limit=200'),
  });
  const { data: pods = [] } = useQuery({
    queryKey: ['pods'],
    queryFn: () => api<PodLite[]>('/pods'),
  });

  const list = (employees || []).filter((e) => {
    const q = search.toLowerCase();
    return !q || e.name.toLowerCase().includes(q) || e.empCode.toLowerCase().includes(q) ||
      (e.email || '').toLowerCase().includes(q);
  });

  const openEdit = (emp: EmployeeLite | 'new') => {
    setEditing(emp);
    if (emp === 'new') setForm(empty);
    else
      setForm({
        name: emp.name, email: emp.email || '', empCode: emp.empCode, jobTitle: emp.jobTitle || '',
        podId: typeof emp.pod === 'object' && emp.pod ? emp.pod._id : '',
        status: emp.status || 'active',
        dailyCapacity: String(emp.dailyCapacity ?? 3),
        maxBrandsPerDay: String((emp as { maxBrandsPerDay?: number }).maxBrandsPerDay ?? 3),
      });
  };

  const save = useMutation({
    mutationFn: () => {
      const body = {
        ...form,
        pod: form.podId,
        dailyCapacity: Number(form.dailyCapacity),
        maxBrandsPerDay: Number(form.maxBrandsPerDay),
      };
      if (editing === 'new') return api('/employees', { method: 'POST', body });
      return api(`/employees/${(editing as EmployeeLite)._id}`, { method: 'PUT', body });
    },
    onSuccess: () => {
      toast('success', editing === 'new' ? 'Employee created' : 'Employee updated');
      setEditing(null);
      queryClient.invalidateQueries({ queryKey: ['employees'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (e: Error) => toast('error', 'Save failed', e.message),
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold">Employees</h1>
          <p className="text-xs text-muted-foreground">
            {(employees || []).length} total · {list.length} shown
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              className="h-9 w-56 pl-8"
              placeholder="Search name, code, email…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          {isManager && (
            <Button size="sm" onClick={() => openEdit('new')}>
              <Plus className="h-3.5 w-3.5" /> New employee
            </Button>
          )}
        </div>
      </div>

      <Card>
        <CardContent className="p-0">
          {isLoading ? (
            <TableSkeleton rows={8} cols={6} />
          ) : list.length === 0 ? (
            <div className="p-6">
              <EmptyState title="No employees found" description="Try a different search." />
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Code</TableHead>
                  <TableHead>Name</TableHead>
                  <TableHead>Pod</TableHead>
                  <TableHead>Job title</TableHead>
                  <TableHead>Skills</TableHead>
                  <TableHead>Capacity</TableHead>
                  <TableHead>Status</TableHead>
                  {isManager && <TableHead className="text-right">Actions</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.map((e) => (
                  <TableRow key={e._id}>
                    <TableCell className="font-mono text-xs">{e.empCode}</TableCell>
                    <TableCell className="font-medium">{e.name}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {typeof e.pod === 'object' && e.pod ? e.pod.name : '—'}
                    </TableCell>
                    <TableCell className="text-xs">{e.jobTitle || '—'}</TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1">
                        {(e.skills || []).slice(0, 4).map((s) => (
                          <Badge key={s._id} variant="muted">{s.code}</Badge>
                        ))}
                        {(e.skills || []).length > 4 && (
                          <Badge variant="muted">+{(e.skills || []).length - 4}</Badge>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="text-xs">{e.dailyCapacity ?? '—'}u/day</TableCell>
                    <TableCell>
                      <Badge variant={e.status === 'active' ? 'success' : 'secondary'}>{e.status}</Badge>
                    </TableCell>
                    {isManager && (
                      <TableCell className="text-right">
                        <Button variant="ghost" size="sm" onClick={() => openEdit(e)}>
                          <Pencil className="h-3.5 w-3.5" /> Edit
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

      <Dialog
        open={!!editing}
        onClose={() => setEditing(null)}
        title={editing === 'new' ? 'New employee' : 'Edit employee'}
        wide
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Name" htmlFor="f-name">
            <Input id="f-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </Field>
          <Field label="Email" htmlFor="f-email">
            <Input id="f-email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </Field>
          <Field label="Employee code" htmlFor="f-code">
            <Input id="f-code" value={form.empCode} onChange={(e) => setForm({ ...form, empCode: e.target.value })} />
          </Field>
          <Field label="Job title" htmlFor="f-title">
            <Input id="f-title" value={form.jobTitle} onChange={(e) => setForm({ ...form, jobTitle: e.target.value })} />
          </Field>
          <Field label="Pod" htmlFor="f-pod">
            <Select id="f-pod" value={form.podId} onChange={(e) => setForm({ ...form, podId: e.target.value })}>
              <option value="">Select a pod</option>
              {pods.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
            </Select>
          </Field>
          <Field label="Status" htmlFor="f-status">
            <Select id="f-status" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
              <option value="active">active</option>
              <option value="inactive">inactive</option>
            </Select>
          </Field>
          <Field label="Daily capacity (units)" htmlFor="f-cap">
            <Input id="f-cap" type="number" min="0.1" max="4" step="0.1" value={form.dailyCapacity} onChange={(e) => setForm({ ...form, dailyCapacity: e.target.value })} />
          </Field>
          <Field label="Max brands / day" htmlFor="f-mbd">
            <Input id="f-mbd" type="number" min="1" max="6" value={form.maxBrandsPerDay} onChange={(e) => setForm({ ...form, maxBrandsPerDay: e.target.value })} />
          </Field>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="outline" size="sm" onClick={() => setEditing(null)}>Cancel</Button>
          <Button size="sm" disabled={save.isPending || !form.name.trim() || !form.email || !form.podId || form.empCode.trim().length < 2} onClick={() => save.mutate()}>
            {save.isPending ? 'Saving…' : 'Save'}
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
