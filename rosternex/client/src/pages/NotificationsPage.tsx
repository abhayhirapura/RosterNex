import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCheck } from 'lucide-react';
import { api } from '../lib/api';
import { useToast } from '../components/ui/Toast';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../components/ui/Card';
import { EmptyState, TableSkeleton } from '../components/ui/Skeleton';
import { Link } from 'react-router-dom';

import { notificationPath, notificationsQuery } from '../lib/notifications';

export function NotificationsPage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data, isLoading, error, refetch, isFetching } = useQuery(notificationsQuery);
  const [readError, setReadError] = useState('');

  const markRead = useMutation({
    mutationFn: (id: string | undefined) => api(id ? `/notifications/${encodeURIComponent(id)}/read` : '/notifications/read', {
      method: 'POST',
    }),
    onMutate: () => setReadError(''),
    onSuccess: (_, id) => {
      toast('success', id ? 'Notification marked read' : 'All notifications marked read');
      return queryClient.invalidateQueries({ queryKey: notificationsQuery.queryKey });
    },
    onError: (failure: Error) => setReadError(failure.message),
  });

  const list = data?.items ?? [];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-lg font-semibold">Notifications</h1>
          <p className="text-xs text-muted-foreground">Leave decisions and other workspace updates</p>
        </div>
        {(data?.unread ?? 0) > 0 && (
          <Button size="sm" variant="outline" disabled={markRead.isPending} onClick={() => markRead.mutate(undefined)}>
            <CheckCheck className="h-3.5 w-3.5" /> Mark all as read
          </Button>
        )}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Bell className="h-4 w-4" /> Inbox</CardTitle>
          <CardDescription>{data ? `${data.unread} unread` : 'Unread count unavailable'}</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {readError && <p role="alert" className="px-5 py-2 text-sm text-destructive">{readError}</p>}
          {error && (
            <div role="alert" className="space-y-2 px-5 py-3">
              <p className="text-sm">Could not load notifications. {error.message}</p>
              <Button size="sm" variant="outline" disabled={isFetching} onClick={() => void refetch()}>
                {isFetching ? 'Retrying…' : 'Try again'}
              </Button>
            </div>
          )}
          {isLoading ? (
            <div role="status" aria-label="Loading notifications"><TableSkeleton rows={5} cols={2} /></div>
          ) : error && !data ? null : list.length === 0 ? (
            <div className="p-6">
              <EmptyState
                title="No notifications"
                description="New notifications will appear here."
              />
            </div>
          ) : (
            <div className="divide-y divide-border">
              {list.map((n) => {
                const link = notificationPath(n.link);
                return (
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
                        {link && (
                          <Link to={link} className="font-medium text-primary hover:underline">
                            Open →
                          </Link>
                        )}
                      </div>
                    </div>
                    {!n.read && (
                      <Button size="sm" variant="ghost" disabled={markRead.isPending} onClick={() => markRead.mutate(n._id)}>
                        Mark as read
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
