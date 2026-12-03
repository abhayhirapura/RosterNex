import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Pencil } from 'lucide-react';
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
import type { BrandLite, PodLite, ProcessLite } from '../lib/types';

interface ConfigRow {
  _id: string;
  brand: BrandLite;
  process: ProcessLite;
  defaultMinStaffing: number;
  calendarType: string;
  defaultShift?: string;
}

export function BrandsPage() {
  const { user } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const isManager = user?.role === 'operationsManager';
  const [editing, setEditing] = useState<BrandLite | 'new' | null>(null);
  const [form, setForm] = useState({ name: '', code: '', client: '', calendarType: 'A', podId: '', status: 'active' });
  const [detail, setDetail] = useState<BrandLite | null>(null);

  const { data: brands, isLoading } = useQuery({
    queryKey: ['brands'],
    queryFn: () => api<BrandLite[]>('/brands?limit=200'),
  });
  const { data: pods = [] } = useQuery({
    queryKey: ['pods'],
    queryFn: () => api<PodLite[]>('/pods'),
  });
  const { data: configs = [] } = useQuery({
    queryKey: ['brand-processes'],
    queryFn: () => api<ConfigRow[]>('/brand-processes'),
  });

  const save = useMutation({
    mutationFn: () => {
      const body = { ...form, podId: form.podId || undefined };
      if (editing === 'new') return api('/brands', { method: 'POST', body });
      return api(`/brands/${(editing as BrandLite)._id}`, { method: 'PUT', body });
    },
    onSuccess: () => {
      toast('success', editing === 'new' ? 'Brand created' : 'Brand updated');
      setEditing(null);
      queryClient.invalidateQueries({ queryKey: ['brands'] });
    },
    onError: (e: Error) => toast('error', 'Save failed', e.message),
  });

  const detailConfigs = detail ? configs.filter((c) => c.brand._id === detail._id) : [];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-lg font-semibold">Brands</h1>
          <p className="text-xs text-muted-foreground">{(brands || []).length} brands · click a row for operating rules</p>
        </div>
        {isManager && (
          <Button size="sm" onClick={() => { setEditing('new'); setForm({ name: '', code: '', client: '', calendarType: 'A', podId: '', status: 'active' }); }}>
            <Plus className="h-3.5 w-3.5" /> New brand
          </Button>
        )}
      </div>

      <Card>
        <CardContent className="p-0">
          {isLoading ? (
            <TableSkeleton rows={8} cols={6} />
          ) : (brands || []).length === 0 ? (
            <div className="p-6"><EmptyState title="No brands" /></div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Code</TableHead>
                  <TableHead>Name</TableHead>
                  <TableHead>Client</TableHead>
                  <TableHead>Pod</TableHead>
                  <TableHead>Calendar</TableHead>
                  <TableHead>Status</TableHead>
                  {isManager && <TableHead className="text-right">Actions</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {(brands || []).map((b) => (
                  <TableRow key={b._id} className="cursor-pointer" onClick={() => setDetail(b)}>
                    <TableCell className="font-mono text-xs font-semibold">{b.code}</TableCell>
                    <TableCell className="font-medium">{b.name}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{b.client || '—'}</TableCell>
                    <TableCell className="text-xs">{typeof b.pod === 'object' && b.pod ? b.pod.name : '—'}</TableCell>
                    <TableCell><Badge variant="info">{b.calendarType}</Badge></TableCell>
                    <TableCell><Badge variant={b.status === 'active' ? 'success' : 'secondary'}>{b.status}</Badge></TableCell>
                    {isManager && (
                      <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                        <Button variant="ghost" size="sm" onClick={() => {
                          setEditing(b);
                          setForm({
                            name: b.name, code: b.code, client: b.client || '',
                            calendarType: b.calendarType || 'A',
                            podId: typeof b.pod === 'object' && b.pod ? b.pod._id : '',
                            status: b.status || 'active',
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

      {/* Brand detail drawer */}
      <Dialog open={!!detail} onClose={() => setDetail(null)} title={detail?.name || ''} description={`${detail?.code} · ${detail?.client || ''} · calendar ${detail?.calendarType}`} wide>
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
            <div className="rounded-md border border-border p-2.5">
              <p className="text-muted-foreground">Pod</p>
              <p className="mt-0.5 font-medium">{typeof detail?.pod === 'object' && detail?.pod ? detail.pod.name : '—'}</p>
            </div>
            <div className="rounded-md border border-border p-2.5">
              <p className="text-muted-foreground">Calendar type</p>
              <p className="mt-0.5 font-medium">{detail?.calendarType}</p>
            </div>
            <div className="rounded-md border border-border p-2.5">
              <p className="text-muted-foreground">Status</p>
              <p className="mt-0.5 font-medium">{detail?.status}</p>
            </div>
            <div className="rounded-md border border-border p-2.5">
              <p className="text-muted-foreground">Processes</p>
              <p className="mt-0.5 font-medium">{detailConfigs.length}</p>
            </div>
          </div>
          <div>
            <p className="mb-2 text-sm font-semibold">Operating rules (brand × process)</p>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Process</TableHead>
                  <TableHead>Default shift</TableHead>
                  <TableHead>Min staffing</TableHead>
                  <TableHead>Calendar override</TableHead>
                  <TableHead>Active</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {detailConfigs.map((c) => (
                  <TableRow key={c._id}>
                    <TableCell className="font-medium">{c.process.name} <span className="text-muted-foreground">({c.process.code})</span></TableCell>
                    <TableCell className="text-xs">{c.process.defaultShift || 'GEN'}</TableCell>
                    <TableCell className="text-xs">{c.defaultMinStaffing || c.process.defaultMinStaffing || 1}</TableCell>
                    <TableCell className="text-xs">{c.calendarType || '—'}</TableCell>
                    <TableCell><Badge variant={c.defaultMinStaffing >= 0 ? 'success' : 'secondary'}>yes</Badge></TableCell>
                  </TableRow>
                ))}
                {detailConfigs.length === 0 && (
                  <TableRow><TableCell colSpan={5} className="text-center text-xs text-muted-foreground">No process configs</TableCell></TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </div>
      </Dialog>

      <Dialog open={!!editing} onClose={() => setEditing(null)} title={editing === 'new' ? 'New brand' : 'Edit brand'} wide>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Name" htmlFor="b-name"><Input id="b-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="Code" htmlFor="b-code"><Input id="b-code" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} /></Field>
          <Field label="Client" htmlFor="b-client"><Input id="b-client" value={form.client} onChange={(e) => setForm({ ...form, client: e.target.value })} /></Field>
          <Field label="Calendar type" htmlFor="b-cal">
            <Select id="b-cal" value={form.calendarType} onChange={(e) => setForm({ ...form, calendarType: e.target.value })}>
              {['A', 'B', 'C'].map((c) => <option key={c} value={c}>{c}</option>)}
            </Select>
          </Field>
          <Field label="Pod" htmlFor="b-pod">
            <Select id="b-pod" value={form.podId} onChange={(e) => setForm({ ...form, podId: e.target.value })}>
              <option value="">No pod</option>
              {pods.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
            </Select>
          </Field>
          <Field label="Status" htmlFor="b-status">
            <Select id="b-status" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
              <option value="active">active</option>
              <option value="inactive">inactive</option>
            </Select>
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
