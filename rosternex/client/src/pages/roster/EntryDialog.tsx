import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { useToast } from '../../components/ui/Toast';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Field, Select, Textarea } from '../../components/ui/Form';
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
  const [notes, setNotes] = useState(entry.notes || '');

  const save = useMutation({
    mutationFn: () =>
      api(`/rosters/${rosterId}/entries/${entry._id}`, {
        method: 'PATCH',
        body: { status, shiftCode, locked, notes },
      }),
    onSuccess: () => {
      toast('success', 'Entry updated', `${employee.name} · ${fmtDate(entry.date)}`);
      onSaved();
    },
    onError: (e: Error) => toast('error', 'Update failed', e.message),
  });

  const allocRows = entry.allocations.map((a) => {
    const b = brands.find((x) => x._id === a.brand);
    const p = processes.find((x) => x._id === a.process);
    return {
      brand: b ? `${b.code} · ${b.name}` : a.brand,
      process: p ? p.code : '—',
      units: a.workloadUnits,
      backup: a.asBackup,
    };
  });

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
            This roster is published — entries are read-only. Reopen it to make changes.
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Field label="Status" htmlFor="st">
            <Select id="st" value={status} disabled={readOnly} onChange={(e) => setStatus(e.target.value as typeof status)}>
              {STATUSES.map((s) => (
                <option key={s} value={s}>{STATUS_LABELS[s]}</option>
              ))}
            </Select>
          </Field>
          <Field label="Shift" htmlFor="sh" hint="Used when status = working">
            <Select id="sh" value={shiftCode} disabled={readOnly || status !== 'working'} onChange={(e) => setShiftCode(e.target.value)}>
              {['GEN', 'EVE', 'NIGHT', 'MID'].map((s) => <option key={s} value={s}>{s}</option>)}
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
          {allocRows.length === 0 ? (
            <p className="rounded-md border border-dashed border-border px-3 py-3 text-xs text-muted-foreground">
              No brand allocations ({STATUS_LABELS[entry.status]}).
            </p>
          ) : (
            <div className="rounded-md border border-border">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-border bg-muted/50 text-left text-[11px] uppercase text-muted-foreground">
                    <th className="px-3 py-1.5 font-semibold">Brand</th>
                    <th className="px-3 py-1.5 font-semibold">Process</th>
                    <th className="px-3 py-1.5 font-semibold">Units</th>
                    <th className="px-3 py-1.5 font-semibold">Type</th>
                  </tr>
                </thead>
                <tbody>
                  {allocRows.map((r, i) => (
                    <tr key={i} className="border-b border-border last:border-0">
                      <td className="px-3 py-1.5">{r.brand}</td>
                      <td className="px-3 py-1.5">{r.process}</td>
                      <td className="px-3 py-1.5">{r.units}</td>
                      <td className="px-3 py-1.5">
                        <Badge variant={r.backup ? 'warning' : 'secondary'}>{r.backup ? 'backup' : 'primary'}</Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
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
