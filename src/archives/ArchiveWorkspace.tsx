import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { FileIntake } from '../components/FileIntake'
import { Icon } from '../components/Icon'
import { useLocalDownload } from '../components/useLocalDownload'
import { validateFileSelection } from '../files/core'
import { ArchiveFilesIntake } from './ArchiveFilesIntake'
import type { ArchiveTool } from './catalog'
import { MAX_ZIP_BYTES, ZIP_PAGE_SIZE, validateArchiveFiles } from './model'
import type { ArchiveEntry, ArchiveListing } from './model'
import { archiveCapabilityError, useArchiveWorker } from './useArchiveWorker'
import type { ArchiveProcessingState } from './useArchiveWorker'

function stageLabel(state: ArchiveProcessingState): string {
  if (state.status !== 'running') return ''
  switch (state.stage) {
    case 'starting': return 'Starting local ZIP worker...'
    case 'reading': return 'Reading the bounded ZIP file...'
    case 'inspecting': return 'Checking ZIP paths, headers, and declared limits...'
    case 'compressing': return 'Compressing selected file bytes within the output budget...'
    case 'extracting': return 'Extracting only the selected entry within its byte limit...'
    case 'verifying': return 'Verifying the complete output...'
  }
}

export function ArchiveWorkspace({ tool }: { tool: ArchiveTool }) {
  const creating = tool.id === 'zip-create'
  const [files, setFiles] = useState<File[]>([])
  const [file, setFile] = useState<File | null>(null)
  const [listing, setListing] = useState<ArchiveListing | null>(null)
  const [selected, setSelected] = useState<number | null>(null)
  const [selectionError, setSelectionError] = useState('')
  const [notice, setNotice] = useState('')
  const revision = useRef(0)
  const pending = useRef<{ revision: number; action: 'inspect' | 'extract'; page: number; entry?: ArchiveEntry } | null>(null)
  const errorRef = useRef<HTMLParagraphElement>(null)
  const { state, run, cancel, reset } = useArchiveWorker()
  const { requestDownload, clearDownloads } = useLocalDownload()
  const capabilityError = archiveCapabilityError()
  const error = selectionError || (state.status === 'error' ? state.message : '') || capabilityError
  const busy = state.status === 'running'
  const result = state.status === 'complete' ? state.result : null
  const renderedRevision = revision.current
  const created = result?.kind === 'created' ? result : null

  function invalidate() {
    revision.current += 1
    pending.current = null
    clearDownloads()
    reset()
    setSelectionError('')
    setNotice('')
  }

  useLayoutEffect(() => {
    const onHashChange = () => { if (window.location.hash !== `#${tool.id}`) invalidate() }
    const onNavigation = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
      const link = event.target instanceof Element ? event.target.closest('a.tool-link, a.brand') : null
      if (link instanceof HTMLAnchorElement && (!link.target || link.target === '_self')
        && !link.hasAttribute('download') && link.hash !== `#${tool.id}`) invalidate()
    }
    window.addEventListener('hashchange', onHashChange)
    document.addEventListener('click', onNavigation, true)
    return () => {
      revision.current += 1
      pending.current = null
      clearDownloads()
      reset()
      window.removeEventListener('hashchange', onHashChange)
      document.removeEventListener('click', onNavigation, true)
    }
  }, [tool.id, clearDownloads])

  useEffect(() => { if (error) errorRef.current?.focus() }, [error])
  useEffect(() => {
    if (!result || revision.current !== renderedRevision || window.location.hash !== `#${tool.id}`) return
    const action = pending.current
    pending.current = null
    if (!action || action.revision !== renderedRevision) return
    const expected = action.entry
    const extracted = result.kind === 'extracted'
      ? result.listing.entries.find((entry) => entry.index === result.entryIndex) : null
    if (result.kind === 'created' || result.listing.page !== action.page
      || (action.action === 'inspect' && result.kind !== 'listing')
      || (action.action === 'extract' && (result.kind !== 'extracted' || !expected || !extracted
        || result.entryIndex !== expected.index || extracted.name !== expected.name || extracted.bytes !== expected.bytes
        || extracted.compressedBytes !== expected.compressedBytes || extracted.method !== expected.method || extracted.directory))) {
      invalidate()
      setListing(null)
      setSelected(null)
      setSelectionError('The ZIP worker returned the wrong action or entry. Inspect the file again before downloading.')
      return
    }
    setListing(result.listing)
    if (result.kind !== 'extracted') return
    try {
      requestDownload(result.blob, result.filename)
      setNotice('Size and CRC-32 verified. Download requested for the selected file. Check your browser downloads.')
    } catch (failure) {
      setSelectionError(`Download failed: ${failure instanceof Error ? failure.message : 'Use a current browser that permits local downloads.'}`)
    }
  }, [result, requestDownload, tool.id])

  function clear() {
    invalidate()
    setFiles([])
    setFile(null)
    setListing(null)
    setSelected(null)
  }

  function reject(message: string) {
    clear()
    setSelectionError(message)
  }

  function select(selection: readonly File[] | FileList) {
    clear()
    try {
      if (creating) setFiles(validateArchiveFiles(selection))
      else setFile(validateFileSelection(selection))
    } catch (failure) {
      setSelectionError(failure instanceof Error ? failure.message : 'Choose local files again in a current browser.')
    }
  }

  function inspect(page = 0) {
    if (busy || !file) return
    invalidate()
    setListing(null)
    setSelected(null)
    pending.current = { action: 'inspect', revision: revision.current, page }
    run({ tool: 'zip-extract', file, action: 'inspect', page })
  }

  function extract() {
    if (busy || !file || !listing || selected === null) return
    const entry = listing.entries.find((item) => item.index === selected)
    if (!entry || entry.directory || entry.bytes > MAX_ZIP_BYTES) {
      setSelectionError('Select one displayed regular entry of at most 16 MiB.')
      return
    }
    invalidate()
    pending.current = { action: 'extract', revision: revision.current, page: listing.page, entry: { ...entry } }
    run({ tool: 'zip-extract', file, action: 'extract', entryIndex: selected, page: listing.page })
  }

  return <form className="tool-form archive-workspace" autoComplete="off" noValidate onSubmit={(event) => {
    event.preventDefault()
    if (busy) return
    if (!creating) { inspect(); return }
    if (!files.length) { reject('Choose 1-50 local files before creating a ZIP.'); return }
    invalidate()
    run({ tool: 'zip-create', files })
  }}>
    <section className="options" aria-label="ZIP boundaries">
      <p className="option-note stand-alone">{creating
        ? 'Flat filenames, exact file bytes, and a 16 MiB output cap including headers. Duplicate or unsafe names fail the whole run. Creating a ZIP does not download it.'
        : 'Inspect metadata without inflating file contents. Then select one regular file and choose Extract and download. File contents stay inert; no preview or extract-all.'}</p>
    </section>
    {error && <p className="error-message" role="alert" ref={errorRef} tabIndex={-1}>{error}</p>}
    <div className="workspace-grid file-workspace">
      <section className="editor-panel" aria-label={creating ? 'ZIP source files' : 'ZIP file input'}>
        <div className="editor-heading"><span className="editor-label">{creating ? 'Local source files' : 'Local ZIP'}</span>
          <button className="text-button" type="button" onClick={clear} disabled={!file && !files.length && !selectionError}>Clear</button>
        </div>
        {creating
          ? <ArchiveFilesIntake files={files} invalid={Boolean(selectionError)} select={select} reject={reject} />
          : <FileIntake file={file} invalid={Boolean(selectionError)} select={select} reject={reject} accept=".zip,application/zip"
            typeHint="One unencrypted, single-disk ZIP; stored or DEFLATE only. ZIP bytes and metadata, not the name or MIME hint, determine support." />}
        <div className="editor-footer">
          <span className="input-length">Memory only. No upload.</span>
          {busy && <button className="button" type="button" onClick={() => {
            revision.current += 1
            pending.current = null
            clearDownloads()
            cancel()
          }}>Cancel</button>}
          <button className="button primary" type="submit" disabled={(creating ? !files.length : !file) || busy || Boolean(capabilityError)}>{busy ? 'Working...' : tool.action}<Icon name="arrow" /></button>
        </div>
      </section>

      <section className="editor-panel archive-result" aria-label={creating ? 'Created ZIP' : 'ZIP inspection summary'} aria-busy={busy}>
        <div className="editor-heading"><span className="editor-label">{creating ? 'ZIP output' : 'Inspection summary'}</span>
          {creating && <button className="text-button icon-text" type="button" disabled={!created || busy} onClick={() => {
            if (!created || revision.current !== renderedRevision || window.location.hash !== '#zip-create') return
            try {
              requestDownload(created.blob, created.filename)
              setNotice('ZIP download requested. Check your browser downloads.')
            } catch (failure) {
              setSelectionError(`Download failed: ${failure instanceof Error ? failure.message : 'Use a current browser that permits local downloads.'}`)
            }
          }}><Icon name="download" />Download ZIP</button>}
        </div>
        {created ? <>
          <dl className="archive-summary">
            <div><dt>Files</dt><dd>{created.files}</dd></div>
            <div><dt>Original bytes</dt><dd>{created.sourceBytes.toLocaleString()}</dd></div>
            <div><dt>ZIP bytes, including headers</dt><dd>{created.blob.size.toLocaleString()}</dd></div>
          </dl>
          <p className="result-message">Ready as jellybox.zip. All selected files are included, even empty files. ZIP headers can make the output larger than the inputs.</p>
        </> : listing ? <>
          <dl className="archive-summary">
            <div><dt>Entries / regular files / directories</dt><dd>{listing.totalEntries} / {listing.files} / {listing.directories}</dd></div>
            <div><dt>Declared uncompressed bytes</dt><dd>{listing.declaredBytes.toLocaleString()}</dd></div>
          </dl>
          <p className="result-message">Metadata inspection only. Jellybox verifies the selected file&apos;s actual bytes and CRC-32 during extraction, not the contents of other entries.</p>
        </> : <div className="result-placeholder" role="status">
          <span className="placeholder-glyph" aria-hidden="true">{tool.glyph}</span>
          <strong>{busy ? stageLabel(state) : creating ? 'No ZIP yet' : 'No inspection yet'}</strong>
          <p>{busy ? 'Cancel stops the worker and discards partial output.' : creating ? 'Choose local files, then select Create ZIP.' : 'Choose one ZIP and select Inspect ZIP to list its entries.'}</p>
        </div>}
        {busy && listing && <p className="action-notice" role="status">{stageLabel(state)}</p>}
        {state.status === 'cancelled' && <p className="action-notice" role="status">Cancelled. The worker stopped; no partial output was kept.</p>}
        {notice && <p className="action-notice" role="status">{notice}</p>}
      </section>
    </div>

    {!creating && listing && <section className="editor-panel archive-entries" aria-label="ZIP entries">
      <div className="editor-heading"><span className="editor-label">Choose one regular file</span>
        <button className="button primary" type="button" disabled={selected === null || busy || Boolean(capabilityError)} onClick={extract}><Icon name="download" />Extract and download</button>
      </div>
      <p className="result-message" role="status">Showing {listing.totalEntries ? listing.page * ZIP_PAGE_SIZE + 1 : 0}-{listing.page * ZIP_PAGE_SIZE + listing.entries.length} of {listing.totalEntries} entries. Directories and files above 16 MiB cannot be downloaded.</p>
      <div className="archive-table-scroll" tabIndex={0} role="region" aria-label="Scrollable ZIP entries">
        <table className="archive-table" aria-label="ZIP entry metadata">
          <thead><tr><th scope="col">Select / path</th><th scope="col">Kind</th><th scope="col">Declared bytes</th><th scope="col">Compression</th></tr></thead>
          <tbody>{listing.entries.map((entry) => <tr key={entry.index}>
            <td><label className="archive-entry-choice"><input type="radio" name="zip-entry" value={entry.index} checked={selected === entry.index}
              disabled={entry.directory || entry.bytes > MAX_ZIP_BYTES}
              onChange={() => { invalidate(); setSelected(entry.index) }} /><bdi>{entry.name}</bdi></label></td>
            <td>{entry.directory ? 'Directory' : entry.bytes > MAX_ZIP_BYTES ? 'File (above limit)' : 'File'}</td>
            <td>{entry.bytes.toLocaleString()}</td><td>{entry.method === 0 ? 'Stored' : 'DEFLATE'}</td>
          </tr>)}</tbody>
        </table>
      </div>
      <div className="editor-footer">
        <span className="input-length">Up to 100 entries per page. Page changes re-inspect the ZIP.</span>
        <button className="button" type="button" disabled={listing.page === 0 || busy} onClick={() => inspect(listing.page - 1)}>Previous entries</button>
        <button className="button" type="button" disabled={(listing.page + 1) * ZIP_PAGE_SIZE >= listing.totalEntries || busy} onClick={() => inspect(listing.page + 1)}>Next entries</button>
      </div>
    </section>}

    <details className="archive-limits">
      <summary>ZIP limits, names, and metadata policy</summary>
      <p>Creation: 1-50 flat local files, 16 MiB aggregate input and 16 MiB complete ZIP output. Jellybox preserves bytes and names, including Unicode and empty files. It writes UTF-8 names, DEFLATE, a fixed 1980-01-01 00:00 timestamp, and regular non-executable 0644 permissions. It omits original timestamps, permissions, and extra metadata.</p>
      <p>Inspection: one ZIP up to 16 MiB, at most 200 entries including directories, and at most 64 MiB declared uncompressed bytes. Paths: at most 1,024 UTF-8 bytes, 255 per component, 16 components, and 64 KiB in total. Metadata: 256 KiB; extra fields: 4,096 bytes per header; entry / archive comments: 1,024 / 4,096 bytes. Unsupported metadata fails inspection.</p>
      <p>Names must be strict flagged UTF-8 or unflagged ASCII. No encoding guesses or Unicode-name overrides. Absolute, traversal, backslash, control, reserved-device, trailing-dot/space, duplicate, NFC/lowercase-colliding, and file/folder-prefix-colliding paths fail. Safe nested paths can be listed; downloads use only the validated leaf name.</p>
      <p>Extraction: one selected regular file, at most 16 MiB declared and actual bytes, exact size and CRC-32 required. Stored entries work without native decompression. DEFLATE needs native raw streaming decompression in a current browser. No encrypted, split/multidisk, ZIP64, symlink, special-file, self-extracting, or other-compression archives. No extract-all, folder writes, editing, or password recovery.</p>
      <p>All byte reads and codec work run in a same-origin worker with a 30-second limit. Bounded compressed pulls, backpressure, output/chunk limits, and cancellation discard partial output on failure. Browser buffers and copies still use more memory than the file sizes. Downloads use application/octet-stream for entries, including HTML, SVG, and scripts; Jellybox does not preview or execute them. Open downloaded content only if you trust it. CRC detects corruption, not authenticity.</p>
    </details>
  </form>
}
