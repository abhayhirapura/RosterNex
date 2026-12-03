import { queryOptions } from '@tanstack/react-query';
import { apiWithMeta } from './api';

export interface Notification {
  _id: string;
  title: string;
  body: string;
  type: string;
  link?: string;
  read: boolean;
  createdAt: string;
}

export const notificationsQuery = queryOptions({
  queryKey: ['notifications'],
  queryFn: async ({ signal }) => {
    const deadline = AbortSignal.timeout(65_000);
    try {
      const { data, meta } = await apiWithMeta<Notification[]>('/notifications', {
        signal: AbortSignal.any([signal, deadline]),
      });
      if (!Array.isArray(data) || data.some((item) => !item || typeof item._id !== 'string'
        || typeof item.title !== 'string' || typeof item.body !== 'string'
        || typeof item.type !== 'string' || typeof item.read !== 'boolean'
        || typeof item.createdAt !== 'string')) {
        throw new Error('The server returned an invalid notification list.');
      }
      const unread = meta?.unread;
      return {
        items: data,
        unread: typeof unread === 'number' && Number.isInteger(unread) && unread >= 0
          ? unread : data.filter((item) => !item.read).length,
      };
    } catch (error) {
      if (deadline.aborted && !signal.aborted) throw new Error('The inbox took too long to load.');
      throw error;
    }
  },
  refetchInterval: 60_000,
  retry: false,
});

export function notificationPath(link: unknown): string | undefined {
  if (typeof link !== 'string' || !link.startsWith('/') || link.startsWith('//') || link.startsWith('/\\')) return;
  // Older approval records point at the singular route.
  return link.replace(/^\/leave(?=$|[?#])/, '/leaves');
}
