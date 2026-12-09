import { parseWorkspace } from './schema'
import type { SceneRepository } from './types'

const DATABASE = 'vj-scenes'
const STORE = 'workspace'
const KEY = 'current'
const MEMORY_KEY = 'memory'
/** Must match src/assets/repository.ts — one database, one schema version. */
const DB_VERSION = 2

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable; scene changes cannot be saved'))
      return
    }
    const request = indexedDB.open(DATABASE, DB_VERSION)
    let blocked = false
    request.onblocked = () => {
      blocked = true
      reject(new Error('Scene storage is blocked by another tab. Close other VJ tabs and retry.'))
    }
    request.onerror = () => reject(request.error ?? new Error('Could not open scene storage'))
    request.onupgradeneeded = () => {
      if (blocked) {
        request.transaction?.abort()
        return
      }
      // v1: scene workspace. v2: media assets (owned by the asset repository).
      request.result.createObjectStore(STORE)
      if (!request.result.objectStoreNames.contains('assets')) {
        request.result.createObjectStore('assets')
      }
    }
    request.onsuccess = () => {
      const database = request.result
      database.onversionchange = () => database.close()
      if (blocked) {
        database.close()
        return
      }
      if (!database.objectStoreNames.contains(STORE)) {
        database.close()
        reject(new Error('Scene storage is corrupt: workspace store is missing'))
        return
      }
      resolve(database)
    }
  })
}

function committedRequest<T>(
  database: IDBDatabase,
  mode: IDBTransactionMode,
  operation: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE, mode, mode === 'readwrite' ? { durability: 'strict' } : undefined)
    transaction.onabort = () => reject(transaction.error ?? new Error('Scene storage transaction was aborted'))
    transaction.onerror = () => reject(transaction.error ?? new Error('Scene storage transaction failed'))
    const request = operation(transaction.objectStore(STORE))
    request.onerror = () => reject(request.error ?? new Error('Scene storage request failed'))
    // A successful put can still be rolled back; only completion confirms the save.
    transaction.oncomplete = () => resolve(request.result)
  })
}

export const sceneRepository: SceneRepository = {
  async load() {
    const database = await openDatabase()
    try {
      const entry = await committedRequest(database, 'readonly', (store) => store.openCursor(KEY))
      return entry === null ? null : parseWorkspace(entry.value)
    } finally {
      database.close()
    }
  },
  async save(workspace) {
    const validated = parseWorkspace(workspace)
    const database = await openDatabase()
    try {
      await committedRequest(database, 'readwrite', (store) => store.put(validated, KEY))
    } finally {
      database.close()
    }
  },
  // Validated by the store on load (parseMemory), which drops bad entries.
  async loadMemory() {
    const database = await openDatabase()
    try {
      const entry = await committedRequest(database, 'readonly', (store) => store.openCursor(MEMORY_KEY))
      return entry === null ? null : entry.value
    } finally {
      database.close()
    }
  },
  async saveMemory(memory) {
    const database = await openDatabase()
    try {
      await committedRequest(database, 'readwrite', (store) => store.put(memory, MEMORY_KEY))
    } finally {
      database.close()
    }
  },
}
