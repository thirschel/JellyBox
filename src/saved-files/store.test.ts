import { IDBFactory, IDBObjectStore } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ARCHIVE_TOOLS } from '../archives/catalog'
import { CSV_TOOLS } from '../csv/catalog'
import { FILE_TOOLS } from '../files/catalog'
import { MAX_FILE_BYTES } from '../files/core'
import { IMAGE_TOOLS } from '../images/catalog'
import type { ToolId } from '../tools/catalog'
import {
  clearSavedFiles, deleteSavedFile, getSavedFile, MAX_SAVED_BYTES, MAX_SAVED_FILES,
  readSavedFiles, SAVED_FILES_DB_NAME, saveRecentFiles, setFileSaving,
} from './store'

beforeEach(() => vi.stubGlobal('indexedDB', new IDBFactory()))
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function original(name = 'original.bin', bytes: BlobPart[] = [Uint8Array.of(0, 255, 128, 10)]): File {
  return new File(bytes, name, { type: 'application/octet-stream', lastModified: 123456789 })
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(SAVED_FILES_DB_NAME)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function mutate(run: (transaction: IDBTransaction) => void): Promise<void> {
  const database = await openDatabase()
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(['settings', 'files', 'blobs'], 'readwrite')
      transaction.oncomplete = () => resolve()
      transaction.onabort = () => reject(transaction.error)
      run(transaction)
    })
  } finally {
    database.close()
  }
}

async function rawValue(store: string, key: IDBValidKey): Promise<unknown> {
  const database = await openDatabase()
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(store, 'readonly')
      const request = transaction.objectStore(store).get(key)
      transaction.oncomplete = () => resolve(request.result)
      transaction.onabort = () => reject(transaction.error)
    })
  } finally {
    database.close()
  }
}

function delayNextOpen(): Promise<() => void> {
  const open = indexedDB.open.bind(indexedDB)
  return new Promise((resolve) => {
    vi.spyOn(indexedDB, 'open').mockImplementationOnce((name, version) => {
      const request = open(name, version)
      request.addEventListener('success', (event) => {
        event.stopImmediatePropagation()
        resolve(() => { request.onsuccess?.call(request, event) })
      }, { once: true })
      return request
    })
  })
}

async function seedVersionOne(enabled: boolean, epoch?: number): Promise<File> {
  const file = original('legacy.bin')
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.open(SAVED_FILES_DB_NAME, 1)
    request.onupgradeneeded = () => {
      const settings = request.result.createObjectStore('settings')
      settings.put(enabled, 'enabled')
      settings.put({ keep: true }, 'unrelated')
      if (epoch !== undefined) settings.put(epoch, 'epoch')
      const files = request.result.createObjectStore('files', { keyPath: 'id', autoIncrement: true })
      const blobs = request.result.createObjectStore('blobs')
      if (enabled) {
        files.add({
          id: 1, tool: 'file-inspector', name: file.name, size: file.size,
          type: file.type, lastModified: file.lastModified, savedAt: 123,
        })
        blobs.add(file.slice(0, file.size, file.type), 1)
      }
    }
    request.onsuccess = () => {
      request.result.close()
      resolve()
    }
    request.onerror = () => reject(request.error)
  })
  return file
}

async function retainOne(): Promise<number> {
  const epoch = await setFileSaving(true)
  await saveRecentFiles('file-inspector', [original()], epoch)
  const { files } = await readSavedFiles()
  return files[0]!.id
}

describe('saved originals', () => {
  it('starts disabled and does not retain files before explicit consent', async () => {
    expect(await readSavedFiles()).toEqual({ enabled: false, epoch: 0, files: [] })
    await expect(saveRecentFiles('file-inspector', [original()], 0)).resolves.toBe(false)
    expect(await readSavedFiles()).toEqual({ enabled: false, epoch: 0, files: [] })
  })

  it('persists consent across module instances and stores a Blob with exact original bytes and metadata', async () => {
    const input = new File([Uint8Array.of(0, 255, 1, 128, 13, 10)], '原本 🐙.bin', {
      type: 'application/x-original',
      lastModified: 0,
    })
    const epoch = await setFileSaving(true)
    await expect(saveRecentFiles('file-checksum', [input], epoch)).resolves.toBe(true)

    vi.resetModules()
    const otherTab = await import('./store')
    const saved = await otherTab.readSavedFiles()
    expect(saved.enabled).toBe(true)
    expect(saved.epoch).toBe(epoch)
    expect(saved.files).toHaveLength(1)
    const entry = saved.files[0]!
    expect(entry).toEqual({
      id: expect.any(Number), tool: 'file-checksum', name: input.name, size: input.size,
      type: input.type, lastModified: 0, savedAt: expect.any(Number),
    })
    expect(entry).not.toHaveProperty('blob')
    const blob = await rawValue('blobs', entry.id)
    expect(blob).toBeInstanceOf(Blob)
    expect(blob).not.toBeInstanceOf(File)
    const restored = await otherTab.getSavedFile(entry.id)
    expect(restored.tool).toBe('file-checksum')
    expect(restored.file).toBeInstanceOf(File)
    expect(restored.file.name).toBe(input.name)
    expect(restored.file.type).toBe(input.type)
    expect(restored.file.lastModified).toBe(0)
    expect(new Uint8Array(await restored.file.arrayBuffer())).toEqual(new Uint8Array(await input.arrayBuffer()))
  })

  it('lists only metadata and payload keys without fetching retained Blob values', async () => {
    await retainOne()
    const get = vi.spyOn(IDBObjectStore.prototype, 'get')
    const cursor = vi.spyOn(IDBObjectStore.prototype, 'openCursor')
    expect((await readSavedFiles()).files).toHaveLength(1)
    expect(get.mock.contexts.map((store) => (store as IDBObjectStore).name)).not.toContain('blobs')
    expect(cursor.mock.contexts.map((store) => (store as IDBObjectStore).name)).not.toContain('blobs')
  })

  it('retains the latest ten by increasing ID, including timestamp ties, clock rollback, and duplicates', async () => {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(2000)
    const epoch = await setFileSaving(true)
    const inputs = Array.from({ length: 12 }, (_, index) => original(`${index}.bin`, []))
    await saveRecentFiles('zip-create', inputs, epoch)
    const first = (await readSavedFiles()).files
    expect(first.map(({ name }) => name)).toEqual(inputs.slice(2).reverse().map(({ name }) => name))
    expect(first).toHaveLength(MAX_SAVED_FILES)
    expect(first.every(({ savedAt }) => savedAt === 2000)).toBe(true)
    expect(first.map(({ id }) => id)).toEqual(first.map(({ id }) => id).sort((a, b) => b - a))
    await expect(getSavedFile(first.at(-1)!.id - 1)).rejects.toThrow(/no longer available/)

    clock.mockReturnValue(1000)
    await saveRecentFiles('zip-create', [inputs[11]!], epoch)
    const latest = (await readSavedFiles()).files
    expect(latest).toHaveLength(MAX_SAVED_FILES)
    expect(latest.slice(0, 2).map(({ name }) => name)).toEqual(['11.bin', '11.bin'])
    expect(latest[0]!.id).toBeGreaterThan(first[0]!.id)
    expect(latest[0]!.savedAt).toBe(1000)
    expect(latest[1]!.savedAt).toBe(2000)
  })

  it('includes exactly 100 MiB and evicts the oldest whole file when one extra byte is opened', async () => {
    const epoch = await setFileSaving(true)
    const full = new Blob([new Uint8Array(MAX_FILE_BYTES)])
    const inputs = [
      ...Array.from({ length: 6 }, (_, index) => original(`full-${index}.bin`, [full])),
      original('tail.bin', [new Uint8Array(MAX_SAVED_BYTES - 6 * MAX_FILE_BYTES)]),
    ]
    await saveRecentFiles('file-inspector', inputs, epoch)
    const before = (await readSavedFiles()).files
    expect(before).toHaveLength(7)
    expect(before.reduce((total, { size }) => total + size, 0)).toBe(MAX_SAVED_BYTES)
    await saveRecentFiles('file-inspector', [original('one-byte.bin', [Uint8Array.of(42)])], epoch)
    const after = (await readSavedFiles()).files
    expect(after.map(({ name }) => name)).toEqual(['one-byte.bin', 'tail.bin', 'full-5.bin', 'full-4.bin', 'full-3.bin', 'full-2.bin', 'full-1.bin'])
    expect(after.reduce((total, { size }) => total + size, 0)).toBe(MAX_SAVED_BYTES - MAX_FILE_BYTES + 1)
    await expect(getSavedFile(before.at(-1)!.id)).rejects.toThrow(/no longer available/)
  })

  it('deletes only the requested file, treats a missing deletion as idempotent, and clears without revoking consent', async () => {
    const id = await retainOne()
    const { epoch } = await readSavedFiles()
    await saveRecentFiles('csv', [original('table.csv')], epoch)
    await deleteSavedFile(id)
    await deleteSavedFile(id)
    await expect(getSavedFile(id)).rejects.toThrow(/reopen the original/)
    expect((await readSavedFiles()).files.map(({ name }) => name)).toEqual(['table.csv'])
    const cleared = await clearSavedFiles()
    expect(await readSavedFiles()).toEqual({ enabled: true, epoch: cleared, files: [] })
    await saveRecentFiles('csv', [original('next.csv')], cleared)
    expect((await readSavedFiles()).files[0]!.id).toBeGreaterThan(id)
  })

  it('disabling clears retained files but does not touch unrelated settings', async () => {
    await retainOne()
    await mutate((transaction) => transaction.objectStore('settings').put({ keep: 'this' }, 'unrelated'))
    const disabled = await setFileSaving(false)
    expect(await readSavedFiles()).toEqual({ enabled: false, epoch: disabled, files: [] })
    expect(await rawValue('settings', 'unrelated')).toEqual({ keep: 'this' })
    await expect(saveRecentFiles('file-inspector', [original('not-retained.bin')], disabled)).resolves.toBe(false)
    expect(await readSavedFiles()).toEqual({ enabled: false, epoch: disabled, files: [] })
    const enabled = await setFileSaving(true)
    expect(await readSavedFiles()).toEqual({ enabled: true, epoch: enabled, files: [] })
  })
})

describe('selection-time consent epochs', () => {
  it('advances the persisted epoch on every setting action and clear, even without a status change', async () => {
    expect(await setFileSaving(false)).toBe(1)
    expect(await clearSavedFiles()).toBe(2)
    expect(await setFileSaving(true)).toBe(3)
    expect(await setFileSaving(true)).toBe(4)
    await expect(saveRecentFiles('csv', [original()], 4)).resolves.toBe(true)
    expect((await readSavedFiles()).epoch).toBe(4)
    expect(await clearSavedFiles()).toBe(5)
    expect(await readSavedFiles()).toEqual({ enabled: true, epoch: 5, files: [] })
  })

  it('does not admit a pre-opt-in selection whose database open completes after opt-in', async () => {
    const selected = await readSavedFiles()
    const opened = delayNextOpen()
    const saving = saveRecentFiles('csv', [original('selected-while-off.csv')], selected.epoch)
    const release = await opened
    const epoch = await setFileSaving(true)
    release()
    await expect(saving).resolves.toBe(false)
    expect(await readSavedFiles()).toEqual({ enabled: true, epoch, files: [] })
    await expect(saveRecentFiles('csv', [original('selected-after-opt-in.csv')], epoch)).resolves.toBe(true)
  })

  it.each(['disable', 'clear', 'disable/re-enable', 'clear/re-enable', 'enable-again'])(
    'invalidates delayed-open saves across %s before reading retained files',
    async (action) => {
      await retainOne()
      const selected = await readSavedFiles()
      const opened = delayNextOpen()
      const saving = saveRecentFiles('csv', [original('selected-before-action.csv')], selected.epoch)
      const release = await opened
      if (action.startsWith('disable')) await setFileSaving(false)
      else if (action.startsWith('clear')) await clearSavedFiles()
      if (action.endsWith('re-enable') || action === 'enable-again') await setFileSaving(true)
      const committed = await readSavedFiles()
      expect(committed.epoch).toBeGreaterThan(selected.epoch)
      const cursor = vi.spyOn(IDBObjectStore.prototype, 'openCursor')
      const add = vi.spyOn(IDBObjectStore.prototype, 'add')
      release()
      await expect(saving).resolves.toBe(false)
      expect(cursor).not.toHaveBeenCalled()
      expect(add).not.toHaveBeenCalled()
      expect(await readSavedFiles()).toEqual(committed)
    },
  )

  it('allows delayed-open saves when the verified active epoch has not changed', async () => {
    const epoch = await setFileSaving(true)
    const opened = delayNextOpen()
    const saving = saveRecentFiles('csv', [original('current.csv')], epoch)
    const release = await opened
    release()
    await expect(saving).resolves.toBe(true)
    expect((await readSavedFiles()).files.map(({ name }) => name)).toEqual(['current.csv'])
  })

  it('allocates distinct increasing committed epochs across concurrent tabs', async () => {
    const epochs = await Promise.all([
      setFileSaving(true), clearSavedFiles(), setFileSaving(false), setFileSaving(true),
    ])
    expect([...epochs].sort((a, b) => a - b)).toEqual([1, 2, 3, 4])
    const current = await readSavedFiles()
    expect(current.epoch).toBe(4)
    expect(current.files).toEqual([])
  })

  it('reports skipped and empty selections as false without changing the generation or retained data', async () => {
    const epoch = await setFileSaving(true)
    await expect(saveRecentFiles('csv', [], epoch)).resolves.toBe(false)
    await expect(saveRecentFiles('csv', [original()], epoch - 1)).resolves.toBe(false)
    await expect(saveRecentFiles('csv', ['text' as unknown as File], epoch - 1)).rejects.toThrow(/actual local file/)
    expect(await readSavedFiles()).toEqual({ enabled: true, epoch, files: [] })
  })

  it.each([undefined, null, -1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, '1'])(
    'rejects invalid selection epochs before opening storage: %s',
    async (epoch) => {
      const open = vi.spyOn(indexedDB, 'open')
      await expect(saveRecentFiles('csv', [original()], epoch as number)).rejects.toThrow(/valid consent epoch.*file-selection time/)
      expect(open).not.toHaveBeenCalled()
    },
  )
})

describe('epoch schema migration', () => {
  it.each([
    { enabled: false, epoch: undefined },
    { enabled: true, epoch: undefined },
    { enabled: true, epoch: 17 },
  ])('upgrades v1 without replacing consent, originals, existing epochs, or unrelated settings: %j', async ({ enabled, epoch }) => {
    const input = await seedVersionOne(enabled, epoch)
    const saved = await readSavedFiles()
    expect(saved.enabled).toBe(enabled)
    expect(saved.epoch).toBe(epoch ?? 0)
    expect(saved.files).toHaveLength(enabled ? 1 : 0)
    expect(await rawValue('settings', 'unrelated')).toEqual({ keep: true })
    if (enabled) {
      const restored = await getSavedFile(1)
      expect(restored.file.name).toBe(input.name)
      expect(await restored.file.arrayBuffer()).toEqual(await input.arrayBuffer())
    }
    const next = await setFileSaving(true)
    expect(next).toBe((epoch ?? 0) + 1)
    await expect(saveRecentFiles('csv', [original('new.csv')], next)).resolves.toBe(true)
    if (enabled) expect((await readSavedFiles()).files[0]!.id).toBeGreaterThan(1)
    const database = await openDatabase()
    expect(database.version).toBe(2)
    database.close()
  })

  it.each([undefined, null, -1, 0.5, NaN, Infinity, '0'])('does not silently reinitialize a malformed epoch in an existing v2 database: %s', async (value) => {
    await readSavedFiles()
    await mutate((transaction) => {
      const settings = transaction.objectStore('settings')
      if (value === undefined) settings.delete('epoch')
      else settings.put(value, 'epoch')
    })
    await expect(readSavedFiles()).rejects.toThrow(/consent epoch.*remove only/)
    await expect(saveRecentFiles('csv', [original()], 0)).rejects.toThrow(/consent epoch.*remove only/)
  })

  it('refuses to wrap an exhausted epoch or partially clear retained originals', async () => {
    await retainOne()
    await mutate((transaction) => transaction.objectStore('settings').put(Number.MAX_SAFE_INTEGER, 'epoch'))
    const before = await readSavedFiles()
    await expect(setFileSaving(false)).rejects.toThrow(/consent epoch.*exhausted/)
    await expect(clearSavedFiles()).rejects.toThrow(/consent epoch.*exhausted/)
    expect(await readSavedFiles()).toEqual(before)
  })
})

describe('cross-tab transactions', () => {
  it.each([true, false])('does not resurrect files when a save and disable overlap (save first: %s)', async (saveFirst) => {
    await retainOne()
    const { epoch } = await readSavedFiles()
    vi.resetModules()
    const otherTab = await import('./store')
    const saving = () => saveRecentFiles('file-inspector', [original('racing.bin')], epoch)
    const disabling = () => otherTab.setFileSaving(false)
    await Promise.all(saveFirst ? [saving(), disabling()] : [disabling(), saving()])
    expect(await readSavedFiles()).toEqual({ enabled: false, epoch: epoch + 1, files: [] })
  })

  it('rechecks persisted consent behind another tab’s uncommitted disable/reset', async () => {
    await retainOne()
    const { epoch } = await readSavedFiles()
    const database = await openDatabase()
    try {
      const disabling = new Promise<void>((resolve, reject) => {
        const transaction = database.transaction(['settings', 'files', 'blobs'], 'readwrite')
        transaction.oncomplete = () => resolve()
        transaction.onabort = () => reject(transaction.error)
        transaction.objectStore('settings').put(false, 'enabled')
        transaction.objectStore('settings').put(epoch + 1, 'epoch')
        transaction.objectStore('files').clear()
        transaction.objectStore('blobs').clear()
      })
      await Promise.all([disabling, saveRecentFiles('csv', [original('racing.csv')], epoch)])
      expect(await readSavedFiles()).toEqual({ enabled: false, epoch: epoch + 1, files: [] })
    } finally {
      database.close()
    }
  })

  it('serializes competing saves and evictions without losing either tab’s newest files', async () => {
    const epoch = await setFileSaving(true)
    await saveRecentFiles('file-inspector', Array.from({ length: 9 }, (_, index) => original(`old-${index}`)), epoch)
    await Promise.all([
      saveRecentFiles('file-inspector', [original('tab-a')], epoch),
      saveRecentFiles('csv', [original('tab-b')], epoch),
    ])
    const { files } = await readSavedFiles()
    expect(files).toHaveLength(MAX_SAVED_FILES)
    expect(new Set(files.slice(0, 2).map(({ name }) => name))).toEqual(new Set(['tab-a', 'tab-b']))
    expect(files.map(({ name }) => name)).not.toContain('old-0')
  })
})

describe('input boundaries', () => {
  it.each([...FILE_TOOLS, ...CSV_TOOLS, ...IMAGE_TOOLS, ...ARCHIVE_TOOLS].map(({ id }) => id))('accepts the catalog file target %s', async (tool) => {
    const epoch = await setFileSaving(true)
    await saveRecentFiles(tool, [original()], epoch)
    expect((await readSavedFiles()).files[0]!.tool).toBe(tool)
  })

  it.each(['pdf-merge', 'pdf-extract', 'pdf-reorder', 'json', 'hash', 'qr', 'diff', 'image-preview', 'unknown'])('rejects non-file target %s even while disabled', async (tool) => {
    await expect(saveRecentFiles(tool as ToolId, [original()], 0)).rejects.toThrow(/Only browser-local file tools/)
    expect(await readSavedFiles()).toEqual({ enabled: false, epoch: 0, files: [] })
  })

  it.each(['pasted text', new Blob(['output']), { name: 'fake.bin', size: 0, type: '', lastModified: 0 }])('rejects text, plain Blobs, and file-shaped objects before checking consent: %j', async (file) => {
    await expect(saveRecentFiles('csv', [file as File], 0)).rejects.toThrow(/actual local file/)
    expect(await readSavedFiles()).toEqual({ enabled: false, epoch: 0, files: [] })
  })

  it('validates the entire selection before writing any file, including the 16 MiB limit while disabled', async () => {
    const huge = original('too-large.bin', [new Uint8Array(MAX_FILE_BYTES + 1)])
    await expect(saveRecentFiles('file-inspector', [huge], 0)).rejects.toThrow(/at most 16 MiB/)
    const epoch = await setFileSaving(true)
    await expect(saveRecentFiles('zip-create', [original(), huge], epoch)).rejects.toThrow(/at most 16 MiB/)
    expect(await readSavedFiles()).toEqual({ enabled: true, epoch, files: [] })
  })

  it.each([null, 'pasted text', { length: 1, 0: 'not a File' }])('rejects an invalid selection container %j', async (files) => {
    await expect(saveRecentFiles('csv', files as unknown as File[], 0)).rejects.toThrow(/list of original local files/)
  })

  it.each([0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])('rejects invalid saved-file ID %s', async (id) => {
    await expect(getSavedFile(id)).rejects.toThrow(/valid positive integer ID/)
    await expect(deleteSavedFile(id)).rejects.toThrow(/valid positive integer ID/)
  })
})

describe('storage failures', () => {
  it('reports missing IndexedDB explicitly instead of returning an empty success', async () => {
    vi.stubGlobal('indexedDB', undefined)
    await expect(readSavedFiles()).rejects.toThrow(/requires IndexedDB/)
    await expect(saveRecentFiles('csv', [original()], 0)).rejects.toThrow(/requires IndexedDB/)
    await expect(setFileSaving(false)).rejects.toThrow(/requires IndexedDB/)
  })

  it('reports denied storage access and lets the caller handle the failure', async () => {
    vi.spyOn(indexedDB, 'open').mockImplementation(() => { throw new DOMException('Denied', 'SecurityError') })
    await expect(readSavedFiles()).rejects.toThrow(/SecurityError.*Allow browser storage/)
    const runTool = vi.fn()
    await saveRecentFiles('file-inspector', [original()], 0).catch(() => undefined)
    runTool()
    expect(runTool).toHaveBeenCalledOnce()
  })

  it('rolls back the entire batch and any eviction when quota is exhausted', async () => {
    const epoch = await setFileSaving(true)
    await saveRecentFiles('file-inspector', Array.from({ length: MAX_SAVED_FILES }, (_, index) => original(`keep-${index}`)), epoch)
    const before = await readSavedFiles()
    const add = IDBObjectStore.prototype.add
    let writes = 0
    vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementation(function (this: IDBObjectStore, value, key) {
      if (this.name === 'files' && ++writes === 2) throw new DOMException('Full', 'QuotaExceededError')
      return add.call(this, value, key)
    })
    await expect(saveRecentFiles('csv', [original('new-a'), original('new-b')], epoch)).rejects.toThrow(/full \(QuotaExceededError\).*Clear saved files/)
    expect(await readSavedFiles()).toEqual(before)
  })

  it('does not resolve on request success when the transaction subsequently aborts', async () => {
    await retainOne()
    const before = await readSavedFiles()
    const add = IDBObjectStore.prototype.add
    vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementation(function (this: IDBObjectStore, value, key) {
      const request = add.call(this, value, key)
      request.addEventListener('success', () => queueMicrotask(() => this.transaction.abort()), { once: true })
      return request
    })
    await expect(saveRecentFiles('csv', [original('aborted.csv')], before.epoch)).rejects.toThrow(/aborted \(AbortError\)/)
    expect(await readSavedFiles()).toEqual(before)
  })

  it('rolls back an already executed eviction together with the new file and payload', async () => {
    const epoch = await setFileSaving(true)
    await saveRecentFiles('file-inspector', Array.from({ length: MAX_SAVED_FILES }, (_, index) => original(`keep-${index}`)), epoch)
    const before = await readSavedFiles()
    const remove = IDBObjectStore.prototype.delete
    vi.spyOn(IDBObjectStore.prototype, 'delete').mockImplementation(function (this: IDBObjectStore, key) {
      const request = remove.call(this, key)
      if (this.name === 'files') {
        request.addEventListener('success', () => this.transaction.abort(), { once: true })
      }
      return request
    })
    await expect(saveRecentFiles('csv', [original('do-not-retain.csv')], epoch)).rejects.toThrow(/aborted \(AbortError\)/)
    expect(await readSavedFiles()).toEqual(before)
    expect((await getSavedFile(before.files.at(-1)!.id)).file.name).toBe('keep-0')
  })

  it.each(['disable', 'clear'])('rolls back the epoch, consent, and deletion if %s aborts', async (action) => {
    await retainOne()
    const before = await readSavedFiles()
    const clear = IDBObjectStore.prototype.clear
    vi.spyOn(IDBObjectStore.prototype, 'clear').mockImplementation(function (this: IDBObjectStore) {
      const request = clear.call(this)
      request.addEventListener('success', () => this.transaction.abort(), { once: true })
      return request
    })
    await expect(action === 'disable' ? setFileSaving(false) : clearSavedFiles()).rejects.toThrow(/aborted \(AbortError\)/)
    expect(await readSavedFiles()).toEqual(before)
  })

  it.each([
    { size: -1 }, { size: MAX_FILE_BYTES + 1 }, { type: null }, { tool: 'pdf-merge' },
    { name: null }, { savedAt: NaN }, { lastModified: Infinity },
  ])('reports corrupted stored entries rather than skipping them: %j', async (patch) => {
    const id = await retainOne()
    const { epoch } = await readSavedFiles()
    await mutate((transaction) => {
      const files = transaction.objectStore('files')
      const request = files.get(id)
      request.onsuccess = () => files.put({ ...request.result, ...patch })
    })
    await expect(readSavedFiles()).rejects.toThrow(/invalid or corrupted.*Turn file saving off/)
    await expect(getSavedFile(id)).rejects.toThrow(/invalid or corrupted/)
    await expect(saveRecentFiles('csv', [original('do-not-write.csv')], epoch)).rejects.toThrow(/invalid or corrupted/)
    const disabled = await setFileSaving(false)
    expect(await readSavedFiles()).toEqual({ enabled: false, epoch: disabled, files: [] })
  })

  it.each([undefined, {}, new Blob(['wrong bytes'])])('rejects missing or corrupted payloads on retrieval: %j', async (blob) => {
    const id = await retainOne()
    await mutate((transaction) => {
      const blobs = transaction.objectStore('blobs')
      if (blob === undefined) blobs.delete(id)
      else blobs.put(blob, id)
    })
    await expect(getSavedFile(id)).rejects.toThrow(/invalid or corrupted.*Turn file saving off/)
    if (blob === undefined) await expect(readSavedFiles()).rejects.toThrow(/invalid or corrupted/)
    const disabled = await setFileSaving(false)
    expect(await readSavedFiles()).toEqual({ enabled: false, epoch: disabled, files: [] })
  })

  it('rejects payload metadata mismatches rather than reconstructing a different file', async () => {
    const id = await retainOne()
    await mutate((transaction) => {
      const files = transaction.objectStore('files')
      const request = files.get(id)
      request.onsuccess = () => files.put({ ...request.result, size: 2 })
    })
    await expect(getSavedFile(id)).rejects.toThrow(/invalid or corrupted/)
  })

  it('rejects a corrupted filename that File would silently normalize', async () => {
    const id = await retainOne()
    await mutate((transaction) => {
      const files = transaction.objectStore('files')
      const request = files.get(id)
      request.onsuccess = () => files.put({ ...request.result, name: '\ud800' })
    })
    await expect(getSavedFile(id)).rejects.toThrow(/invalid or corrupted/)
  })

  it.each([undefined, null, 'true', 1])('does not interpret missing or malformed consent as a valid default: %j', async (value) => {
    await readSavedFiles()
    await mutate((transaction) => {
      const settings = transaction.objectStore('settings')
      if (value === undefined) settings.delete('enabled')
      else settings.put(value, 'enabled')
    })
    await expect(readSavedFiles()).rejects.toThrow(/invalid or corrupted/)
    await expect(saveRecentFiles('csv', [original()], 0)).rejects.toThrow(/invalid or corrupted/)
    const disabled = await setFileSaving(false)
    expect(await readSavedFiles()).toEqual({ enabled: false, epoch: disabled, files: [] })
  })
})
