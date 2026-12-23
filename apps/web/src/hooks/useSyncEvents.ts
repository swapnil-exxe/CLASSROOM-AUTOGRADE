import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';

interface SyncStreamMessage {
  type: 'connected' | 'sync:started' | 'sync:progress' | 'sync:completed' | 'sync:error' | 'data:updated';
  affectedKeys?: string[];
}

/**
 * Subscribes to backend Server-Sent Events (/api/sync/events) and selectively
 * invalidates only affected TanStack Query caches without reloading the page.
 */
export function useSyncEvents() {
  const queryClient = useQueryClient();

  useEffect(() => {
    const es = new EventSource('/api/sync/events', { withCredentials: true });

    es.onmessage = (event) => {
      try {
        const payload = JSON.parse(event.data) as SyncStreamMessage;
        if (payload.type === 'sync:started' || payload.type === 'sync:progress') {
          queryClient.invalidateQueries({ queryKey: ['sync-status'] });
        } else if (
          payload.type === 'data:updated' ||
          payload.type === 'sync:completed' ||
          payload.type === 'sync:error'
        ) {
          queryClient.invalidateQueries({ queryKey: ['sync-status'] });
          for (const key of payload.affectedKeys ?? ['overview']) {
            queryClient.invalidateQueries({ queryKey: [key] });
          }
        }
      } catch {
        // ignore keepalive or malformed messages
      }
    };

    return () => {
      es.close();
    };
  }, [queryClient]);
}
