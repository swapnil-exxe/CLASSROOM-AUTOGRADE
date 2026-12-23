import { EventEmitter } from 'events';

export interface SyncStreamEvent {
  userId: string;
  type: 'sync:started' | 'sync:progress' | 'sync:completed' | 'sync:error' | 'data:updated';
  accountRole?: string;
  resource?: string;
  status?: string;
  error?: string;
  affectedKeys?: string[];
  timestamp: string;
}

class SyncEventBus extends EventEmitter {
  emitForUser(event: Omit<SyncStreamEvent, 'timestamp'>) {
    const payload: SyncStreamEvent = {
      ...event,
      timestamp: new Date().toISOString(),
    };
    this.emit(`user:${event.userId}`, payload);
  }

  subscribeUser(userId: string, listener: (event: SyncStreamEvent) => void): () => void {
    const channel = `user:${userId}`;
    this.on(channel, listener);
    return () => {
      this.off(channel, listener);
    };
  }
}

export const syncEventBus = new SyncEventBus();
syncEventBus.setMaxListeners(200);
