import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCheck } from 'lucide-react';
import { api } from '../lib/api';
import { useToast } from '../components/ui/Toast';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../components/ui/Card';
import { EmptyState, TableSkeleton } from '../components/ui/Skeleton';
import { Link } from 'react-router-dom';

interface Notification {
  _id: string;
  title: string;
  body: string;
  type: string;
  link?: string;
  read: boolean;
  createdAt: string;
}

export function NotificationsPage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ['notifications'],
    queryFn: () => api<Notification[]>('/notifications'),
    refetchInterval: 30_000,
  });

  const markRead = useMutation({
    mutationFn: () => api('/notifications/read', { method: 'POST' }),
    onSuccess: () => {
      toast('success', 'All notifications marked read');
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
    onError: (e: Error) => toast('error', 'Failed', e.message),
  });

  const list = data || [];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-lg font-semibold">Notifications</h1>
          <p className="text-xs text-muted-foreground">Workflow events, leave decisions and roster changes</p>
        </div>
        {list.some((n) => !n.read) && (
          <Button size="sm" variant="outline" disabled={markRead.isPending} onClick={() => markRead.mutate()}>
            <CheckCheck className="h-3.5 w-3.5" /> Mark all read
          </Button>
        )}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Bell className="h-4 w-4" /> Inbox</CardTitle>
          <CardDescription>{list.filter((n) => !n.read).length} unread</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {isLoading ? (
            <TableSkeleton rows={5} cols={2} />
          ) : list.length === 0 ? (
            <div className="p-6">
              <EmptyState
                title="No notifications"
                description="Leave approvals, roster submissions and publish events will appear here."
              />
            </div>
          ) : (
            <div className="divide-y divide-border">
              {list.map((n) => (
                <div key={n._id} className={`flex items-start gap-3 px-5 py-3.5 ${!n.read ? 'bg-primary/5' : ''}`}>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-medium">{n.title}</p>
                      {!n.read && <Badge variant="info">new</Badge>}
                      <Badge variant="muted">{n.type}</Badge>
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">{n.body}</p>
                    <div className="mt-1 flex items-center gap-3 text-[11px] text-muted-foreground">
                      <span>{new Date(n.createdAt).toLocaleString('en-GB')}</span>
                      {n.link && (
                        <Link to={n.link} className="font-medium text-primary hover:underline">
                          Open →
                        </Link>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
