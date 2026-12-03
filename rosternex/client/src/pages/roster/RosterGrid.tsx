import { useMemo, type ReactNode } from 'react';
import type { BrandLite, Conflict, EmployeeLite, PodLite, ProcessLite, RosterEntry } from '../../lib/types';
import { cn, fmtDate, shortWeekday, STATUS_LABELS } from '../../lib/utils';

interface RosterGridProps {
  rows: EmployeeLite[];
  days: string[];
  year: number;
  month: number;
  entries: Map<string, RosterEntry>;
  brandById: Map<string, BrandLite>;
  processById: Map<string, ProcessLite>;
  podById: Map<string, PodLite>;
  holidaySet: Set<string>;
  conflictByCell: Map<string, Conflict[]>;
  view: string;
  brandFilter: string;
  processFilter: string;
  onEdit?: (entry: RosterEntry, employee: EmployeeLite) => void;
}

function isWeekend(dateStr: string): boolean {
  const d = new Date(`${dateStr}T00:00:00Z`);
  const wd = d.getUTCDay();
  return wd === 0 || wd === 6;
}

export function RosterGrid({
  rows, days, year, month, entries, brandById, processById, podById,
  holidaySet, conflictByCell, view, brandFilter, processFilter, onEdit,
}: RosterGridProps) {
  const monthLabel = new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString('en-GB', {
    month: 'long', year: 'numeric', timeZone: 'UTC',
  });

  const renderCell = (emp: EmployeeLite, date: string): ReactNode => {
    const entry = entries.get(`${emp._id}|${date}`);
    const dayConflicts = conflictByCell.get(`${date}|${emp._id}`) || [];
    const blocking = dayConflicts.filter((c) => c.severity === 'blocking');
    const warnings = dayConflicts.filter((c) => c.severity === 'warning');
    const brandConflicts = brandFilter
      ? (conflictByCell.get(`${date}|brand:${brandFilter}`) || []).filter(
          (c) => c.severity === 'blocking' && (!c.employee || c.employee._id === emp._id)
        )
      : [];

    const holiday = holidaySet.has(date);
    const weekend = isWeekend(date);
    const hasBlocking = blocking.length > 0 || brandConflicts.length > 0;
    const hasWarning = warnings.length > 0 && !hasBlocking;

    let statusNode: ReactNode = <span className="text-[10px] text-muted-foreground/60">—</span>;
    if (entry && entry.status === 'working') {
      let allocs = entry.allocations;
      if (view === 'brand' && brandFilter) allocs = allocs.filter((a) => a.brand === brandFilter);
      if (view === 'process' && processFilter) allocs = allocs.filter((a) => a.process === processFilter);
      if (allocs.length === 0 && (view === 'brand' || view === 'process')) {
        statusNode = <span className="text-[10px] text-muted-foreground/60">·</span>;
      } else {
        statusNode = (
          <div className="flex flex-col gap-0.5">
            <span className="text-[10px] font-semibold leading-none text-emerald-700">{entry.shiftCode}</span>
            {allocs.slice(0, 3).map((a, i) => {
              const b = brandById.get(a.brand);
              const p = a.process ? processById.get(a.process) : null;
              return (
                <span
                  key={i}
                  className="truncate text-[9px] leading-tight text-foreground/80"
                  title={`${b?.name ?? '?'}${p ? ` · ${p.name}` : ''}${a.asBackup ? ' (backup)' : ''} · ${a.workloadUnits}u`}
                >
                  {b?.code ?? '?'}
                  {p ? `·${p.code}` : ''}
                  {a.asBackup ? '*' : ''}
                  {a.workloadUnits !== 1 ? ` ${a.workloadUnits}` : ''}
                </span>
              );
            })}
            {allocs.length > 3 && <span className="text-[9px] text-muted-foreground">+{allocs.length - 3}</span>}
          </div>
        );
      }
    } else if (entry) {
      statusNode = <span className="text-[10px] font-medium">{STATUS_LABELS[entry.status] ?? entry.status}</span>;
    }

    return (
      <td
        key={date}
        className={cn(
          'h-14 min-w-[54px] px-1.5 py-1 align-top transition-colors',
          weekend && !holiday && 'bg-slate-50/70',
          holiday && 'bg-sky-50',
          entry?.status === 'working' && 'bg-emerald-50/40',
          hasBlocking && 'outline outline-2 -outline-offset-2 outline-destructive bg-destructive/5',
          hasWarning && !hasBlocking && 'outline outline-1 -outline-offset-1 outline-warning',
          onEdit && entry && 'cursor-pointer hover:bg-primary/5',
          onEdit && !entry && 'cursor-default',
          entry?.locked && 'opacity-70'
        )}
        title={
          onEdit
            ? `${emp.name} · ${date}${entry ? ` · ${STATUS_LABELS[entry.status]}` : ' · no entry'}${hasBlocking ? ' · blocking conflict' : hasWarning ? ' · warning' : ''}${entry?.locked ? ' · locked' : ''}${entry ? ' — click to edit' : ''}`
            : undefined
        }
        onClick={() => entry && onEdit?.(entry, emp)}
        tabIndex={entry && onEdit ? 0 : -1}
        onKeyDown={(e) => {
          if (entry && onEdit && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            onEdit(entry, emp);
          }
        }}
      >
        <div className="flex flex-col items-center gap-0.5">
          {holiday && <span className="text-[8px] font-semibold uppercase text-sky-700">HOL</span>}
          {entry?.locked && <span className="text-[8px] leading-none text-slate-500" title="Locked">L</span>}
          {statusNode}
          {hasBlocking && <span className="text-[9px] font-bold text-destructive">!</span>}
          {!hasBlocking && hasWarning && <span className="text-[9px] font-bold text-warning">△</span>}
        </div>
      </td>
    );
  };

  const summary = useMemo(() => {
    return days.map((date) => {
      let working = 0;
      for (const emp of rows) {
        const en = entries.get(`${emp._id}|${date}`);
        if (!en || en.status !== 'working') continue;
        let allocs = en.allocations;
        if (view === 'brand' && brandFilter) allocs = allocs.filter((a) => a.brand === brandFilter);
        if (view === 'process' && processFilter) allocs = allocs.filter((a) => a.process === processFilter);
        if (allocs.length > 0) working++;
      }
      const blockingCount = (conflictByCell.get(`${date}|`) || []).length;
      const dayBlocking = [...conflictByCell.entries()]
        .filter(([k]) => k.startsWith(`${date}|`) && !k.includes('brand:'))
        .flatMap(([, v]) => v)
        .filter(
          (c) =>
            c.severity === 'blocking' &&
            (view !== 'brand' || !brandFilter || c.brand?._id === brandFilter)
        ).length;
      void blockingCount;
      return { date, working, blocking: dayBlocking };
    });
  }, [days, rows, entries, view, brandFilter, processFilter, conflictByCell]);

  return (
    <div className="rounded-lg border border-border bg-card shadow-sm">
      <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
        <div>
          <h2 className="text-sm font-semibold">{monthLabel}</h2>
          <p className="text-[11px] text-muted-foreground">
            {rows.length} employee{rows.length === 1 ? '' : 's'} · click a cell to edit
            {view === 'brand' ? ' · allocations filtered to selected brand' : ''}
            {view === 'process' ? ' · allocations filtered to selected process' : ''}
          </p>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="roster-grid w-full border-collapse text-center">
          <thead>
            <tr>
              <th className="sticky-col h-9 border-b border-r border-border px-3 text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Employee
              </th>
              {days.map((d) => {
                const holiday = holidaySet.has(d);
                const weekend = isWeekend(d);
                return (
                  <th
                    key={d}
                    className={cn(
                      'h-9 min-w-[54px] border-b border-r border-border px-1 text-[10px] font-semibold',
                      weekend && 'bg-slate-100',
                      holiday && 'bg-sky-100 text-sky-800'
                    )}
                    title={holiday ? 'Public holiday' : weekend ? 'Weekend' : ''}
                  >
                    <div>{shortWeekday(d)}</div>
                    <div className="font-normal text-muted-foreground">{fmtDate(d).slice(0, 2)}</div>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map((emp) => (
              <tr key={emp._id}>
                <td className="sticky-col border-b border-r border-border px-3 py-1.5 text-left">
                  <div className="truncate text-xs font-medium leading-tight" title={emp.name}>
                    {emp.name}
                  </div>
                  <div className="truncate text-[10px] text-muted-foreground">
                    {emp.empCode}
                    {typeof emp.pod === 'object' && emp.pod
                      ? ` · ${podById.get(emp.pod._id)?.code ?? emp.pod.code}`
                      : ''}
                  </div>
                </td>
                {days.map((d) => renderCell(emp, d))}
              </tr>
            ))}
            <tr className="bg-muted/50">
              <td className="sticky-col border-r border-t border-border px-3 py-1.5 text-left text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                Working / day
              </td>
              {summary.map((s) => (
                <td
                  key={s.date}
                  className={cn(
                    'border-r border-t border-border py-1.5 text-[10px] font-medium',
                    s.blocking > 0 ? 'bg-destructive/10 text-destructive' : 'text-muted-foreground'
                  )}
                  title={s.blocking > 0 ? `${s.blocking} blocking conflict(s)` : `${s.working} working`}
                >
                  {s.working}
                  {s.blocking > 0 ? '!' : ''}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}
