export type SaveSlot = 'main' | 'backup' | 'autosave';

export interface SaveStorageAdapter {
  read(slot: SaveSlot): Promise<unknown | null>;
  write(slot: SaveSlot, value: unknown): Promise<void>;
  remove(slot: SaveSlot): Promise<void>;
}

const DATABASE_NAME = 'the-last-frequency';
const STORE_NAME = 'saves';

export class IndexedDBSaveAdapter implements SaveStorageAdapter {
  private database: Promise<IDBDatabase> | null = null;

  async read(slot: SaveSlot): Promise<unknown | null> {
    const database = await this.openDatabase();
    return new Promise((resolve, reject) => {
      const request = database.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).get(slot);
      request.onsuccess = () => resolve(request.result ?? null);
      request.onerror = () => reject(request.error ?? new Error('Unable to read save data.'));
    });
  }

  async write(slot: SaveSlot, value: unknown): Promise<void> {
    const database = await this.openDatabase();
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, 'readwrite');
      transaction.objectStore(STORE_NAME).put(value, slot);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error('Unable to write save data.'));
      transaction.onabort = () => reject(transaction.error ?? new Error('Save transaction was aborted.'));
    });
  }

  async remove(slot: SaveSlot): Promise<void> {
    const database = await this.openDatabase();
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, 'readwrite');
      transaction.objectStore(STORE_NAME).delete(slot);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error('Unable to remove save data.'));
      transaction.onabort = () => reject(transaction.error ?? new Error('Save transaction was aborted.'));
    });
  }

  private openDatabase(): Promise<IDBDatabase> {
    if (this.database) return this.database;
    const opening = new Promise<IDBDatabase>((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('IndexedDB is unavailable in this browser.'));
        return;
      }
      const request = indexedDB.open(DATABASE_NAME, 1);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(STORE_NAME)) {
          request.result.createObjectStore(STORE_NAME);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('Unable to open the save database.'));
      request.onblocked = () => reject(new Error('The save database upgrade is blocked by another tab.'));
    });
    this.database = opening.catch((error: unknown) => {
      this.database = null;
      throw error;
    });
    return this.database;
  }
}
