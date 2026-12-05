import { useEffect, useRef, useState } from 'react'
import { useWorkspaceNavigation } from '../navigation'
import type { FileTool } from '../files/catalog'
import { validateFileSelection } from '../files/core'
import { fileCapabilityError, useFileWorker } from '../files/useFileWorker'
import type { FileProcessingState } from '../files/useFileWorker'
import { SHA_ALGORITHMS } from '../tools/generate'
import type { ShaAlgorithm } from '../tools/generate'
import { FileIntake } from './FileIntake'
import { Icon } from './Icon'
import { ResultPanel } from './ResultPanel'
import { ToolNotes } from './ToolNotes'
import { FileRetentionNote, useSavedFiles } from '../saved-files/SavedFilesProvider'

function stageLabel(state: FileProcessingState): string {
  if (state.status !== 'running') return ''
  switch (state.stage) {
    case 'starting': return 'Starting local worker...'
    case 'reading-header': return 'Reading the first 256 bytes...'
    case 'inspecting-header': return 'Inspecting header bytes...'
    case 'reading-file': return 'Reading file bytes into memory...'
    case 'hashing': return 'Calculating checksum with Web Crypto...'
  }
}

export function FileWorkspace({ tool, initialFile }: { tool: FileTool; initialFile?: File }) {
  const [file, setFile] = useState<File | null>(initialFile ?? null)
  const savedFiles = useSavedFiles()
  const [algorithm, setAlgorithm] = useState<ShaAlgorithm>('SHA-256')
  const [selectionError, setSelectionError] = useState('')
  const { state, run, cancel, reset } = useFileWorker()
  const errorRef = useRef<HTMLParagraphElement>(null)
  const capabilityError = fileCapabilityError(tool.id)
  const error = selectionError || (state.status === 'error' ? state.message : '') || capabilityError
  const busy = state.status === 'running'
  const result = state.status === 'complete' ? state.result : null
  const status = stageLabel(state)

  useEffect(() => { if (error) errorRef.current?.focus() }, [error])
  useWorkspaceNavigation(reset)

  function clear() {
    reset()
    setFile(null)
    setSelectionError('')
  }

  function reject(message: string) {
    clear()
    setSelectionError(message)
  }

  function select(files: readonly File[] | FileList) {
    clear()
    try {
      const next = validateFileSelection(files)
      setFile(next)
      savedFiles?.remember(tool.id, [next])
    } catch (failure) {
      setSelectionError(failure instanceof Error ? failure.message : 'The browser could not select this file. Use Open file in a current browser.')
    }
  }

  return <form className="tool-form" autoComplete="off" noValidate onSubmit={(event) => {
    event.preventDefault()
    if (busy) return
    if (!file) {
      reject('Choose one file before running this tool.')
      return
    }
    setSelectionError('')
    run(tool.id === 'file-inspector' ? { tool: tool.id, file } : { tool: tool.id, file, algorithm })
  }}>
    <section className="options" aria-label="Tool options">
      {tool.id === 'file-checksum' && <label className="field">
        <span className="mono-label">Algorithm</span>
        <select value={algorithm} onChange={(event) => {
          const next = SHA_ALGORITHMS.find((item) => item === event.target.value)
          if (next) {
            reset()
            setSelectionError('')
            setAlgorithm(next)
          }
        }}>
          {SHA_ALGORITHMS.map((item) => <option key={item} value={item}>{item}</option>)}
        </select>
      </label>}
      <ToolNotes summary={tool.id === 'file-inspector'
        ? 'Inspect the first 256 bytes of a file. Signature matches are hints, not proof of a valid format.'
        : 'Hash the raw file bytes. Use HTTPS or localhost.'}>
        <p className="option-note">{tool.id === 'file-inspector'
          ? 'Reads only the first 256 bytes. Signature matches are hints, not proof of a valid complete format. No archive extraction or format decoding.'
          : 'Hashes raw file bytes, including empty and non-text files. Requires HTTPS or localhost and Web Crypto. The digest stage has no byte-progress events.'}</p>
      </ToolNotes>
    </section>

    {error && <p className="error-message" role="alert" ref={errorRef} tabIndex={-1}>{error}</p>}

    <div className="workspace-grid file-workspace">
      <section className="editor-panel" aria-label="File input">
        <div className="editor-heading">
          <span className="editor-label">Local file</span>
          <button className="text-button" type="button" onClick={clear} disabled={!file && !selectionError}>Clear</button>
        </div>
        <FileIntake file={file} invalid={Boolean(selectionError)} select={select} reject={reject} />
        <div className="editor-footer">
          <FileRetentionNote />
          {busy && <button className="button" type="button" onClick={cancel}>Cancel</button>}
          <button className="button primary" type="submit" disabled={!file || busy || Boolean(capabilityError)}>{busy ? 'Working...' : tool.action}<Icon name="arrow" /></button>
        </div>
        {state.status === 'cancelled' && <p className="action-notice" role="status">Cancelled. The worker has stopped; no result was kept. Run again or choose another file.</p>}
      </section>
      <ResultPanel
        result={result}
        busy={busy}
        glyph={tool.glyph}
        status={status}
        placeholder={`Choose one local file, then choose "${tool.action}".`}
        downloadName={`jellybox-${tool.id}.txt`}
      />
    </div>
  </form>
}
