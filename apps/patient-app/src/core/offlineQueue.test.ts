import { beforeEach, describe, expect, it } from 'vitest';
import { createQueue } from './offlineQueue';

class MemoryStorage {
  private map = new Map<string, string>();

  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
}

describe('offline queue', () => {
  let storage: MemoryStorage;

  beforeEach(() => {
    storage = new MemoryStorage();
  });

  it('enqueues with a clientRequestId', () => {
    const queue = createQueue(storage, 'user-a');
    const item = queue.enqueue({ type: 'blood_pressure' });
    expect(item.clientRequestId).toBeTruthy();
    expect(queue.size()).toBe(1);
    expect(queue.list()[0].payload.clientRequestId).toBe(item.clientRequestId);
  });

  it('preserves an existing clientRequestId', () => {
    const queue = createQueue(storage, 'user-a');
    expect(queue.enqueue({ clientRequestId: 'fixed-1' }).clientRequestId).toBe('fixed-1');
  });

  it('removes sent records', async () => {
    const queue = createQueue(storage, 'user-a');
    queue.enqueue({ type: 'blood_pressure' });
    const result = await queue.sync(async () => true);
    expect(result.synced).toBe(1);
    expect(queue.size()).toBe(0);
  });

  it('keeps failed records', async () => {
    const queue = createQueue(storage, 'user-a');
    queue.enqueue({ type: 'blood_pressure' });
    const result = await queue.sync(async () => {
      throw new Error('network down');
    });
    expect(result.synced).toBe(0);
    expect(queue.size()).toBe(1);
  });

  it('isolates users', () => {
    const a = createQueue(storage, 'user-a');
    const b = createQueue(storage, 'user-b');
    a.enqueue({ type: 'glucose' });
    expect(a.size()).toBe(1);
    expect(b.size()).toBe(0);
  });
});
