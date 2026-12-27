import type { NotificationView } from '@hm/shared';
import { http } from '../../api/client';
import { usePages } from '../../api/queries';
import { useSession } from '../../stores/session';

export const useNotices = () =>
  usePages<NotificationView>(
    '/notifications',
    {},
    useSession((state) => state.user !== null),
  );
export const markRead = (id: string) => http.post(`/notifications/${id}/read`);
export const markAllRead = () => http.post('/notifications/read-all');
