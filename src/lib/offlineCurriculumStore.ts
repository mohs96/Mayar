import type {
  MicroAudioScriptResponse,
  OfflineChapterPack,
  OfflineSyncEvent,
} from '../../shared/focusOfflineTypes';

const DB_NAME = 'miyar_offline_v1';
const DB_VERSION = 1;
const STORE_CHAPTERS = 'chapter_packs';
const STORE_QUEUE = 'sync_queue';

const MEMORY_CHAPTERS = new Map<string, OfflineChapterPack>();
let dbPromise: Promise<IDBDatabase | null> | null = null;

function openOfflineDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_CHAPTERS)) {
          db.createObjectStore(STORE_CHAPTERS, { keyPath: 'chapterId' });
        }
        if (!db.objectStoreNames.contains(STORE_QUEUE)) {
          db.createObjectStore(STORE_QUEUE, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });

  return dbPromise;
}

function estimateBytes(obj: unknown): number {
  try {
    return new Blob([JSON.stringify(obj)]).size;
  } catch {
    return JSON.stringify(obj || '').length;
  }
}

export function formatBytesArabic(bytes: number): string {
  if (bytes < 1024) return `${bytes} بايت`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(kb < 10 ? 1 : 0)} ك.ب`;
  const mb = kb / 1024;
  return `${mb.toFixed(2)} م.ب`;
}

export async function saveChapterPackOffline(
  pack: Omit<OfflineChapterPack, 'approxBytes' | 'savedAtIso'> & {
    savedAtIso?: string;
  }
): Promise<OfflineChapterPack> {
  const existing = await getOfflineChapterPack(pack.chapterId);
  const mergedScripts: Record<string, MicroAudioScriptResponse> = {
    ...(existing?.cachedAudioScripts || {}),
    ...(pack.cachedAudioScripts || {}),
  };
  const next: OfflineChapterPack = {
    chapterId: pack.chapterId,
    textbookId: pack.textbookId,
    chapterTitle: pack.chapterTitle,
    savedAtIso: pack.savedAtIso || new Date().toISOString(),
    payload: pack.payload,
    cachedAudioScripts: mergedScripts,
    approxBytes: 0,
  };
  next.approxBytes = estimateBytes(next);

  MEMORY_CHAPTERS.set(next.chapterId, next);
  const db = await openOfflineDb();
  if (!db) return next;

  await new Promise<void>((resolve, reject) => {
    try {
      const tx = db.transaction(STORE_CHAPTERS, 'readwrite');
      tx.objectStore(STORE_CHAPTERS).put(next);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('IndexedDB write failed'));
    } catch (err) {
      reject(err);
    }
  });
  return next;
}

export async function getOfflineChapterPack(
  chapterId: string
): Promise<OfflineChapterPack | null> {
  if (!chapterId) return null;
  const db = await openOfflineDb();
  if (!db) return MEMORY_CHAPTERS.get(chapterId) || null;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_CHAPTERS, 'readonly');
      const req = tx.objectStore(STORE_CHAPTERS).get(chapterId);
      req.onsuccess = () => resolve((req.result as OfflineChapterPack) || null);
      req.onerror = () => resolve(MEMORY_CHAPTERS.get(chapterId) || null);
    } catch {
      resolve(MEMORY_CHAPTERS.get(chapterId) || null);
    }
  });
}

export async function listOfflineChapterPacks(): Promise<OfflineChapterPack[]> {
  const db = await openOfflineDb();
  if (!db) return Array.from(MEMORY_CHAPTERS.values());

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_CHAPTERS, 'readonly');
      const req = tx.objectStore(STORE_CHAPTERS).getAll();
      req.onsuccess = () => {
        const items = (req.result || []) as OfflineChapterPack[];
        items.sort((a, b) => String(b.savedAtIso).localeCompare(String(a.savedAtIso)));
        resolve(items);
      };
      req.onerror = () => resolve(Array.from(MEMORY_CHAPTERS.values()));
    } catch {
      resolve(Array.from(MEMORY_CHAPTERS.values()));
    }
  });
}

export async function deleteOfflineChapterPack(chapterId: string): Promise<void> {
  MEMORY_CHAPTERS.delete(chapterId);
  const db = await openOfflineDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_CHAPTERS, 'readwrite');
      tx.objectStore(STORE_CHAPTERS).delete(chapterId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function cacheAudioScriptInChapter(
  chapterId: string,
  script: MicroAudioScriptResponse
): Promise<boolean> {
  if (!chapterId || !script?.targetId) return false;
  const pack = await getOfflineChapterPack(chapterId);
  if (!pack) return false;
  const updatedScripts = {
    ...(pack.cachedAudioScripts || {}),
    [script.targetId]: { ...script, cached: true },
  };
  await saveChapterPackOffline({
    ...pack,
    cachedAudioScripts: updatedScripts,
    savedAtIso: pack.savedAtIso,
  });
  return true;
}

export async function getCachedAudioScriptFromChapter(
  chapterId: string | undefined,
  targetId: string
): Promise<MicroAudioScriptResponse | null> {
  if (!chapterId || !targetId) return null;
  const pack = await getOfflineChapterPack(chapterId);
  return pack?.cachedAudioScripts?.[targetId] || null;
}

export async function putSyncQueueEvent(event: OfflineSyncEvent): Promise<void> {
  const db = await openOfflineDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_QUEUE, 'readwrite');
      tx.objectStore(STORE_QUEUE).put(event);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function listSyncQueueEvents(): Promise<OfflineSyncEvent[]> {
  const db = await openOfflineDb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_QUEUE, 'readonly');
      const req = tx.objectStore(STORE_QUEUE).getAll();
      req.onsuccess = () => {
        const items = (req.result || []) as OfflineSyncEvent[];
        items.sort((a, b) => String(a.createdAtIso).localeCompare(String(b.createdAtIso)));
        resolve(items);
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function removeSyncQueueEvent(id: string): Promise<void> {
  const db = await openOfflineDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_QUEUE, 'readwrite');
      tx.objectStore(STORE_QUEUE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
