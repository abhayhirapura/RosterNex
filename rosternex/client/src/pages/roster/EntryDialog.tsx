import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { useToast } from '../../components/ui/Toast';
import { Button } from '../../components/ui/Button';
import { Field, Input, Select, Textarea } from '../../components/ui/Form';
import { Dialog } from '../../components/ui/Dialog';
import type { BrandLite, EmployeeLite, ProcessLite, RosterEntry } from '../../lib/types';
import { STATUS_LABELS, fmtDate } from '../../lib/utils';

const STATUSES = ['working', 'weeklyOff', 'leave', 'compOff', 'holiday', 'unavailable'] as const;

export function EntryDialog({
  rosterId,
  entry,
  employee,
  brands,
  processes,
  readOnly,
  onClose,
  onSaved,
}: {
  rosterId: string;
  entry: RosterEntry;
  employee: EmployeeLite;
  brands: BrandLite[];
  processes: ProcessLite[];
  readOnly: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { toast } = useToast();
  const [status, setStatus] = useState(entry.status);
  const [shiftCode, setShiftCode] = useState(entry.shiftCode || 'GEN');
  const [locked, setLocked] = useState(entry.locked);
  const [allocations, setAllocations] = useState(entry.allocations);
  const { data: shifts = [] } = useQuery({ queryKey: ['shifts'], queryFn: () => api<{ code: string; name: string }[]>('/shifts') });
  const [notes, setNotes] = useState(entry.notes || '');

  const save = useMutation({
    mutationFn: () =>
      api(`/rosters/${rosterId}/entries/${entry._id}`, {
        method: 'PATCH',
        body: entry.locked ? { locked, notes } : {
          status,
          shiftCode: status === 'working' ? shiftCode : null,
          locked,
          notes,
          allocations: status === 'working' ? allocations.map((a) => ({
            brandId: a.brand, processId: a.process, workloadUnits: a.workloadUnits, asBackup: a.asBackup,
          })) : [],
        },
      }),
    onSuccess: () => {
      toast('success', 'Entry updated', `${employee.name} · ${fmtDate(entry.date)}`);
      onSaved();
    },
    onError: (e: Error) => toast('error', 'Update failed', e.message),
  });

  const editAllocation = (index: number, patch: Partial<RosterEntry['allocations'][number]>) => {
    setAllocations((current) => current.map((allocation, i) => i === index ? { ...allocation, ...patch } : allocation));
  };
  const allocationDisabled = readOnly || entry.locked || status !== 'working';

  return (
    <Dialog
      open
      onClose={onClose}
      title={`Edit roster entry`}
      description={`${employee.name} (${employee.empCode}) · ${fmtDate(entry.date)} · source: ${entry.source}`}
      wide
    >
      <div className="space-y-4">
        {readOnly && (
          <div className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning-foreground">
            This entry is read-only.
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Field label="Status" htmlFor="st">
            <Select id="st" value={status} disabled={readOnly || entry.locked} onChange={(e) => setStatus(e.target.value as typeof status)}>
              {STATUSES.map((s) => (
                <option key={s} value={s}>{STATUS_LABELS[s]}</option>
              ))}
            </Select>
          </Field>
          <Field label="Shift" htmlFor="sh" hint="Used when status = working">
            <Select id="sh" value={shiftCode} disabled={allocationDisabled} onChange={(e) => setShiftCode(e.target.value)}>
              {shifts.map((shift) => <option key={shift.code} value={shift.code}>{shift.code} · {shift.name}</option>)}
            </Select>
          </Field>
          <Field label="Lock" hint="Locked entries are preserved on regeneration">
            <label className="flex h-9 cursor-pointer items-center gap-2 rounded-md border border-border px-3 text-xs font-medium">
              <input
                type="checkbox"
                checked={locked}
                disabled={readOnly}
                onChange={(e) => setLocked(e.target.checked)}
                className="accent-primary"
              />
              {locked ? 'Locked' : 'Unlocked'}
            </label>
          </Field>
        </div>

        <div>
          <p className="mb-1.5 text-sm font-medium">Allocations</p>
          {allocations.length === 0 && <p className="text-xs text-muted-foreground">No brand allocations.</p>}
          {allocations.map((allocation, index) => (
            <div key={index} className="mb-2 grid gap-2 rounded-md border p-2 sm:grid-cols-2">
              <Select aria-label={`Brand ${index + 1}`} disabled={allocationDisabled} value={allocation.brand}
                onChange={(event) => editAllocation(index, { brand: event.target.value })}>
                {brands.map((brand) => <option key={brand._id} value={brand._id}>{brand.name}</option>)}
              </Select>
              <Select aria-label={`Process ${index + 1}`} disabled={allocationDisabled} value={allocation.process ?? ''}
                onChange={(event) => editAllocation(index, { process: event.target.value })}>
                {processes.map((process) => <option key={process._id} value={process._id}>{process.name}</option>)}
              </Select>
              <Input aria-label={`Workload units ${index + 1}`} disabled={allocationDisabled}
                type="number" step="0.25" min="0.25" max="4" value={allocation.workloadUnits}
                onChange={(event) => editAllocation(index, { workloadUnits: Number(event.target.value) })} />
              <div className="flex flex-wrap items-center gap-2">
                <label className="text-xs"><input type="checkbox" disabled={allocationDisabled}
                  checked={allocation.asBackup} onChange={(event) => editAllocation(index, { asBackup: event.target.checked })} /> Backup</label>
                {!allocationDisabled && <Button variant="outline" size="sm"
                  onClick={() => setAllocations((current) => current.filter((_, i) => i !== index))}>
                  Remove allocation
                </Button>}
              </div>
            </div>
          ))}
          {!allocationDisabled && !!brands.length && !!processes.length && (
            <Button variant="outline" size="sm" onClick={() => setAllocations((current) => [
              ...current,
              { _id: '', brand: brands[0]._id, process: processes[0]._id, workloadUnits: 1, asBackup: false },
            ])}>Add allocation</Button>
          )}

        </div>

        <Field label="Notes" htmlFor="notes">
          <Textarea id="notes" value={notes} disabled={readOnly} onChange={(e) => setNotes(e.target.value)} placeholder="Optional note for reviewers…" />
        </Field>

        <div className="flex justify-end gap-2">
          <Button variant="outline" size="sm" onClick={onClose}>Close</Button>
          {!readOnly && (
            <Button size="sm" disabled={save.isPending} onClick={() => save.mutate()}>
              {save.isPending ? 'Saving…' : 'Save changes'}
            </Button>
          )}
        </div>
      </div>
    </Dialog>
  );
}
