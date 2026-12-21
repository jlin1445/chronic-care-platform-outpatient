import { queueKey } from './storage';

export interface QueueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface QueueItem {
  clientRequestId: string;
  createdAt: string;
  payload: Record<string, unknown>;
}

export interface SyncResult {
  synced: number;
  remaining: number;
  error: unknown;
}

function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return `app-${crypto.randomUUID()}`;
  }
  return `app-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function createQueue(storage: QueueStorage, userId: string) {
  const key = queueKey(userId);

  function read(): QueueItem[] {
    try {
      const raw = storage.getItem(key);
      const value = raw ? JSON.parse(raw) : [];
      return Array.isArray(value) ? value : [];
    } catch {
      return [];
    }
  }

  function write(items: QueueItem[]): void {
    storage.setItem(key, JSON.stringify(items));
  }

  function list(): QueueItem[] {
    return read().slice();
  }

  function enqueue(payload: Record<string, unknown>): QueueItem {
    const clientRequestId =
      typeof payload.clientRequestId === 'string' ? payload.clientRequestId : newId();
    const item: QueueItem = {
      clientRequestId,
      createdAt: new Date().toISOString(),
      payload: { ...payload, clientRequestId },
    };
    write([item, ...read()]);
    return item;
  }

  function remove(clientRequestId: string): void {
    write(read().filter((item) => item.clientRequestId !== clientRequestId));
  }

  function clear(): void {
    write([]);
  }

  async function sync(
    sender: (payload: Record<string, unknown>) => Promise<unknown>,
  ): Promise<SyncResult> {
    let synced = 0;
    for (const item of list()) {
      try {
        await sender(item.payload);
        remove(item.clientRequestId);
        synced += 1;
      } catch (error) {
        return { synced, remaining: list().length, error };
      }
    }
    return { synced, remaining: list().length, error: null };
  }

  return { list, enqueue, remove, clear, sync, size: () => read().length };
}

export function localStorageQueue(userId: string) {
  return createQueue(localStorage, userId);
}
