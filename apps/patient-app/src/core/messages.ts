import { messagesKey } from './storage';
import type { Severity } from '../api/types';

export interface Message {
  id: string;
  title: string;
  body: string;
  severity: Severity | null;
  at: string;
  read: boolean;
}

export interface MessageStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const MAX_ITEMS = 30;

export function createMessageStore(storage: MessageStorage, userId: string) {
  const key = messagesKey(userId);

  function read(): Message[] {
    try {
      const raw = storage.getItem(key);
      const value = raw ? JSON.parse(raw) : [];
      return Array.isArray(value) ? value : [];
    } catch {
      return [];
    }
  }

  function write(items: Message[]): void {
    storage.setItem(key, JSON.stringify(items.slice(0, MAX_ITEMS)));
  }

  function list(): Message[] {
    return read().slice().sort((a, b) => String(b.at).localeCompare(String(a.at)));
  }

  function add(input: {
    title: string;
    body?: string;
    severity?: Severity | null;
  }): Message {
    const item: Message = {
      id: `msg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      title: input.title,
      body: input.body ?? '',
      severity: input.severity ?? null,
      at: new Date().toISOString(),
      read: false,
    };
    write([item, ...read()]);
    return item;
  }

  function markAllRead(): void {
    write(read().map((item) => ({ ...item, read: true })));
  }

  function unreadCount(): number {
    return read().filter((item) => !item.read).length;
  }

  return { list, add, markAllRead, unreadCount };
}

export function localStorageMessages(userId: string) {
  return createMessageStore(localStorage, userId);
}
