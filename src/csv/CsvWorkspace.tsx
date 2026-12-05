import { useEffect, useRef, useState } from 'react'
import { FileIntake } from '../components/FileIntake'
import { Icon } from '../components/Icon'
import { useLocalDownload } from '../components/useLocalDownload'
import { validateFileSelection } from '../files/core'
import { useWorkspaceNavigation } from '../navigation'
import type { CsvTool } from './catalog'
import { DEFAULT_CSV_SETTINGS, MAX_CSV_CELL_UNITS, MAX_DUPLICATE_PREVIEW_RECORDS } from './model'
import type { CsvAction, CsvSettings } from './model'
import { csvCapabilityError, useCsvWorker } from './useCsvWorker'
import type { CsvProcessingState } from './useCsvWorker'
import { FileRetentionNote, useSavedFiles } from '../saved-files/SavedFilesProvider'

function stageLabel(state: CsvProcessingState): string {
  if (state.status !== 'running') return ''
  switch (state.stage) {
    case 'starting': return 'Starting local CSV worker...'
    case 'reading': return 'Reading file bytes...'
    case 'parsing': return 'Checking UTF-8, headers, rows, and cell limits...'
    case 'finding': return 'Finding exact duplicate source records...'
    case 'transforming': return 'Profiling source columns and transforming rows...'
    case 'exporting': return 'Building the complete local download...'
  }
}

export function CsvWorkspace({ tool, initialFile }: { tool: CsvTool; initialFile?: File }) {
  const [file, setFile] = useState<File | null>(initialFile ?? null)
  const savedFiles = useSavedFiles()
  const [settings, setSettings] = useState<CsvSettings>(DEFAULT_CSV_SETTINGS)
  const [headers, setHeaders] = useState<string[]>([])
  const [selectionError, setSelectionError] = useState('')
  const [notice, setNotice] = useState('')
  const pendingExport = useRef<{ format: 'csv' | 'tsv' | 'json' | 'duplicates'; revision: number } | null>(null)
  const revision = useRef(0)
  const errorRef = useRef<HTMLParagraphElement>(null)
  const { state, run, cancel, reset } = useCsvWorker()
  const { requestDownload, clearDownloads } = useLocalDownload()
  const capabilityError = csvCapabilityError()
  const error = selectionError || (state.status === 'error' ? state.message : '') || capabilityError
  const busy = state.status === 'running'
  const result = state.status === 'complete' ? state.result : null
  const duplicates = result?.kind === 'duplicates' || result?.kind === 'duplicate-export' ? result.duplicates : null
  const renderedRevision = revision.current
  const { publishWhenCurrent } = useWorkspaceNavigation(invalidate)

  useEffect(() => { if (error) errorRef.current?.focus() }, [error])

  useEffect(() => publishWhenCurrent(() => {
    if (!result || revision.current !== renderedRevision) return
    setHeaders(result.preview.headers)
    const pending = pendingExport.current
    pendingExport.current = null
    if (!pending || pending.revision !== renderedRevision) return
    if ((result.kind !== 'export' && result.kind !== 'duplicate-export')
      || (pending.format === 'duplicates' ? result.kind !== 'duplicate-export'
        : result.kind !== 'export' || result.format !== pending.format)) {
      setSelectionError('The CSV worker returned the wrong download format. Reload Jellybox and try again.')
      return
    }
    try {
      requestDownload(result.blob, result.filename)
      setNotice(result.kind === 'duplicate-export'
        ? `Download requested for the complete report: ${result.duplicates.groupCount.toLocaleString()} duplicate groups with all values and source record numbers. Check your browser downloads.`
        : `Download requested for all ${result.counts.outputRows.toLocaleString()} output rows. Check your browser downloads.`)
    } catch (failure) {
      setSelectionError(`Download failed: ${failure instanceof Error ? failure.message : 'Use a current browser that permits local downloads.'}`)
    }
  }), [result, requestDownload, publishWhenCurrent])

  function invalidate() {
    revision.current += 1
    pendingExport.current = null
    clearDownloads()
    reset()
    setSelectionError('')
    setNotice('')
  }

  function clear() {
    invalidate()
    setFile(null)
    setHeaders([])
    setSettings((previous) => ({ ...DEFAULT_CSV_SETTINGS, delimiter: previous.delimiter }))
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
      setSelectionError(failure instanceof Error ? failure.message : 'Choose one local CSV or TSV file in a current browser.')
    }
  }

  function update(next: CsvSettings) {
    invalidate()
    setSettings(next)
  }

  function perform(action: CsvAction) {
    if (busy) return
    if (!file) {
      reject('Choose one UTF-8 CSV or TSV file before running this tool.')
      return
    }
    invalidate()
    const format = action === 'export-csv' ? 'csv' : action === 'export-tsv' ? 'tsv'
      : action === 'export-json' ? 'json' : action === 'export-duplicates' ? 'duplicates' : null
    pendingExport.current = format ? { format, revision: revision.current } : null
    run({ tool: 'csv', file, action, settings })
  }

  return <form className="tool-form csv-workspace" autoComplete="off" noValidate onSubmit={(event) => {
    event.preventDefault()
    perform('preview')
  }}>
    <section className="options" aria-label="CSV input options">
      <label className="field">
        <span className="mono-label">Input separator</span>
        <select value={settings.delimiter} onChange={(event) => {
          const delimiter = event.target.value
          if (delimiter !== ',' && delimiter !== '\t') return
          setHeaders([])
          update({ ...settings, delimiter, filter: { ...settings.filter, column: null }, sort: { ...settings.sort, column: null } })
        }}>
          <option value=",">Comma (CSV)</option>
          <option value={'\t'}>Tab (TSV)</option>
        </select>
      </label>
      <p className="option-note">Choose a UTF-8 CSV or TSV file with unique, nonblank headers. Keep values as text.</p>
    </section>

    {error && <p className="error-message" role="alert" ref={errorRef} tabIndex={-1}>{error}</p>}

    <div className="workspace-grid file-workspace">
      <section className="editor-panel" aria-label="CSV file input">
        <div className="editor-heading">
          <span className="editor-label">Local CSV / TSV</span>
          <button className="text-button" type="button" onClick={clear} disabled={!file && !selectionError}>Clear</button>
        </div>
        <FileIntake file={file} invalid={Boolean(selectionError)} select={select} reject={reject}
          accept=".csv,.tsv,text/csv,text/tab-separated-values"
          typeHint="UTF-8 CSV or TSV with a header row; no folders. The selected separator controls parsing, not the filename." />
        <div className="editor-footer">
          <FileRetentionNote />
          {busy && <button className="button" type="button" onClick={() => { pendingExport.current = null; cancel() }}>Cancel</button>}
          <button className="button primary" type="submit" disabled={!file || busy || Boolean(capabilityError)}>{busy ? 'Working...' : tool.action}<Icon name="arrow" /></button>
        </div>
      </section>

      <section className="editor-panel" aria-label="CSV transformations">
        <div className="editor-heading"><span className="editor-label">Transform rows</span></div>
        <div className="csv-controls">
          <label className="field csv-wide">
            <span className="mono-label">Contains substring</span>
            <input type="text" value={settings.filter.query} maxLength={MAX_CSV_CELL_UNITS} spellCheck={false}
              placeholder="Leave empty to match all rows"
              onChange={(event) => update({ ...settings, filter: { ...settings.filter, query: event.target.value } })} />
          </label>
          <label className="field csv-wide">
            <span className="mono-label">Filter column</span>
            <select value={settings.filter.column ?? ''} disabled={!headers.length} onChange={(event) => update({
              ...settings, filter: { ...settings.filter, column: event.target.value === '' ? null : Number(event.target.value) },
            })}>
              <option value="">All columns</option>
              {headers.map((header, index) => <option value={index} key={index}>{index + 1}: {header}</option>)}
            </select>
          </label>
          <label className="checkbox csv-wide"><input type="checkbox" checked={settings.filter.caseSensitive} onChange={(event) => update({
            ...settings, filter: { ...settings.filter, caseSensitive: event.target.checked },
          })} />Case-sensitive match (off: Unicode lowercase comparison)</label>
          <label className="field">
            <span className="mono-label">Sort column</span>
            <select value={settings.sort.column ?? ''} disabled={!headers.length} onChange={(event) => update({
              ...settings, sort: { ...settings.sort, column: event.target.value === '' ? null : Number(event.target.value) },
            })}>
              <option value="">Keep source order</option>
              {headers.map((header, index) => <option value={index} key={index}>{index + 1}: {header}</option>)}
            </select>
          </label>
          <label className="field">
            <span className="mono-label">Text order</span>
            <select value={settings.sort.direction} disabled={settings.sort.column === null} onChange={(event) => {
              const direction = event.target.value
              if (direction === 'asc' || direction === 'desc') update({ ...settings, sort: { ...settings.sort, direction } })
            }}>
              <option value="asc">Ascending</option>
              <option value="desc">Descending</option>
            </select>
          </label>
          <label className="checkbox csv-wide"><input type="checkbox" checked={settings.deduplicate} onChange={(event) => update({
            ...settings, deduplicate: event.target.checked,
          })} />Remove exact duplicate rows (keep first)</label>
          <p className="csv-help csv-wide">Filter, remove duplicates, then sort as text. Preview once to choose columns; changing options clears the preview.</p>
        </div>
      </section>
    </div>

    <section className="editor-panel csv-duplicates" aria-label="CSV duplicate row finder" aria-busy={busy}>
      <div className="editor-heading">
        <span className="editor-label">Duplicate row finder</span>
        <div className="compact-actions">
          <button className="text-button" type="button" disabled={!file || busy || Boolean(capabilityError)}
            onClick={() => perform('find-duplicates')}>Find duplicate rows</button>
          <button className="text-button icon-text" type="button" disabled={!duplicates || busy || Boolean(capabilityError)}
            onClick={() => perform('export-duplicates')}><Icon name="download" />Download complete report (JSON)</button>
        </div>
      </div>
      <p className="result-message">Read-only comparison of all original source data rows, excluding the header. Filters, Remove exact duplicate rows, and sorting do not affect this report. Finding does not remove rows.</p>
      <p className="csv-help csv-profile-note">Logical CSV record numbers start at 1 for the header, so data starts at record 2. Embedded newlines inside quoted fields do not increment record numbers. Each group includes its first occurrence.</p>
      {duplicates && result ? <>
        <dl className="csv-counts">
          <div><dt>Source data rows</dt><dd>{result.counts.sourceRows.toLocaleString()}</dd></div>
          <div><dt>Duplicate groups</dt><dd>{duplicates.groupCount.toLocaleString()}</dd></div>
          <div><dt>Rows in groups</dt><dd>{duplicates.repeatedRows.toLocaleString()}</dd></div>
          <div><dt>Extra occurrences</dt><dd>{duplicates.extraOccurrences.toLocaleString()}</dd></div>
        </dl>
        {duplicates.groupCount > 0 ? <>
          <p className="result-message" role="status">Showing {duplicates.groups.length.toLocaleString()} of {duplicates.groupCount.toLocaleString()} duplicate groups in first-occurrence source order; {duplicates.renderedCells.toLocaleString()} rendered cells including headers. Counts include the first occurrence; extra occurrences exclude it.</p>
          <p className="csv-help csv-profile-note">This preview shows up to {MAX_DUPLICATE_PREVIEW_RECORDS} record numbers per group and 256 code units per value ({duplicates.truncatedCells.toLocaleString()} shortened). Download the complete JSON report for all groups, full values, and all record numbers, up to 32 MiB. No report downloads or saves until you request a download.</p>
          <div className="csv-table-scroll" tabIndex={0} role="region" aria-label="Scrollable duplicate row preview">
            <table className="csv-table csv-duplicate-table" aria-label="Duplicate source rows">
              <thead><tr>
                <th scope="col">Occurrences</th><th scope="col">Source records</th>
                {result.preview.headers.map((header, index) => <th scope="col" key={index}><bdi>{header}</bdi></th>)}
              </tr></thead>
              <tbody>{duplicates.groups.map((group) => <tr key={group.records[0]}>
                <td>{group.count.toLocaleString()}</td>
                <td><bdi>{group.records.join(', ')}{group.records.length < group.count ? ', \u2026' : ''}</bdi></td>
                {group.values.map((value, index) => <td key={index}><bdi>{value}</bdi></td>)}
              </tr>)}</tbody>
            </table>
          </div>
        </> : <p className="result-message" role="status">{result.counts.sourceRows === 0
          ? 'Header-only file: no source data records and no duplicate rows.'
          : 'No exact duplicate source rows found.'}</p>}
      </> : <p className="result-message">{busy ? 'Waiting for the current local worker.' : 'Choose Find duplicate rows to inspect the source. Preview and data downloads do not run the finder.'}</p>}
    </section>

    {result && <section className="editor-panel csv-profile" aria-label="CSV source profile">
      <div className="editor-heading"><span className="editor-label">Source profile</span><span className="csv-help">Read-only</span></div>
      <p className="result-message">All {result.counts.sourceRows.toLocaleString()} source data rows, {result.preview.headers.length} columns, excluding the header. Filters, deduplication, and sorting do not affect these counts.</p>
      <p className="csv-help csv-profile-note">Empty means zero characters. Whitespace-only values count as nonempty (JavaScript trim rules). Values remain unchanged.</p>
      <div className="csv-table-scroll" tabIndex={0} role="region" aria-label="Scrollable source profile">
        <table className="csv-table csv-profile-table" aria-label="Source column counts">
          <thead><tr><th scope="col">Column</th><th scope="col">Empty</th><th scope="col">Nonempty</th><th scope="col">Whitespace-only</th></tr></thead>
          <tbody>{result.sourceProfile.map((column, index) => <tr key={index}>
            <th scope="row"><bdi>{result.preview.headers[index]}</bdi></th>
            <td>{column.empty.toLocaleString()}</td>
            <td>{column.nonempty.toLocaleString()}</td>
            <td>{column.whitespaceOnly.toLocaleString()}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </section>}

    <section className="editor-panel csv-preview" aria-label="CSV preview" aria-busy={busy}>
      <div className="editor-heading">
        <span className="editor-label">Preview</span>
        <div className="compact-actions">
          <button className="text-button icon-text" type="button" disabled={!result || busy || Boolean(capabilityError)} onClick={() => perform('export-csv')}><Icon name="download" />Download CSV</button>
          <button className="text-button icon-text" type="button" disabled={!result || busy || Boolean(capabilityError)} onClick={() => perform('export-tsv')}><Icon name="download" />Download TSV</button>
          <button className="text-button icon-text" type="button" disabled={!result || busy || Boolean(capabilityError)} onClick={() => perform('export-json')}><Icon name="download" />Download JSON</button>
        </div>
      </div>
      {result ? <>
        <dl className="csv-counts">
          <div><dt>Source rows</dt><dd>{result.counts.sourceRows.toLocaleString()}</dd></div>
          <div><dt>Filter matches</dt><dd>{result.counts.matchedRows.toLocaleString()}</dd></div>
          <div><dt>Duplicates removed</dt><dd>{result.counts.duplicatesRemoved.toLocaleString()}</dd></div>
          <div><dt>Output rows</dt><dd>{result.counts.outputRows.toLocaleString()}</dd></div>
        </dl>
        <p className="result-message" role="status">Showing {result.preview.rows.length.toLocaleString()} of {result.counts.outputRows.toLocaleString()} output rows, {result.preview.headers.length} columns; {result.preview.renderedCells.toLocaleString()} rendered cells including headers. Preview values use up to 256 code units ({result.preview.truncatedCells.toLocaleString()} shortened). Downloads include all full-length output rows.</p>
        <div className="csv-table-scroll" tabIndex={0} role="region" aria-label="Scrollable CSV preview">
          <table className="csv-table" aria-label="Transformed CSV preview">
            <thead><tr>{result.preview.headers.map((header, index) => <th scope="col" key={index}><bdi>{header}</bdi></th>)}</tr></thead>
            <tbody>{result.preview.rows.map((row, index) => <tr key={index}>{row.map((cell, column) => <td key={column}><bdi>{cell}</bdi></td>)}</tr>)}</tbody>
          </table>
        </div>
        {result.counts.outputRows === 0 && <p className="result-message">No output rows. CSV and TSV downloads contain the header; JSON downloads contain an empty array.</p>}
      </> : <div className="result-placeholder" role="status">
        <span className="placeholder-glyph" aria-hidden="true">{tool.glyph}</span>
        <strong>{busy ? stageLabel(state) : 'No preview yet'}</strong>
        <p>{busy ? 'Work stays in this tab. Cancel stops the worker.' : 'Choose one CSV or TSV file, set the separator, then select Preview.'}</p>
      </div>}
      {state.status === 'cancelled' && <p className="action-notice" role="status">Cancelled. The worker stopped and discarded its result. Choose Preview or Find duplicate rows to run again.</p>}
      {notice && <p className="action-notice" role="status">{notice}</p>}
      <div className="csv-export-options">
        <p className="csv-help">Spreadsheet apps may run CSV/TSV values as formulas. Downloads preserve raw values by default; open only data you trust.</p>
        <label className="checkbox"><input type="checkbox" checked={settings.escapeFormulas} onChange={(event) => update({
          ...settings, escapeFormulas: event.target.checked,
        })} />Prefix formula-like fields with an apostrophe in CSV/TSV downloads</label>
        <p className="csv-help">Prefixing changes values and does not guarantee spreadsheet safety.</p>
      </div>
    </section>

    <details className="csv-limits">
      <summary>CSV limits and format rules</summary>
      <p>UTF-8 only, with an optional leading BOM. The first row must contain unique, nonblank headers. Headers and values remain strings; no numeric or date conversion.</p>
      <p>Order: filter, remove exact duplicates, then sort. Sort compares UTF-16 text, not numbers or locale rules; ties keep source order. Preview once to choose columns. Changing options clears the old preview.</p>
      <p>Opt-in prefixing covers headers and cells starting with =, +, -, @, tab, or CR; header collisions fail the export. It does not guarantee spreadsheet safety. JSON values stay unchanged.</p>
      <p>One file up to 16 MiB. At most 100,000 data rows, 200 columns, and 1,000,000 data cells. Headers: up to 256 UTF-16 code units; cells and filter substring: up to 16,384. Each run has a 30-second limit. Full downloads: up to 32 MiB.</p>
      <p>Preview: up to 100 data rows and 2,000 rendered cells including headers. Only preview values shorten to 256 code units. Download CSV uses commas; Download TSV uses tabs, regardless of the input separator. Both quote all fields and use CRLF row endings. JSON downloads contain objects with string values.</p>
      <p>The duplicate finder compares exact full string rows before transforms. Its preview shares the 100-row and 2,000-cell limits, counting the occurrences and record-list columns too, and shows up to 10 record numbers per group. The explicit complete JSON report includes all duplicate groups, original values, exact counts, and all logical source record numbers in source order. The report uses the same 32 MiB and 30-second limits; excess fails without a partial report.</p>
      <p>Use consistent CRLF, LF, or CR record endings. Quoted headers and cells preserve embedded newlines. Blank records are not skipped. One final terminator ends the last row; extra blank records contain one empty cell and must match the header width. Error row numbers count CSV records, including the header, rather than physical lines inside quotes. New files reset transforms and selected columns; separator changes reset selected columns.</p>
    </details>
  </form>
}
