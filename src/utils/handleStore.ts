import type { SavedFolderHandleMeta } from '../types';
import type { FileSystemDirectoryHandleLike } from './browserFs';

const DB_NAME = 'ordenaia_fs_handles';
const STORE_NAME = 'handles';
const DB_VERSION = 1;

export interface StoredFolderHandleRecord extends SavedFolderHandleMeta {
  handle: FileSystemDirectoryHandleLike;
}

function openHandleDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB no disponible en este navegador.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('No se pudo abrir la base local de carpetas.'));
  });
}

export async function saveFolderHandle(
  handle: FileSystemDirectoryHandleLike,
  rootPath: string
): Promise<SavedFolderHandleMeta> {
  const id = `dir-${handle.name.toLowerCase().replace(/[^a-z0-9]/g, '_')}`;
  const meta: SavedFolderHandleMeta = {
    id,
    name: handle.name,
    rootPath,
    lastUsed: new Date().toISOString(),
  };
  try {
    const db = await openHandleDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put({ ...meta, handle });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('No se pudo guardar el acceso a la carpeta.'));
    });
    db.close();
  } catch {
    // Non-fatal if browser blocks IndexedDB handle serialization
  }
  return meta;
}

export async function listSavedFolderHandles(): Promise<SavedFolderHandleMeta[]> {
  try {
    const db = await openHandleDb();
    const records = await new Promise<StoredFolderHandleRecord[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result as StoredFolderHandleRecord[]) ?? []);
      req.onerror = () => reject(req.error ?? new Error('No se pudieron listar carpetas guardadas.'));
    });
    db.close();
    return records
      .map(({ id, name, rootPath, lastUsed }) => ({ id, name, rootPath, lastUsed }))
      .sort((a, b) => Date.parse(b.lastUsed) - Date.parse(a.lastUsed));
  } catch {
    return [];
  }
}

export async function getSavedFolderHandle(
  id: string
): Promise<StoredFolderHandleRecord | null> {
  try {
    const db = await openHandleDb();
    const rec = await new Promise<StoredFolderHandleRecord | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(id);
      req.onsuccess = () => resolve((req.result as StoredFolderHandleRecord) ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return rec;
  } catch {
    return null;
  }
}

export async function deleteSavedFolderHandle(id: string): Promise<void> {
  try {
    const db = await openHandleDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore storage delete error
  }
}

export async function reconnectDirectoryHandle(
  handle: FileSystemDirectoryHandleLike
): Promise<boolean> {
  try {
    const perms = handle as unknown as {
      queryPermission?: (opts: { mode: string }) => Promise<string>;
      requestPermission?: (opts: { mode: string }) => Promise<string>;
    };
    if (typeof perms.queryPermission === 'function') {
      const current = await perms.queryPermission({ mode: 'readwrite' });
      if (current === 'granted') return true;
    }
    if (typeof perms.requestPermission === 'function') {
      const next = await perms.requestPermission({ mode: 'readwrite' });
      return next === 'granted';
    }
    return true;
  } catch {
    return false;
  }
}
