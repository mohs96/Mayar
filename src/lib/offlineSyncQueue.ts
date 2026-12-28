import type { OfflineSyncEndpoint, OfflineSyncEvent } from '../../shared/focusOfflineTypes';
import {
  listSyncQueueEvents,
  putSyncQueueEvent,
  removeSyncQueueEvent,
} from './offlineCurriculumStore';

const MAX_RETRIES = 5;
const SYNC_EVENT_NAME = 'miyar:offline-sync-changed';

let flushing = false;

function emitSyncChanged(pendingCount: number, syncedCount = 0): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent(SYNC_EVENT_NAME, { detail: { pendingCount, syncedCount } })
  );
}

export function onOfflineSyncChanged(
  cb: (detail: { pendingCount: number; syncedCount: number }) => void
): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = (ev: Event) => {
    const custom = ev as CustomEvent<{ pendingCount: number; syncedCount: number }>;
    cb(custom.detail || { pendingCount: 0, syncedCount: 0 });
  };
  window.addEventListener(SYNC_EVENT_NAME, handler);
  return () => window.removeEventListener(SYNC_EVENT_NAME, handler);
}

export async function getPendingSyncCount(): Promise<number> {
  const events = await listSyncQueueEvents();
  return events.length;
}

export async function enqueueOfflineEvent(input: {
  endpoint: OfflineSyncEndpoint;
  payload: Record<string, any>;
}): Promise<OfflineSyncEvent> {
  const event: OfflineSyncEvent = {
    id: `sync_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    endpoint: input.endpoint,
    payload: input.payload,
    createdAtIso: new Date().toISOString(),
    retries: 0,
  };
  await putSyncQueueEvent(event);
  const count = await getPendingSyncCount();
  emitSyncChanged(count, 0);
  return event;
}

export async function flushOfflineSyncQueue(
  authHeadersProvider: () => Promise<Record<string, string>>
): Promise<{ syncedCount: number; pendingCount: number }> {
  if (flushing || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
    const pendingCount = await getPendingSyncCount();
    return { syncedCount: 0, pendingCount };
  }

  flushing = true;
  let syncedCount = 0;

  try {
    const events = await listSyncQueueEvents();
    if (events.length === 0) {
      return { syncedCount: 0, pendingCount: 0 };
    }

    const headers = await authHeadersProvider();
    if (!headers.Authorization && !headers.authorization) {
      return { syncedCount: 0, pendingCount: events.length };
    }

    for (const ev of events) {
      try {
        const res = await fetch(ev.endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...headers },
          body: JSON.stringify(ev.payload),
        });

        if (res.ok) {
          await removeSyncQueueEvent(ev.id);
          syncedCount += 1;
        } else if (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429) {
          // Discard permanent 4xx errors so malformed events never loop forever
          await removeSyncQueueEvent(ev.id);
        } else {
          const nextRetries = (ev.retries || 0) + 1;
          if (nextRetries >= MAX_RETRIES) {
            await removeSyncQueueEvent(ev.id);
          } else {
            await putSyncQueueEvent({ ...ev, retries: nextRetries });
          }
        }
      } catch {
        const nextRetries = (ev.retries || 0) + 1;
        if (nextRetries >= MAX_RETRIES) {
          await removeSyncQueueEvent(ev.id);
        } else {
          await putSyncQueueEvent({ ...ev, retries: nextRetries });
        }
      }
    }

    const pendingCount = await getPendingSyncCount();
    emitSyncChanged(pendingCount, syncedCount);
    return { syncedCount, pendingCount };
  } finally {
    flushing = false;
  }
}
