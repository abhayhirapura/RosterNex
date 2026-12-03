import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiWithMeta } from '../lib/api';
import { Badge } from '../components/ui/Badge';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../components/ui/Card';
import { Field, Input, Select } from '../components/ui/Form';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/Table';
import { TableSkeleton, EmptyState } from '../components/ui/Skeleton';

interface AuditEntry {
  _id: string;
  actorEmail: string;
  action: string;
  entity: string;
  entityId: string;
  before: unknown;
  after: unknown;
  ip: string;
  createdAt: string;
}

const ACTION_TONE: Record<string, 'success' | 'warning' | 'info' | 'muted'> = {
  'roster.status': 'info',
  'roster.generate': 'success',
  'roster.backup.apply': 'warning',
  'leave.approved': 'success',
  'leave.rejected': 'warning',
  'employee.create': 'muted',
  'employee.update': 'muted',
};

export function AuditPage() {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['audit', page, actionFilter],
    queryFn: () =>
      apiWithMeta<AuditEntry[]>(`/audit?page=${page}&limit=50${actionFilter ? `&action=${actionFilter}` : ''}`),
  });

  const list = (data?.data || []).filter((a) => {
    if (!search) return true;
    const q = search.toLowerCase();
    return (
      a.action.toLowerCase().includes(q) ||
      (a.actorEmail || '').toLowerCase().includes(q) ||
      a.entity.toLowerCase().includes(q)
    );
  });
  const meta = data?.meta as { total?: number } | undefined;
  const total = meta?.total ?? list.length;
  const actions = [
    'roster.status', 'roster.generate', 'roster.entry.edit', 'roster.backup.apply',
    'leave.request', 'leave.approved', 'leave.rejected', 'compoff.request',
    'compoff.approved', 'compoff.rejected', 'employee.create', 'employee.update',
    'brand.create', 'brand.update', 'assignment.create', 'assignment.delete',
    'user.create', 'login',
  ];

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-semibold">Audit log</h1>
        <p className="text-xs text-muted-foreground">
          Immutable history of roster generation, workflow, approvals and edits · {total} entries
        </p>
      </div>

      <Card>
        <CardHeader className="flex-row items-end justify-between gap-3">
          <div>
            <CardTitle>Activity</CardTitle>
            <CardDescription>Every mutation is recorded with actor and payload diff</CardDescription>
          </div>
          <div className="flex items-end gap-2">
            <Field label="Action" htmlFor="a-action" className="w-48">
              <Select id="a-action" value={actionFilter} onChange={(e) => { setActionFilter(e.target.value); setPage(1); }}>
                <option value="">All actions</option>
                {actions.map((a) => <option key={a} value={a}>{a}</option>)}
              </Select>
            </Field>
            <Field label="Search" htmlFor="a-search" className="w-48">
              <Input id="a-search" placeholder="Action, actor, entity…" value={search} onChange={(e) => setSearch(e.target.value)} />
            </Field>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {isLoading ? (
            <TableSkeleton rows={10} cols={5} />
          ) : list.length === 0 ? (
            <div className="p-6"><EmptyState title="No audit entries" /></div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>When</TableHead>
                  <TableHead>Actor</TableHead>
                  <TableHead>Action</TableHead>
                  <TableHead>Entity</TableHead>
                  <TableHead>Change</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.map((a) => (
                  <TableRow key={a._id}>
                    <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                      {new Date(a.createdAt).toLocaleString('en-GB', {
                        day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit',
                      })}
                    </TableCell>
                    <TableCell className="text-xs">{a.actorEmail || 'system'}</TableCell>
                    <TableCell>
                      <Badge variant={ACTION_TONE[a.action] || 'muted'}>{a.action}</Badge>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {a.entity}
                      <span className="ml-1 font-mono text-[10px]">{(a.entityId || '').slice(-6)}</span>
                    </TableCell>
                    <TableCell className="max-w-[340px] truncate text-[11px] text-muted-foreground">
                      {describeChange(a.before, a.after)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          {total > 50 && (
            <div className="flex items-center justify-between border-t border-border px-4 py-2.5">
              <ButtonGhost disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                Previous
              </ButtonGhost>
              <span className="text-[11px] text-muted-foreground">
                Page {page} · {Math.ceil(total / 50)} pages
              </span>
              <ButtonGhost disabled={page * 50 >= total} onClick={() => setPage((p) => p + 1)}>
                Next
              </ButtonGhost>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function ButtonGhost({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...props}
      className="h-8 rounded-md border border-border px-3 text-xs font-medium hover:bg-muted disabled:opacity-40"
    >
      {children}
    </button>
  );
}

function describeChange(before: unknown, after: unknown): string {
  if (after == null && before == null) return '—';
  const b = before as Record<string, unknown> | null;
  const a = after as Record<string, unknown> | null;
  if (b && a && typeof b === 'object' && typeof a === 'object') {
    const keys = [...new Set([...Object.keys(b), ...Object.keys(a)])].slice(0, 4);
    return keys
      .map((k) => {
        const bv = JSON.stringify(b[k]);
        const av = JSON.stringify(a[k]);
        if (bv === av) return `${k}: ${av?.slice(0, 30)}`;
        return `${k}: ${bv?.slice(0, 24)} → ${av?.slice(0, 24)}`;
      })
      .join(' · ');
  }
  return JSON.stringify(after ?? before)?.slice(0, 120) ?? '—';
}
