import { beforeEach, describe, expect, it } from 'vitest';
import { createMessageStore } from './messages';

class MemoryStorage {
  private map = new Map<string, string>();

  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
}

describe('local messages', () => {
  let storage: MemoryStorage;

  beforeEach(() => {
    storage = new MemoryStorage();
  });

  it('adds newest first', () => {
    const store = createMessageStore(storage, 'user-a');
    store.add({ title: 'A' });
    store.add({ title: 'B' });
    expect(store.list()[0].title).toBe('B');
  });

  it('tracks unread and marks read', () => {
    const store = createMessageStore(storage, 'user-a');
    store.add({ title: 'A' });
    store.add({ title: 'B' });
    expect(store.unreadCount()).toBe(2);
    store.markAllRead();
    expect(store.unreadCount()).toBe(0);
  });

  it('isolates users', () => {
    const a = createMessageStore(storage, 'user-a');
    const b = createMessageStore(storage, 'user-b');
    a.add({ title: 'A' });
    expect(a.list()).toHaveLength(1);
    expect(b.list()).toHaveLength(0);
  });

  it('caps at 30 messages', () => {
    const store = createMessageStore(storage, 'user-a');
    for (let i = 0; i < 35; i += 1) store.add({ title: `M${i}` });
    expect(store.list()).toHaveLength(30);
  });
});
