import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2, Clock, CalendarDays, CalendarOff, Tag } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useToast } from '../components/ui/Toast';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/Card';
import { Field, Input, Select, Textarea } from '../components/ui/Form';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/Table';
import { Dialog, ConfirmDialog } from '../components/ui/Dialog';
import { TableSkeleton, EmptyState } from '../components/ui/Skeleton';

interface Shift {
  _id: string; code: string; name: string; start: string; end: string;
  order: number; overnight: boolean; compatibleWith: string[]; active: boolean;
}
interface Holiday {
  _id: string; name: string; date: string; country: string; brand: unknown;
}
interface WeeklyOffRule {
  _id: string; scope: string; offDay: string; mandatory: boolean;
  minRestDaysPerWeek: number; active: boolean; notes?: string;
}
interface Skill {
  _id: string; code: string; name: string; description?: string;
}
interface Availability {
  _id: string;
  employee: { _id: string; empCode: string; name: string };
  availableWeekdays: string[];
  preferredStart?: string;
  preferredEnd?: string;
  active: boolean;
}

const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

export function SettingsPage() {
  const { user } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const isManager = user?.role === 'operationsManager';
  const canDelete = isManager && !user?.email.endsWith('@rosternex.demo');
  const [tab, setTab] = useState<'shifts' | 'holidays' | 'weekly' | 'skills' | 'availability'>('shifts');
  const [shiftDialog, setShiftDialog] = useState(false);
  const [holidayDialog, setHolidayDialog] = useState(false);
  const [skillDialog, setSkillDialog] = useState(false);
  const [ruleDialog, setRuleDialog] = useState(false);
  const [deleting, setDeleting] = useState<{ kind: string; id: string; name: string } | null>(null);
  const [shiftForm, setShiftForm] = useState({ code: '', name: '', start: '09:00', end: '18:00', order: '1', overnight: false, compatibleWith: '' });
  const [holidayForm, setHolidayForm] = useState({ name: '', date: '2027-01-01', country: 'IN' });
  const [skillForm, setSkillForm] = useState({ code: '', name: '', description: '' });
  const [ruleForm, setRuleForm] = useState({ scope: 'global', employee: '', offDay: 'sun', mandatory: false, minRestDaysPerWeek: '1', notes: '' });

  const { data: shifts, isLoading: shiftsLoading } = useQuery({ queryKey: ['shifts'], queryFn: () => api<Shift[]>('/shifts') });
  const { data: holidays, isLoading: holidaysLoading } = useQuery({ queryKey: ['holidays'], queryFn: () => api<Holiday[]>('/holidays') });
  const { data: rules, isLoading: rulesLoading } = useQuery({ queryKey: ['weekly-off-rules'], queryFn: () => api<WeeklyOffRule[]>('/weekly-off-rules') });
  const { data: skills, isLoading: skillsLoading } = useQuery({ queryKey: ['skills'], queryFn: () => api<Skill[]>('/skills') });
  const { data: availability, isLoading: availLoading } = useQuery({ queryKey: ['availability'], queryFn: () => api<Availability[]>('/availability') });

  const invalidate = () => {
    for (const k of ['shifts', 'holidays', 'weekly-off-rules', 'skills', 'availability']) {
      queryClient.invalidateQueries({ queryKey: [k] });
    }
  };

  const createShift = useMutation({
    mutationFn: () =>
      api('/shifts', {
        method: 'POST',
        body: {
          ...shiftForm,
          order: Number(shiftForm.order),
          compatibleWith: shiftForm.compatibleWith.split(',').map((x) => x.trim()).filter(Boolean),
        },
      }),
    onSuccess: () => { toast('success', 'Shift created'); setShiftDialog(false); invalidate(); },
    onError: (e: Error) => toast('error', 'Create failed', e.message),
  });

  const createHoliday = useMutation({
    mutationFn: () => api('/holidays', { method: 'POST', body: holidayForm }),
    onSuccess: () => { toast('success', 'Holiday created'); setHolidayDialog(false); invalidate(); },
    onError: (e: Error) => toast('error', 'Create failed', e.message),
  });

  const createSkill = useMutation({
    mutationFn: () => api('/skills', { method: 'POST', body: skillForm }),
    onSuccess: () => { toast('success', 'Skill created'); setSkillDialog(false); invalidate(); },
    onError: (e: Error) => toast('error', 'Create failed', e.message),
  });

  const { data: ruleEmployees = [] } = useQuery({
    queryKey: ['employees', 'active'],
    enabled: ruleDialog && ruleForm.scope === 'employee',
    queryFn: () => api<{ _id: string; name: string }[]>('/employees?limit=200&status=active'),
  });

  const createRule = useMutation({
    mutationFn: () =>
      api('/weekly-off-rules', {
        method: 'POST',
        body: { ...ruleForm, employee: ruleForm.scope === 'employee' ? ruleForm.employee : null, minRestDaysPerWeek: Number(ruleForm.minRestDaysPerWeek) },
      }),
    onSuccess: () => { toast('success', 'Rule created'); setRuleDialog(false); invalidate(); },
    onError: (e: Error) => toast('error', 'Create failed', e.message),
  });

  const remove = useMutation({
    mutationFn: ({ kind, id }: { kind: string; id: string }) => api(`/${kind}/${id}`, { method: 'DELETE' }),
    onSuccess: () => { toast('success', 'Deleted'); setDeleting(null); invalidate(); },
    onError: (e: Error) => toast('error', 'Delete failed', e.message),
  });

  const updateAvailability = useMutation({
    mutationFn: ({ employeeId, day, checked }: { employeeId: string; day: string; checked: boolean }) => {
      const prior = availability?.find((record) => record.employee._id === employeeId)?.availableWeekdays ?? [];
      const days = checked ? [...new Set([...prior, day])] : prior.filter((value) => value !== day);
      return api(`/availability/${employeeId}`, { method: 'PUT', body: { availableWeekdays: days } });
    },
    onSuccess: () => {
      toast('success', 'Availability updated');
      return queryClient.invalidateQueries({ queryKey: ['availability'] });
    },
    onError: (error: Error) => toast('error', 'Update failed', error.message),
  });

  const tabs = [
    { id: 'shifts', label: 'Shifts', icon: Clock },
    { id: 'holidays', label: 'Public holidays', icon: CalendarDays },
    { id: 'weekly', label: 'Weekly-off rules', icon: CalendarOff },
    { id: 'skills', label: 'Skills', icon: Tag },
    { id: 'availability', label: 'Availability', icon: Clock },
  ] as const;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-semibold">Settings</h1>
        <p className="text-xs text-muted-foreground">Operational rules that feed the scheduling engine</p>
      </div>

      <div className="flex flex-wrap gap-1 rounded-md border border-border bg-muted p-1">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium ${tab === t.id ? 'bg-background shadow-sm' : 'text-muted-foreground'}`}
          >
            <t.icon className="h-3.5 w-3.5" /> {t.label}
          </button>
        ))}
      </div>

      {!isManager && tab !== 'availability' && (
        <Card><CardContent className="p-4 text-xs text-muted-foreground">Only operations managers can edit global settings. Availability can be viewed by leads.</CardContent></Card>
      )}

      {tab === 'shifts' && (
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <div>
              <CardTitle>Shifts</CardTitle>
              <CardDescription>Compatible shifts may be worked by the same employee on the same day</CardDescription>
            </div>
            {isManager && <Button size="sm" onClick={() => setShiftDialog(true)}><Plus className="h-3.5 w-3.5" /> New shift</Button>}
          </CardHeader>
          <CardContent className="p-0">
            {shiftsLoading ? <TableSkeleton rows={4} cols={6} /> : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Code</TableHead><TableHead>Name</TableHead><TableHead>Window</TableHead>
                    <TableHead>Order</TableHead><TableHead>Compatible with</TableHead><TableHead>Status</TableHead>
                    {canDelete && <TableHead className="text-right" />}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(shifts || []).map((s) => (
                    <TableRow key={s._id}>
                      <TableCell className="font-mono text-xs font-semibold">{s.code}</TableCell>
                      <TableCell className="text-sm">{s.name}</TableCell>
                      <TableCell className="text-xs">{s.start} – {s.end}{s.overnight ? ' (+1d)' : ''}</TableCell>
                      <TableCell className="text-xs">{s.order}</TableCell>
                      <TableCell>
                        <div className="flex gap-1">
                          {(s.compatibleWith || []).map((c) => <Badge key={c} variant="muted">{c}</Badge>)}
                          {(s.compatibleWith || []).length === 0 && <span className="text-xs text-muted-foreground">—</span>}
                        </div>
                      </TableCell>
                      <TableCell><Badge variant={s.active ? 'success' : 'secondary'}>{s.active ? 'active' : 'off'}</Badge></TableCell>
                      {canDelete && (
                        <TableCell className="text-right">
                          <Button variant="ghost" size="sm" onClick={() => setDeleting({ kind: 'shifts', id: s._id, name: s.code })} aria-label="Delete shift">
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
      )}

      {tab === 'holidays' && (
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <div>
              <CardTitle>Public holidays</CardTitle>
              <CardDescription>Holidays close calendars per brand rules (type B/C)</CardDescription>
            </div>
            {isManager && <Button size="sm" onClick={() => setHolidayDialog(true)}><Plus className="h-3.5 w-3.5" /> New holiday</Button>}
          </CardHeader>
          <CardContent className="p-0">
            {holidaysLoading ? <TableSkeleton rows={4} cols={4} /> : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead><TableHead>Date</TableHead><TableHead>Country</TableHead>
                    {canDelete && <TableHead className="text-right" />}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(holidays || []).sort((a, b) => a.date.localeCompare(b.date)).map((h) => (
                    <TableRow key={h._id}>
                      <TableCell className="font-medium">{h.name}</TableCell>
                      <TableCell className="text-xs">{h.date}</TableCell>
                      <TableCell className="text-xs">{h.country}</TableCell>
                      {canDelete && (
                        <TableCell className="text-right">
                          <Button variant="ghost" size="sm" onClick={() => setDeleting({ kind: 'holidays', id: h._id, name: h.name })} aria-label="Delete holiday">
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
      )}

      {tab === 'weekly' && (
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <div>
              <CardTitle>Weekly-off rules</CardTitle>
              <CardDescription>Mandatory rules are hard constraints; others are soft preferences</CardDescription>
            </div>
            {isManager && <Button size="sm" onClick={() => setRuleDialog(true)}><Plus className="h-3.5 w-3.5" /> New rule</Button>}
          </CardHeader>
          <CardContent className="p-0">
            {rulesLoading ? <TableSkeleton rows={4} cols={5} /> : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Scope</TableHead><TableHead>Off day</TableHead><TableHead>Mandatory</TableHead>
                    <TableHead>Min rest / week</TableHead><TableHead>Notes</TableHead>
                    {canDelete && <TableHead className="text-right" />}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(rules || []).map((r) => (
                    <TableRow key={r._id}>
                      <TableCell><Badge variant="outline">{r.scope}</Badge></TableCell>
                      <TableCell className="capitalize text-xs font-medium">{r.offDay}</TableCell>
                      <TableCell><Badge variant={r.mandatory ? 'destructive' : 'muted'}>{r.mandatory ? 'hard' : 'soft'}</Badge></TableCell>
                      <TableCell className="text-xs">{r.minRestDaysPerWeek}</TableCell>
                      <TableCell className="max-w-[260px] truncate text-xs text-muted-foreground">{r.notes || '—'}</TableCell>
                      {canDelete && (
                        <TableCell className="text-right">
                          <Button variant="ghost" size="sm" onClick={() => setDeleting({ kind: 'weekly-off-rules', id: r._id, name: `${r.offDay} rule` })} aria-label="Delete rule">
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
      )}

      {tab === 'skills' && (
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <div>
              <CardTitle>Skills</CardTitle>
              <CardDescription>Employees need the process skill to be scheduled for it</CardDescription>
            </div>
            {isManager && <Button size="sm" onClick={() => setSkillDialog(true)}><Plus className="h-3.5 w-3.5" /> New skill</Button>}
          </CardHeader>
          <CardContent className="p-0">
            {skillsLoading ? <TableSkeleton rows={6} cols={3} /> : (
              <Table>
                <TableHeader>
                  <TableRow><TableHead>Code</TableHead><TableHead>Name</TableHead><TableHead>Description</TableHead></TableRow>
                </TableHeader>
                <TableBody>
                  {(skills || []).map((s) => (
                    <TableRow key={s._id}>
                      <TableCell className="font-mono text-xs font-semibold">{s.code}</TableCell>
                      <TableCell className="text-sm font-medium">{s.name}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">{s.description || '—'}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      )}

      {tab === 'availability' && (
        <Card>
          <CardHeader>
            <CardTitle>Weekly availability</CardTitle>
            <CardDescription>Toggle which weekdays each employee can work — feeds eligibility checks</CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            {availLoading ? <TableSkeleton rows={8} cols={8} /> : (availability || []).length === 0 ? (
              <div className="p-6"><EmptyState title="No availability records" /></div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Employee</TableHead>
                    {WEEKDAYS.map((d) => <TableHead key={d} className="text-center capitalize">{d.slice(0, 3)}</TableHead>)}
                    <TableHead>Preferred window</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(availability || []).map((a) => (
                    <TableRow key={a._id}>
                      <TableCell>
                        <span className="text-sm font-medium">{a.employee.name}</span>
                        <span className="ml-1.5 text-[11px] text-muted-foreground">{a.employee.empCode}</span>
                      </TableCell>
                      {WEEKDAYS.map((d) => (
                        <TableCell key={d} className="text-center">
                          <input
                            type="checkbox"
                            aria-label={`${a.employee.name} ${d}`}
                            checked={a.availableWeekdays.includes(d)}
                            disabled={!isManager || updateAvailability.isPending}
                            onChange={(e) => updateAvailability.mutate({ employeeId: a.employee._id, day: d, checked: e.target.checked })}
                            className="h-3.5 w-3.5 accent-primary"
                          />
                        </TableCell>
                      ))}
                      <TableCell className="text-xs text-muted-foreground">
                        {a.preferredStart && a.preferredEnd ? `${a.preferredStart} – ${a.preferredEnd}` : '—'}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      )}

      {/* Dialogs */}
      <Dialog open={shiftDialog} onClose={() => setShiftDialog(false)} title="New shift" wide>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Code" htmlFor="s-code"><Input id="s-code" value={shiftForm.code} onChange={(e) => setShiftForm({ ...shiftForm, code: e.target.value.toUpperCase() })} placeholder="EVE" /></Field>
          <Field label="Name" htmlFor="s-name"><Input id="s-name" value={shiftForm.name} onChange={(e) => setShiftForm({ ...shiftForm, name: e.target.value })} placeholder="Evening Shift" /></Field>
          <Field label="Start" htmlFor="s-start"><Input id="s-start" type="time" value={shiftForm.start} onChange={(e) => setShiftForm({ ...shiftForm, start: e.target.value })} /></Field>
          <Field label="End" htmlFor="s-end"><Input id="s-end" type="time" value={shiftForm.end} onChange={(e) => setShiftForm({ ...shiftForm, end: e.target.value })} /></Field>
          <Field label="Order" htmlFor="s-order"><Input id="s-order" type="number" min="1" value={shiftForm.order} onChange={(e) => setShiftForm({ ...shiftForm, order: e.target.value })} /></Field>
          <Field label="Compatible with (comma codes)" htmlFor="s-comp" hint="Shifts the same employee may also work that day">
            <Input id="s-comp" value={shiftForm.compatibleWith} onChange={(e) => setShiftForm({ ...shiftForm, compatibleWith: e.target.value })} placeholder="GEN, EVE" />
          </Field>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="outline" size="sm" onClick={() => setShiftDialog(false)}>Cancel</Button>
          <Button size="sm" disabled={createShift.isPending || !shiftForm.code} onClick={() => createShift.mutate()}>
            {createShift.isPending ? 'Creating…' : 'Create'}
          </Button>
        </div>
      </Dialog>

      <Dialog open={holidayDialog} onClose={() => setHolidayDialog(false)} title="New public holiday">
        <div className="space-y-4">
          <Field label="Name" htmlFor="h-name"><Input id="h-name" value={holidayForm.name} onChange={(e) => setHolidayForm({ ...holidayForm, name: e.target.value })} /></Field>
          <Field label="Date" htmlFor="h-date">
            <input id="h-date" type="date" className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm" value={holidayForm.date} onChange={(e) => setHolidayForm({ ...holidayForm, date: e.target.value })} />
          </Field>
          <Field label="Country" htmlFor="h-country"><Input id="h-country" value={holidayForm.country} onChange={(e) => setHolidayForm({ ...holidayForm, country: e.target.value })} /></Field>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="outline" size="sm" onClick={() => setHolidayDialog(false)}>Cancel</Button>
          <Button size="sm" disabled={createHoliday.isPending || !holidayForm.name} onClick={() => createHoliday.mutate()}>
            {createHoliday.isPending ? 'Creating…' : 'Create'}
          </Button>
        </div>
      </Dialog>

      <Dialog open={skillDialog} onClose={() => setSkillDialog(false)} title="New skill">
        <div className="space-y-4">
          <Field label="Code" htmlFor="sk-code"><Input id="sk-code" value={skillForm.code} onChange={(e) => setSkillForm({ ...skillForm, code: e.target.value.toUpperCase() })} /></Field>
          <Field label="Name" htmlFor="sk-name"><Input id="sk-name" value={skillForm.name} onChange={(e) => setSkillForm({ ...skillForm, name: e.target.value })} /></Field>
          <Field label="Description" htmlFor="sk-desc"><Textarea id="sk-desc" value={skillForm.description} onChange={(e) => setSkillForm({ ...skillForm, description: e.target.value })} /></Field>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="outline" size="sm" onClick={() => setSkillDialog(false)}>Cancel</Button>
          <Button size="sm" disabled={createSkill.isPending || !skillForm.code} onClick={() => createSkill.mutate()}>
            {createSkill.isPending ? 'Creating…' : 'Create'}
          </Button>
        </div>
      </Dialog>

      <Dialog open={ruleDialog} onClose={() => setRuleDialog(false)} title="New weekly-off rule" wide>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Scope" htmlFor="r-scope">
            <Select id="r-scope" value={ruleForm.scope} onChange={(e) => setRuleForm({ ...ruleForm, scope: e.target.value })}>
              <option value="global">global</option>
              <option value="employee">employee</option>
            </Select>
          </Field>
          {ruleForm.scope === 'employee' && <Field label="Employee" htmlFor="rule-employee">
            <Select id="rule-employee" value={ruleForm.employee} onChange={(event) => setRuleForm({ ...ruleForm, employee: event.target.value })}>
              <option value="">Select employee</option>
              {ruleEmployees.map((employee) => <option key={employee._id} value={employee._id}>{employee.name}</option>)}
            </Select>
          </Field>}
          <Field label="Off day" htmlFor="r-day">
            <Select id="r-day" value={ruleForm.offDay} onChange={(e) => setRuleForm({ ...ruleForm, offDay: e.target.value })}>
              {WEEKDAYS.map((d) => <option key={d} value={d}>{d}</option>)}
            </Select>
          </Field>
          <Field label="Min rest days / week" htmlFor="r-rest">
            <Input id="r-rest" type="number" min="0" max="3" value={ruleForm.minRestDaysPerWeek} onChange={(e) => setRuleForm({ ...ruleForm, minRestDaysPerWeek: e.target.value })} />
          </Field>
          <Field label="Type" htmlFor="r-mand">
            <Select id="r-mand" value={ruleForm.mandatory ? 'hard' : 'soft'} onChange={(e) => setRuleForm({ ...ruleForm, mandatory: e.target.value === 'hard' })}>
              <option value="soft">soft (preference warning)</option>
              <option value="hard">hard (blocking)</option>
            </Select>
          </Field>
          <div className="sm:col-span-2">
            <Field label="Notes" htmlFor="r-notes"><Textarea id="r-notes" value={ruleForm.notes} onChange={(e) => setRuleForm({ ...ruleForm, notes: e.target.value })} /></Field>
          </div>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="outline" size="sm" onClick={() => setRuleDialog(false)}>Cancel</Button>
          <Button size="sm" disabled={createRule.isPending || (ruleForm.scope === 'employee' && !ruleForm.employee)} onClick={() => createRule.mutate()}>
            {createRule.isPending ? 'Creating…' : 'Create'}
          </Button>
        </div>
      </Dialog>

      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        onConfirm={() => deleting && remove.mutate({ kind: deleting.kind, id: deleting.id })}
        title={`Delete ${deleting?.kind.replace(/s$/, '')}`}
        message={`Delete "${deleting?.name}"? This may affect future roster generation.`}
        confirmLabel="Delete"
        destructive
        busy={remove.isPending}
      />
    </div>
  );
}
