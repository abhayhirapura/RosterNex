import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { Card, CardContent } from '../components/ui/Card';
import { Badge } from '../components/ui/Badge';
import { EmptyState, TableSkeleton } from '../components/ui/Skeleton';
import type { EmployeeLite, PodLite } from '../lib/types';
import { Link } from 'react-router-dom';

export function PodsPage() {
  const { data: pods, isLoading } = useQuery({
    queryKey: ['pods'],
    queryFn: () => api<PodLite[]>('/pods'),
  });
  const { data: employees = [] } = useQuery({
    queryKey: ['employees', 'all'],
    queryFn: () => api<EmployeeLite[]>('/employees?limit=200'),
  });

  if (isLoading) return <TableSkeleton rows={5} cols={3} />;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-semibold">Pods</h1>
        <p className="text-xs text-muted-foreground">{(pods || []).length} pods · each pod owns a set of brands</p>
      </div>

      {(pods || []).length === 0 ? (
        <EmptyState title="No pods configured" />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {(pods || []).map((p) => {
            const members = employees.filter(
              (e) => typeof e.pod === 'object' && e.pod && e.pod._id === p._id
            );
            return (
              <Card key={p._id} className="transition-shadow hover:shadow-md">
                <CardContent className="p-5">
                  <div className="flex items-start justify-between">
                    <div>
                      <Badge variant="outline">{p.code}</Badge>
                      <h2 className="mt-1.5 text-sm font-semibold">{p.name}</h2>
                    </div>
                    <Badge variant="info">{members.length} members</Badge>
                  </div>
                  <p className="mt-2 line-clamp-2 text-xs text-muted-foreground">{p.description || 'No description.'}</p>
                  <div className="mt-3 border-t border-border pt-3 text-xs">
                    <p className="text-muted-foreground">Lead</p>
                    <p className="font-medium">{p.lead ? `${p.lead.name} (${p.lead.empCode})` : '—'}</p>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-1">
                    {members.slice(0, 8).map((m) => (
                      <span key={m._id} className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                        {m.name}
                      </span>
                    ))}
                    {members.length > 8 && (
                      <span className="text-[10px] text-muted-foreground">+{members.length - 8} more</span>
                    )}
                  </div>
                  <Link
                    to={`/roster/pod?pod=${p._id}`}
                    className="mt-3 inline-block text-xs font-medium text-primary hover:underline"
                  >
                    View pod roster →
                  </Link>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
