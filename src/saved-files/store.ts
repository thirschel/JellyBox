import { ARCHIVE_TOOLS } from '../archives/catalog'
import { CSV_TOOLS } from '../csv/catalog'
import { FILE_TOOLS } from '../files/catalog'
import { MAX_FILE_BYTES, validateFile } from '../files/core'
import { IMAGE_TOOLS } from '../images/catalog'
import type { ToolId } from '../tools/catalog'

export const MAX_SAVED_FILES = 10
export const MAX_SAVED_BYTES = 100 * 1024 * 1024
export const SAVED_FILES_DB_NAME = 'jellybox.saved-files.v1'

export interface SavedFileSummary {
  id: number
  tool: ToolId
  name: string
  size: number
  type: string
  lastModified: number
  savedAt: number
}

interface NewFile extends Omit<SavedFileSummary, 'id'> {
  blob: Blob
}

interface StoreTransaction<T> {
  settings: IDBObjectStore
  files: IDBObjectStore
  blobs: IDBObjectStore
  request<V>(request: IDBRequest<V>, next: (value: V) => void): void
  result(value: T): void
}

const SETTINGS = 'settings'
const FILES = 'files'
const BLOBS = 'blobs'
const ENABLED = 'enabled'
const EPOCH = 'epoch'
const LOCAL_FILE_TOOLS: ReadonlySet<string> = new Set(
  [...FILE_TOOLS, ...CSV_TOOLS, ...IMAGE_TOOLS, ...ARCHIVE_TOOLS].map(({ id }) => id),
)

class SavedFilesError extends Error {}

function storageError(cause: unknown): Error {
  if (cause instanceof SavedFilesError) return cause
  const name = typeof cause === 'object' && cause !== null && 'name' in cause && typeof cause.name === 'string'
    ? cause.name : 'UnknownError'
  if (name === 'QuotaExceededError') {
    return new SavedFilesError('Saved-file storage is full (QuotaExceededError). Clear saved files or free browser storage, then retry. No changes were saved.', { cause })
  }
  if (name === 'AbortError') {
    return new SavedFilesError('The saved-file storage transaction was aborted (AbortError). Retry the action. No changes were saved.', { cause })
  }
  return new SavedFilesError(`Saved-file storage is unavailable or failed (${name}). Allow browser storage and retry in a current browser. Your tool can still run without saving files.`, { cause })
}

function corruptData(): never {
  throw new SavedFilesError('Saved-file data is invalid or corrupted. Turn file saving off to clear it, then enable saving again and reopen the originals.')
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let request: IDBOpenDBRequest
    try {
      if (typeof globalThis.indexedDB?.open !== 'function') {
        throw new SavedFilesError('Saved-file storage requires IndexedDB. Allow browser storage or use a current browser. Your tool can still run without saving files.')
      }
      request = indexedDB.open(SAVED_FILES_DB_NAME, 2)
    } catch (error) {
      reject(storageError(error))
      return
    }

    let failed = false
    let upgradeError: unknown
    request.onblocked = () => {
      failed = true
      reject(new SavedFilesError('Saved-file storage is blocked by another tab. Close other Jellybox tabs and retry.'))
    }
    request.onupgradeneeded = (event) => {
      try {
        if (failed) {
          request.transaction?.abort()
          return
        }
        if (event.oldVersion === 0) {
          request.result.createObjectStore(SETTINGS).put(false, ENABLED)
          request.result.createObjectStore(FILES, { keyPath: 'id', autoIncrement: true })
          request.result.createObjectStore(BLOBS)
        }
        const settings = request.transaction!.objectStore(SETTINGS)
        const existing = settings.getKey(EPOCH)
        existing.onsuccess = () => {
          try {
            if (existing.result === undefined) settings.add(0, EPOCH)
          } catch (error) {
            upgradeError = error
            request.transaction?.abort()
          }
        }
      } catch (error) {
        upgradeError = error
        request.transaction?.abort()
      }
    }
    request.onerror = () => reject(storageError(upgradeError ?? request.error))
    request.onsuccess = () => {
      const database = request.result
      database.onversionchange = () => database.close()
      if (failed) database.close()
      else resolve(database)
    }
  })
}

async function transaction<T>(
  mode: 'readonly' | 'readwrite',
  run: (context: StoreTransaction<T>) => void,
): Promise<T> {
  const database = await openDatabase()
  try {
    return await new Promise<T>((resolve, reject) => {
      let active: IDBTransaction
      try {
        // Every mutation shares the consent lock, including deletes and clear-all.
        active = database.transaction([SETTINGS, FILES, BLOBS], mode)
      } catch (error) {
        reject(storageError(error))
        return
      }
      let result: T
      let failure: Error | undefined
      const abort = (error: unknown) => {
        failure = storageError(error)
        active.abort()
      }
      active.oncomplete = () => resolve(result)
      active.onabort = () => reject(failure ?? storageError(active.error ?? new DOMException('Transaction aborted', 'AbortError')))
      try {
        const settings = active.objectStore(SETTINGS)
        const files = active.objectStore(FILES)
        const blobs = active.objectStore(BLOBS)
        if (settings.keyPath !== null || files.keyPath !== 'id' || !files.autoIncrement || blobs.keyPath !== null) corruptData()
        run({
          settings,
          files,
          blobs,
          request(request, next) {
            request.onsuccess = () => {
              try {
                next(request.result)
              } catch (error) {
                abort(error)
              }
            }
          },
          result(value) { result = value },
        })
      } catch (error) {
        abort(error)
      }
    })
  } finally {
    database.close()
  }
}

function localTool(value: unknown): value is ToolId {
  return typeof value === 'string' && LOCAL_FILE_TOOLS.has(value)
}

function validDate(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && !Number.isNaN(new Date(value).getTime())
}

function storedSummary(value: unknown, key: IDBValidKey): SavedFileSummary {
  if (typeof value !== 'object' || value === null
    || !('id' in value) || value.id !== key || typeof value.id !== 'number' || !Number.isSafeInteger(value.id) || value.id <= 0
    || !('tool' in value) || !localTool(value.tool)
    || !('name' in value) || typeof value.name !== 'string' || value.name.length > 1024
    || !('size' in value) || typeof value.size !== 'number' || !Number.isSafeInteger(value.size) || value.size < 0 || value.size > MAX_FILE_BYTES
    || !('type' in value) || typeof value.type !== 'string' || value.type.length > 255
    || !('lastModified' in value) || !validDate(value.lastModified)
    || !('savedAt' in value) || !validDate(value.savedAt) || value.savedAt < 0) corruptData()
  return summary(value as SavedFileSummary)
}

function summary({ id, tool, name, size, type, lastModified, savedAt }: SavedFileSummary): SavedFileSummary {
  return { id, tool, name, size, type, lastModified, savedAt }
}

function validEpoch(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function epochError(): never {
  throw new SavedFilesError(`The saved-file consent epoch is invalid, corrupted, or exhausted. Reload Jellybox. If this persists, remove only the "${SAVED_FILES_DB_NAME}" IndexedDB database in browser site storage, then reopen the originals.`)
}

function readEpoch<T>(context: StoreTransaction<T>, next: (epoch: number) => void): void {
  context.request(context.settings.get(EPOCH), (value: unknown) => {
    if (!validEpoch(value)) epochError()
    next(value)
  })
}

function advanceEpoch<T>(context: StoreTransaction<T>, next: (epoch: number) => void): void {
  readEpoch(context, (current) => {
    if (current === Number.MAX_SAFE_INTEGER) epochError()
    const epoch = current + 1
    context.settings.put(epoch, EPOCH)
    next(epoch)
  })
}

function readConsent<T>(context: StoreTransaction<T>, next: (enabled: boolean, epoch: number) => void): void {
  context.request(context.settings.get(ENABLED), (value: unknown) => {
    if (typeof value !== 'boolean') corruptData()
    readEpoch(context, (epoch) => next(value, epoch))
  })
}

function readFiles<T>(context: StoreTransaction<T>, next: (files: SavedFileSummary[]) => void): void {
  const files: SavedFileSummary[] = []
  let bytes = 0
  context.request(context.files.openCursor(), (cursor) => {
    if (!cursor) {
      // Check payload membership without fetching Blob values on list refreshes.
      const missing = new Set(files.map(({ id }) => id))
      context.request(context.blobs.openKeyCursor(), (blob) => {
        if (!blob) {
          if (missing.size) corruptData()
          next(files)
          return
        }
        if (typeof blob.primaryKey !== 'number' || !missing.delete(blob.primaryKey)) corruptData()
        blob.continue()
      })
      return
    }
    const file = storedSummary(cursor.value, cursor.primaryKey)
    files.push(file)
    bytes += file.size
    if (files.length > MAX_SAVED_FILES || bytes > MAX_SAVED_BYTES) corruptData()
    cursor.continue()
  })
}

export function readSavedFiles(): Promise<{ enabled: boolean; epoch: number; files: SavedFileSummary[] }> {
  return transaction('readonly', (context) => {
    readConsent(context, (enabled, epoch) => {
      readFiles(context, (files) => {
        if (!enabled && files.length) corruptData()
        context.result({ enabled, epoch, files: files.reverse() })
      })
    })
  })
}

export async function setFileSaving(enabled: boolean): Promise<number> {
  if (typeof enabled !== 'boolean') throw new SavedFilesError('Choose whether file saving is enabled or disabled.')
  return transaction('readwrite', (context) => {
    advanceEpoch(context, (epoch) => {
      context.settings.put(enabled, ENABLED)
      if (!enabled) {
        context.files.clear()
        context.blobs.clear()
      }
      context.result(epoch)
    })
  })
}

/**
 * Call only for newly opened originals in browser-local FILE workspaces, never
 * outputs, text-derived Files, or reopened saved entries. File has no provenance.
 * Capture expectedEpoch synchronously from the last verified active snapshot at
 * selection time, before awaiting file processing or storage availability.
 */
export async function saveRecentFiles(tool: ToolId, files: readonly File[], expectedEpoch: number): Promise<boolean> {
  if (!localTool(tool)) {
    throw new SavedFilesError('Only browser-local file tools can save originals. Text tools and native PDF tools are not supported.')
  }
  if (!validEpoch(expectedEpoch)) {
    throw new SavedFilesError('Saving originals requires a valid consent epoch captured at file-selection time. Refresh the saved-files state and select the originals again.')
  }
  if (!Array.isArray(files)) throw new SavedFilesError('Choose a list of original local files, not pasted text or generated outputs.')
  const additions = files.map((file): NewFile => {
    validateFile(file)
    const { name, size, type, lastModified } = file
    const blob = Blob.prototype.slice.call(file, 0, size, type)
    if (blob.size !== size || blob.type !== type || !validDate(lastModified)) {
      throw new SavedFilesError('The original file bytes and metadata do not match. Select the original file again.')
    }
    return { tool, name, size, type, lastModified, savedAt: Date.now(), blob }
  })
  if (!additions.length) return false

  return transaction('readwrite', (context) => {
    readConsent(context, (enabled, epoch) => {
      if (!enabled || epoch !== expectedEpoch) {
        context.result(false)
        return
      }
      readFiles(context, (retained) => {
        let bytes = retained.reduce((total, file) => total + file.size, 0)
        for (const { blob, ...metadata } of additions) {
          context.request(context.files.add(metadata), (key) => {
            const file = storedSummary({ ...metadata, id: key }, key)
            retained.push(file)
            bytes += file.size
            while (retained.length > MAX_SAVED_FILES || bytes > MAX_SAVED_BYTES) {
              const oldest = retained.shift()
              if (!oldest) corruptData()
              context.files.delete(oldest.id)
              context.blobs.delete(oldest.id)
              bytes -= oldest.size
            }
            context.blobs.add(blob, file.id)
          })
        }
        context.result(true)
      })
    })
  })
}

function validateId(id: number): void {
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw new SavedFilesError('Choose a saved file with a valid positive integer ID. Refresh the saved-files list and retry.')
  }
}

export async function getSavedFile(id: number): Promise<{ tool: ToolId; file: File }> {
  validateId(id)
  return transaction('readonly', (context) => {
    readConsent(context, (enabled) => {
      context.request(context.files.get(id), (value: unknown) => {
        if (value === undefined) {
          throw new SavedFilesError('This saved file is no longer available. Refresh the saved-files list or reopen the original file.')
        }
        const saved = storedSummary(value, id)
        if (!enabled) corruptData()
        context.request(context.blobs.get(id), (blob: unknown) => {
          if (typeof Blob !== 'function' || !(blob instanceof Blob) || blob.size !== saved.size || blob.type !== saved.type) corruptData()
          const file = new File([blob], saved.name, { type: saved.type, lastModified: saved.lastModified })
          validateFile(file)
          if (file.name !== saved.name || file.size !== saved.size || file.type !== saved.type || file.lastModified !== saved.lastModified) corruptData()
          context.result({ tool: saved.tool, file })
        })
      })
    })
  })
}

export async function deleteSavedFile(id: number): Promise<void> {
  validateId(id)
  return transaction('readwrite', (context) => {
    context.files.delete(id)
    context.blobs.delete(id)
    context.result(undefined)
  })
}

export function clearSavedFiles(): Promise<number> {
  return transaction('readwrite', (context) => {
    advanceEpoch(context, (epoch) => {
      context.files.clear()
      context.blobs.clear()
      context.result(epoch)
    })
  })
}
