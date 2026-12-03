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

const weekdays = [
  ['mon', 'Monday'],
  ['tue', 'Tuesday'],
  ['wed', 'Wednesday'],
  ['thu', 'Thursday'],
  ['fri', 'Friday'],
  ['sat', 'Saturday'],
  ['sun', 'Sunday'],
] as const;

interface DateExceptionForm {
  date: string;
  action: 'default' | 'open' | 'closed';
  minimum: string;
  reason: string;
}

interface BrandDateExceptionForm {
  date: string;
  action: 'default' | 'open' | 'closed';
  reason: string;
}

interface BrandForm {
  name: string;
  code: string;
  client: string;
  calendarType: string;
  podId: string;
  status: string;
  customWorkingWeekdays: string[];
  dateExceptions: BrandDateExceptionForm[];
}

interface RuleForm {
  id: string;
  process: string;
  minimum: string;
  calendar: string;
  active: boolean;
  customWorkingWeekdays: string[];
  weekdayMinimums: Record<string, string>;
  dateExceptions: DateExceptionForm[];
}

function emptyRule(): RuleForm {
  return {
    id: '',
    process: '',
    minimum: '1',
    calendar: '',
    active: true,
    customWorkingWeekdays: [],
    weekdayMinimums: {},
    dateExceptions: [],
  };
}

function emptyBrand(): BrandForm {
  return {
    name: '',
    code: '',
    client: '',
    calendarType: 'A',
    podId: '',
    status: 'active',
    customWorkingWeekdays: [],
    dateExceptions: [],
  };
}

interface ConfigRow {
  _id: string;
  brand: BrandLite;
  process: ProcessLite;
  defaultMinStaffing: number;
  calendarType: string;
  defaultShift?: string;
  active: boolean;
  customWorkingWeekdays?: string[];
  minStaffingByWeekday?: Record<string, number | null>;
  dateExceptions?: { date: string; open?: boolean; closed?: boolean; minStaffing?: number | null; reason?: string }[];
}

export function BrandsPage() {
  const { user } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const isManager = user?.role === 'operationsManager';
  const [editing, setEditing] = useState<BrandLite | 'new' | null>(null);
  const [form, setForm] = useState<BrandForm>(emptyBrand);
  const [config, setConfig] = useState<RuleForm>(emptyRule);
  const [detail, setDetail] = useState<BrandLite | null>(null);

  const { data: brands, isLoading } = useQuery({
    queryKey: ['brands'],
    queryFn: () => api<BrandLite[]>('/brands?limit=200'),
  });
  const { data: pods = [] } = useQuery({
    queryKey: ['pods'],
    queryFn: () => api<PodLite[]>('/pods'),
  });
  const { data: processes = [] } = useQuery({
    queryKey: ['processes'],
    queryFn: () => api<ProcessLite[]>('/processes'),
  });
  const { data: configs = [] } = useQuery({
    queryKey: ['brand-processes'],
    queryFn: () => api<ConfigRow[]>('/brand-processes'),
  });

  const save = useMutation({
    mutationFn: () => {
      const { podId, dateExceptions, ...fields } = form;
      const body = {
        ...fields,
        pod: podId || null,
        dateExceptions: dateExceptions.filter((exception) => exception.date).map((exception) => ({
          date: exception.date,
          open: exception.action === 'open',
          closed: exception.action === 'closed',
          reason: exception.reason,
        })),
      };
      if (editing === 'new') return api('/brands', { method: 'POST', body });
      return api(`/brands/${(editing as BrandLite)._id}`, { method: 'PUT', body });
    },
    onSuccess: () => {
      toast('success', editing === 'new' ? 'Brand created' : 'Brand updated');
      setEditing(null);
      queryClient.invalidateQueries({ queryKey: ['brands'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (e: Error) => toast('error', 'Save failed', e.message),
  });

  const saveConfig = useMutation({
    mutationFn: () => {
      const body = {
        brand: detail?._id,
        process: config.process,
        defaultMinStaffing: Number(config.minimum),
        calendarType: config.calendar,
        active: config.active,
        customWorkingWeekdays: config.customWorkingWeekdays,
        minStaffingByWeekday: Object.fromEntries(weekdays.map(([day]) => [
          day,
          config.weekdayMinimums[day] === undefined || config.weekdayMinimums[day] === ''
            ? null : Number(config.weekdayMinimums[day]),
        ])),
        dateExceptions: config.dateExceptions.filter((exception) => exception.date).map((exception) => ({
          date: exception.date,
          open: exception.action === 'open',
          closed: exception.action === 'closed',
          minStaffing: exception.minimum === '' ? null : Number(exception.minimum),
          reason: exception.reason,
        })),
      };
      return api(config.id ? `/brand-processes/${config.id}` : '/brand-processes', {
        method: config.id ? 'PUT' : 'POST',
        body,
      });
    },
    onSuccess: () => {
      setConfig(emptyRule());
      for (const key of ['brand-processes', 'roster', 'dashboard', 'conflicts']) {
        void queryClient.invalidateQueries({ queryKey: [key] });
      }
      toast('success', 'Coverage rule saved');
    },
    onError: (error: Error) => toast('error', 'Coverage rule failed', error.message),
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
          <Button size="sm" onClick={() => { setEditing('new'); setForm(emptyBrand()); }}>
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
                            customWorkingWeekdays: b.customWorkingWeekdays || [],
                            dateExceptions: (b.dateExceptions || []).map((exception) => ({
                              date: exception.date,
                              action: exception.closed ? 'closed' : exception.open ? 'open' : 'default',
                              reason: exception.reason || '',
                            })),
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
      <Dialog open={!!detail} onClose={() => { setDetail(null); setConfig(emptyRule()); }} title={detail?.name || ''} description={`${detail?.code} · ${detail?.client || ''} · calendar ${detail?.calendarType}`} wide>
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
                  {isManager && <TableHead>Actions</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {detailConfigs.map((c) => (
                  <TableRow key={c._id}>
                    <TableCell className="font-medium">{c.process.name} <span className="text-muted-foreground">({c.process.code})</span></TableCell>
                    <TableCell className="text-xs">{c.process.defaultShift || 'GEN'}</TableCell>
                    <TableCell className="text-xs">{c.defaultMinStaffing ?? c.process.defaultMinStaffing ?? 1}</TableCell>
                    <TableCell className="text-xs">{c.calendarType || '—'}</TableCell>
                    <TableCell><Badge variant={c.active ? 'success' : 'secondary'}>{c.active ? 'yes' : 'no'}</Badge></TableCell>
                    {isManager && <TableCell><Button size="sm" variant="outline" onClick={() => setConfig({
                      id: c._id,
                      process: c.process._id,
                      minimum: String(c.defaultMinStaffing ?? 1),
                      calendar: c.calendarType || '',
                      active: c.active,
                      customWorkingWeekdays: c.customWorkingWeekdays || [],
                      weekdayMinimums: Object.fromEntries(weekdays.flatMap(([day]) => {
                        const minimum = c.minStaffingByWeekday?.[day];
                        return minimum === null || minimum === undefined ? [] : [[day, String(minimum)]];
                      })),
                      dateExceptions: (c.dateExceptions || []).map((exception) => ({
                        date: exception.date,
                        action: exception.closed ? 'closed' : exception.open ? 'open' : 'default',
                        minimum: exception.minStaffing == null ? '' : String(exception.minStaffing),
                        reason: exception.reason || '',
                      })),
                    })}>Edit rule</Button></TableCell>}
                  </TableRow>
                ))}
                {detailConfigs.length === 0 && (
                  <TableRow><TableCell colSpan={5} className="text-center text-xs text-muted-foreground">No process configs</TableCell></TableRow>
                )}
              </TableBody>
            </Table>
          </div>
          {isManager && <div className="space-y-4 rounded border p-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Rule process" htmlFor="rule-process"><Select id="rule-process" value={config.process} disabled={!!config.id}
                onChange={(event) => setConfig({ ...config, process: event.target.value })}>
                <option value="">Select a process</option>
                {processes.map((process) => <option key={process._id} value={process._id}>{process.name}</option>)}
              </Select></Field>
              <Field label="Rule minimum staffing" htmlFor="rule-minimum"><Input id="rule-minimum" type="number" min="0" max="20"
                value={config.minimum} onChange={(event) => setConfig({ ...config, minimum: event.target.value })} /></Field>
              <Field label="Calendar override" htmlFor="rule-calendar"><Select id="rule-calendar" value={config.calendar}
                onChange={(event) => setConfig({ ...config, calendar: event.target.value })}>
                <option value="">Use brand calendar</option>
                {['A', 'B', 'C'].map((calendar) => <option key={calendar}>{calendar}</option>)}
              </Select></Field>
              <label className="self-end text-sm"><input type="checkbox" checked={config.active}
                onChange={(event) => setConfig({ ...config, active: event.target.checked })} /> Active rule</label>
            </div>
            <div className="space-y-2">
              <div>
                <p className="text-sm font-medium">Custom working weekdays</p>
                <p className="text-xs text-muted-foreground">Select days to override this brand’s calendar. Leave all unchecked to use the brand setting.</p>
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-2">
                {weekdays.map(([day, label]) => (
                  <label key={day} className="flex items-center gap-1.5 text-sm">
                    <input
                      type="checkbox"
                      aria-label={`Working weekday ${day}`}
                      checked={config.customWorkingWeekdays.includes(day)}
                      onChange={(event) => setConfig({
                        ...config,
                        customWorkingWeekdays: event.target.checked
                          ? [...config.customWorkingWeekdays, day]
                          : config.customWorkingWeekdays.filter((value) => value !== day),
                      })}
                    />
                    {label.slice(0, 3)}
                  </label>
                ))}
              </div>
            </div>
            <div className="space-y-2">
              <p className="text-sm font-medium">Weekday minimum staffing</p>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {weekdays.map(([day, label]) => (
                  <Field key={day} label={label} htmlFor={`weekday-minimum-${day}`}>
                    <Input
                      id={`weekday-minimum-${day}`}
                      type="number"
                      min="0"
                      max="20"
                      placeholder="Default"
                      value={config.weekdayMinimums[day] ?? ''}
                      onChange={(event) => setConfig({
                        ...config,
                        weekdayMinimums: { ...config.weekdayMinimums, [day]: event.target.value },
                      })}
                    />
                  </Field>
                ))}
              </div>
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-medium">Dated exceptions</p>
                  <p className="text-xs text-muted-foreground">Open or close a date and optionally override its minimum staffing.</p>
                </div>
                <Button size="sm" variant="outline" onClick={() => setConfig({
                  ...config,
                  dateExceptions: [...config.dateExceptions, { date: '', action: 'default', minimum: '', reason: '' }],
                })}>Add date</Button>
              </div>
              {config.dateExceptions.map((exception, index) => (
                <div key={`${exception.date}-${index}`} className="grid items-end gap-2 rounded border p-2 sm:grid-cols-5">
                  <Field label="Date" htmlFor={`exception-date-${index}`}>
                    <Input id={`exception-date-${index}`} type="date" value={exception.date}
                      onChange={(event) => setConfig({ ...config, dateExceptions: config.dateExceptions.map((item, i) => i === index ? { ...item, date: event.target.value } : item) })} />
                  </Field>
                  <Field label="Action" htmlFor={`exception-action-${index}`}>
                    <Select id={`exception-action-${index}`} value={exception.action}
                      onChange={(event) => {
                        const action = event.target.value;
                        if (action !== 'default' && action !== 'open' && action !== 'closed') return;
                        setConfig({ ...config, dateExceptions: config.dateExceptions.map((item, i) => i === index ? { ...item, action } : item) });
                      }}>
                      <option value="default">Use calendar</option>
                      <option value="closed">Closed</option>
                      <option value="open">Open</option>
                    </Select>
                  </Field>
                  <Field label="Minimum" htmlFor={`exception-minimum-${index}`}>
                    <Input id={`exception-minimum-${index}`} type="number" min="0" max="20" placeholder="Default"
                      value={exception.minimum} onChange={(event) => setConfig({ ...config, dateExceptions: config.dateExceptions.map((item, i) => i === index ? { ...item, minimum: event.target.value } : item) })} />
                  </Field>
                  <Field label="Reason" htmlFor={`exception-reason-${index}`}>
                    <Input id={`exception-reason-${index}`} value={exception.reason}
                      onChange={(event) => setConfig({ ...config, dateExceptions: config.dateExceptions.map((item, i) => i === index ? { ...item, reason: event.target.value } : item) })} />
                  </Field>
                  <Button size="sm" variant="outline" onClick={() => setConfig({
                    ...config,
                    dateExceptions: config.dateExceptions.filter((_, i) => i !== index),
                  })}>Remove</Button>
                </div>
              ))}
            </div>
            <Button disabled={!config.process || saveConfig.isPending || config.dateExceptions.some((exception) => !exception.date)}
              onClick={() => saveConfig.mutate()}>
              {saveConfig.isPending ? 'Saving…' : 'Save coverage rule'}
            </Button>
          </div>}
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
        <div className="mt-4 space-y-4">
          <div className="space-y-2">
            <div>
              <p className="text-sm font-medium">Custom working weekdays</p>
              <p className="text-xs text-muted-foreground">Select days to override this brand’s calendar. Leave all unchecked to use the calendar defaults.</p>
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              {weekdays.map(([day, label]) => (
                <label key={day} className="flex items-center gap-1.5 text-sm">
                  <input
                    type="checkbox"
                    aria-label={`Brand working weekday ${day}`}
                    checked={form.customWorkingWeekdays.includes(day)}
                    onChange={(event) => setForm({
                      ...form,
                      customWorkingWeekdays: event.target.checked
                        ? [...form.customWorkingWeekdays, day]
                        : form.customWorkingWeekdays.filter((value) => value !== day),
                    })}
                  />
                  {label.slice(0, 3)}
                </label>
              ))}
            </div>
          </div>
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-sm font-medium">Dated calendar exceptions</p>
                <p className="text-xs text-muted-foreground">Override the calendar for a specific date.</p>
              </div>
              <Button size="sm" variant="outline" onClick={() => setForm({
                ...form,
                dateExceptions: [...form.dateExceptions, { date: '', action: 'default', reason: '' }],
              })}>Add date</Button>
            </div>
            {form.dateExceptions.map((exception, index) => (
              <div key={index} className="grid items-end gap-2 rounded border p-2 sm:grid-cols-4">
                <Field label="Exception date" htmlFor={`brand-exception-date-${index}`}>
                  <Input id={`brand-exception-date-${index}`} type="date" value={exception.date}
                    onChange={(event) => setForm({ ...form, dateExceptions: form.dateExceptions.map((item, i) => i === index ? { ...item, date: event.target.value } : item) })} />
                </Field>
                <Field label="Exception action" htmlFor={`brand-exception-action-${index}`}>
                  <Select id={`brand-exception-action-${index}`} value={exception.action}
                    onChange={(event) => {
                      const action = event.target.value;
                      if (action !== 'default' && action !== 'open' && action !== 'closed') return;
                      setForm({ ...form, dateExceptions: form.dateExceptions.map((item, i) => i === index ? { ...item, action } : item) });
                    }}>
                    <option value="default">Use calendar</option>
                    <option value="closed">Closed</option>
                    <option value="open">Open</option>
                  </Select>
                </Field>
                <Field label="Exception reason" htmlFor={`brand-exception-reason-${index}`}>
                  <Input id={`brand-exception-reason-${index}`} value={exception.reason}
                    onChange={(event) => setForm({ ...form, dateExceptions: form.dateExceptions.map((item, i) => i === index ? { ...item, reason: event.target.value } : item) })} />
                </Field>
                <Button size="sm" variant="outline" onClick={() => setForm({
                  ...form,
                  dateExceptions: form.dateExceptions.filter((_, i) => i !== index),
                })}>Remove</Button>
              </div>
            ))}
          </div>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="outline" size="sm" onClick={() => setEditing(null)}>Cancel</Button>
          <Button size="sm" disabled={save.isPending || !form.name || !form.code || form.dateExceptions.some((exception) => !exception.date)} onClick={() => save.mutate()}>
            {save.isPending ? 'Saving…' : 'Save'}
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
