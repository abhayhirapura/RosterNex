import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Pencil } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useToast } from '../components/ui/Toast';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { Card, CardContent } from '../components/ui/Card';
import { Field, Input, Select, Textarea } from '../components/ui/Form';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/Table';
import { Dialog } from '../components/ui/Dialog';
import { EmptyState, TableSkeleton } from '../components/ui/Skeleton';
import type { ProcessLite } from '../lib/types';

export function ProcessesPage() {
  const { user } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const isManager = user?.role === 'operationsManager';
  const [editing, setEditing] = useState<ProcessLite | 'new' | null>(null);
  const [form, setForm] = useState({ name: '', code: '', defaultMinStaffing: '1', defaultShift: 'GEN', description: '' });

  const { data: processes, isLoading } = useQuery({
    queryKey: ['processes'],
    queryFn: () => api<ProcessLite[]>('/processes'),
  });

  const { data: shifts = [] } = useQuery({
    queryKey: ['shifts'],
    queryFn: () => api<{ code: string; name: string }[]>('/shifts'),
  });

  const save = useMutation({
    mutationFn: () => {
      const body = { ...form, defaultMinStaffing: Number(form.defaultMinStaffing) };
      if (editing === 'new') return api('/processes', { method: 'POST', body });
      return api(`/processes/${(editing as ProcessLite)._id}`, { method: 'PUT', body });
    },
    onSuccess: () => {
      toast('success', editing === 'new' ? 'Process created' : 'Process updated');
      setEditing(null);
      queryClient.invalidateQueries({ queryKey: ['processes'] });
    },
    onError: (e: Error) => toast('error', 'Save failed', e.message),
  });

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-lg font-semibold">Processes</h1>
          <p className="text-xs text-muted-foreground">{(processes || []).length} processes</p>
        </div>
        {isManager && (
          <Button size="sm" onClick={() => { setEditing('new'); setForm({ name: '', code: '', defaultMinStaffing: '1', defaultShift: 'GEN', description: '' }); }}>
            <Plus className="h-3.5 w-3.5" /> New process
          </Button>
        )}
      </div>

      <Card>
        <CardContent className="p-0">
          {isLoading ? (
            <TableSkeleton rows={6} cols={5} />
          ) : (processes || []).length === 0 ? (
            <div className="p-6"><EmptyState title="No processes" /></div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Code</TableHead>
                  <TableHead>Name</TableHead>
                  <TableHead>Default shift</TableHead>
                  <TableHead>Default min staffing</TableHead>
                  <TableHead>Description</TableHead>
                  {isManager && <TableHead className="text-right">Actions</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {(processes || []).map((p) => (
                  <TableRow key={p._id}>
                    <TableCell className="font-mono text-xs font-semibold">{p.code}</TableCell>
                    <TableCell className="font-medium">{p.name}</TableCell>
                    <TableCell><Badge variant="info">{p.defaultShift || 'GEN'}</Badge></TableCell>
                    <TableCell className="text-xs">{p.defaultMinStaffing ?? 1}</TableCell>
                    <TableCell className="max-w-[280px] truncate text-xs text-muted-foreground">{(p as { description?: string }).description || '—'}</TableCell>
                    {isManager && (
                      <TableCell className="text-right">
                        <Button variant="ghost" size="sm" onClick={() => {
                          setEditing(p);
                          setForm({
                            name: p.name, code: p.code,
                            defaultMinStaffing: String(p.defaultMinStaffing ?? 1),
                            defaultShift: p.defaultShift || 'GEN',
                            description: (p as { description?: string }).description || '',
                          });
                        }}>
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

      <Dialog open={!!editing} onClose={() => setEditing(null)} title={editing === 'new' ? 'New process' : 'Edit process'}>
        <div className="space-y-4">
          <Field label="Name" htmlFor="p-name"><Input id="p-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="Code" htmlFor="p-code"><Input id="p-code" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} /></Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Default shift" htmlFor="p-shift">
              <Select id="p-shift" value={form.defaultShift} onChange={(e) => setForm({ ...form, defaultShift: e.target.value })}>
                {shifts.map((shift) => <option key={shift.code} value={shift.code}>{shift.code} · {shift.name}</option>)}
              </Select>
            </Field>
            <Field label="Default min staffing" htmlFor="p-staff">
              <Input id="p-staff" type="number" min="0" value={form.defaultMinStaffing} onChange={(e) => setForm({ ...form, defaultMinStaffing: e.target.value })} />
            </Field>
          </div>
          <Field label="Description" htmlFor="p-desc">
            <Textarea id="p-desc" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </Field>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="outline" size="sm" onClick={() => setEditing(null)}>Cancel</Button>
          <Button size="sm" disabled={save.isPending || !form.name || !form.code} onClick={() => save.mutate()}>
            {save.isPending ? 'Saving…' : 'Save'}
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
