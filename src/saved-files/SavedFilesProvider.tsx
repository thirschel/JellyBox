import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { ToolId } from '../tools/catalog'
import { clearSavedFiles, deleteSavedFile, readSavedFiles, saveRecentFiles, setFileSaving } from './store'
import type { SavedFileSummary } from './store'

interface SavedFilesState {
  enabled: boolean
  epoch: number
  files: SavedFileSummary[]
}

interface SavedFilesContextValue {
  snapshot: SavedFilesState | null
  notice: string
  refresh: () => Promise<void>
  setEnabled: (enabled: boolean) => Promise<void>
  clear: () => Promise<void>
  remove: (id: number) => Promise<void>
  remember: (tool: ToolId, files: readonly File[]) => void
}

const SavedFilesContext = createContext<SavedFilesContextValue | null>(null)

export function savedFilesError(failure: unknown) {
  return failure instanceof Error ? failure.message : 'Saved-file storage failed. Check browser storage permissions and try again.'
}

export function SavedFilesProvider({ children }: { children: ReactNode }) {
  const [snapshot, setSnapshot] = useState<SavedFilesState | null>(null)
  const snapshotRef = useRef<SavedFilesState | null>(null)
  const [notice, setNotice] = useState('')
  const revision = useRef(0)
  const channel = useRef<BroadcastChannel | null>(null)

  const refresh = useCallback(async () => {
    const current = ++revision.current
    try {
      const next = await readSavedFiles()
      if (current !== revision.current) return
      snapshotRef.current = next
      setSnapshot(next)
      setNotice('')
    } catch (failure) {
      if (current !== revision.current) return
      setNotice(savedFilesError(failure))
      throw failure
    }
  }, [])

  useEffect(() => {
    // refresh exposes current failures through the shared notice.
    const update = () => { void refresh().catch(() => undefined) }
    // Browser tools remain usable when persistent file storage is unavailable.
    if (typeof indexedDB !== 'undefined') update()
    window.addEventListener('focus', update)
    if (typeof BroadcastChannel !== 'undefined') {
      const connection = new BroadcastChannel('jellybox.saved-files')
      channel.current = connection
      connection.onmessage = update
    }
    return () => {
      ++revision.current
      window.removeEventListener('focus', update)
      channel.current?.close()
      channel.current = null
    }
  }, [refresh])

  function publishSnapshot(next: SavedFilesState | null) {
    snapshotRef.current = next
    setSnapshot(next)
  }

  async function change<T>(operation: () => Promise<T>, committed: (result: T) => void) {
    const result = await operation()
    ++revision.current
    committed(result)
    channel.current?.postMessage('changed')
    try {
      await refresh()
    } catch (failure) {
      const message = `Browser storage was updated, but its latest contents could not be loaded. ${savedFilesError(failure)} Refresh saved files in Settings.`
      setNotice(message)
      throw new Error(message)
    }
  }

  function remember(tool: ToolId, files: readonly File[]) {
    const consent = snapshotRef.current
    if (!consent?.enabled || !files.length) return
    void saveRecentFiles(tool, files, consent.epoch).then(async (saved) => {
      if (saved) channel.current?.postMessage('changed')
      await refresh()
    }).catch((failure: unknown) => {
      if (snapshotRef.current?.epoch === consent.epoch) {
        setNotice(`File-copy storage could not be confirmed. ${savedFilesError(failure)} You can still use the tool.`)
      }
    })
  }

  return <SavedFilesContext.Provider value={{
    snapshot, notice, refresh, remember,
    setEnabled: (value) => change(() => setFileSaving(value), (epoch) => {
      publishSnapshot({ enabled: value, epoch, files: value ? snapshotRef.current?.files ?? [] : [] })
    }),
    clear: () => change(clearSavedFiles, (epoch) => {
      const previous = snapshotRef.current
      publishSnapshot(previous ? { ...previous, epoch, files: [] } : previous)
    }),
    remove: (id) => change(() => deleteSavedFile(id), () => {
      const previous = snapshotRef.current
      publishSnapshot(previous ? { ...previous, files: previous.files.filter((file) => file.id !== id) } : previous)
    }),
  }}>{children}</SavedFilesContext.Provider>
}

export function useSavedFiles() {
  return useContext(SavedFilesContext)
}

export function FileRetentionNote() {
  const storage = useSavedFiles()
  return <span className="input-length">{storage?.notice
    ? 'File-copy status could not be confirmed. Check Settings. No upload.'
    : storage && !storage.snapshot && typeof indexedDB !== 'undefined'
    ? 'File-copy status is loading. Files are not saved until it is ready. No upload.'
    : storage?.snapshot?.enabled ? 'Auto-save on. Manage copies in Settings. No upload.' : 'Memory only. No upload.'}</span>
}
