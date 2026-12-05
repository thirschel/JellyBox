import { useCallback, useEffect, useRef, useState } from 'react'
import { FileIntake } from '../components/FileIntake'
import { Icon } from '../components/Icon'
import { ToolNotes } from '../components/ToolNotes'
import type { NativePdfTool } from './catalog'
import { nativeBrowserError } from './client'
import { pdfDescriptor, validatePdfSelection } from './model'
import { PdfMergeIntake } from './PdfMergeIntake'
import { useNativePdfJob } from './useNativePdfJob'
import type { NativeCleanupNotice } from './useNativePdfJob'

function stageLabel(stage: string, index: number, count: number) {
  switch (stage) {
    case 'creating': return 'Reserving a temporary server job…'
    case 'uploading': return `Uploading PDF ${index || 1} of ${count}…`
    case 'queued': return 'Queued for the native PDF process…'
    case 'checking-inputs': return 'Checking source PDFs and page selections…'
    case 'assembling': return 'Assembling the requested pages…'
    case 'checking-output': return 'Checking the output PDF…'
    default: return 'Waiting for server status…'
  }
}

export function NativePdfWorkspace({ tool, reportCleanup }: { tool: NativePdfTool; reportCleanup: (notice: NativeCleanupNotice) => void }) {
  const merge = tool.operation === 'merge'
  const [files, setFiles] = useState<File[]>([])
  const [pageText, setPageText] = useState('')
  const [consent, setConsent] = useState(false)
  const consentRef = useRef(false)
  const [selectionError, setSelectionError] = useState('')
  const errorRef = useRef<HTMLParagraphElement>(null)
  const leave = useCallback(() => {
    consentRef.current = false
    setConsent(false)
    setFiles([])
    setPageText('')
    setSelectionError('')
  }, [])
  const job = useNativePdfJob(reportCleanup, leave)
  const renderedRevision = job.revision
  const capabilityError = nativeBrowserError()
  const unencrypted = location.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)
  const error = selectionError || job.state.error?.message || capabilityError
  const busy = job.state.status === 'working'
  const complete = job.state.status === 'complete' ? job.state.job : null
  const result = complete?.result

  useEffect(() => job.publishWhenCurrent(() => {
    if (error && job.isCurrentRevision(renderedRevision) && job.isCurrent()) errorRef.current?.focus()
  }), [error, renderedRevision, job.publishWhenCurrent, job.isCurrent, job.isCurrentRevision])

  function invalidate() {
    consentRef.current = false
    setConsent(false)
    job.invalidate()
    setSelectionError('')
  }

  function clear() {
    invalidate()
    setFiles([])
    setPageText('')
  }

  function reject(message: string) {
    invalidate()
    setFiles([])
    setSelectionError(message)
  }

  function select(selection: readonly File[] | FileList) {
    invalidate()
    setFiles([])
    if (selection.length === 0) return
    try { setFiles(validatePdfSelection(selection, merge)) }
    catch (failure) { setSelectionError(failure instanceof Error ? failure.message : 'Choose the PDFs again in a current browser.') }
  }

  return <form className="tool-form native-pdf-workspace" autoComplete="off" noValidate onSubmit={(event) => {
    event.preventDefault()
    if (busy || job.state.downloading || !consentRef.current || !files.length || (merge && files.length < 2) || capabilityError) return
    consentRef.current = false
    setConsent(false)
    setSelectionError('')
    try { job.start(pdfDescriptor(tool.operation, files, pageText), files, renderedRevision) }
    catch (failure) { setSelectionError(failure instanceof Error ? failure.message : 'The PDF action could not start. Check the files and use fresh consent.') }
  }}>
    <section className="options" aria-label="Native PDF processing">
      <ToolNotes summary="Process PDFs on this server after you consent and choose the server action. Until then, files stay in this tab.">
        <p className="option-note">At most 16 MiB per PDF, 32 MiB total input / output, and 1,000 admitted / output pages. One process, two retained job slots.</p>
      </ToolNotes>
    </section>
    {error && <p className="error-message" role="alert" ref={errorRef} tabIndex={-1} data-error-code={job.state.error?.code}>{error}</p>}

    <div className="workspace-grid file-workspace">
      <section className="editor-panel" aria-label="PDF source files">
        <div className="editor-heading"><span className="editor-label">{merge ? 'Local PDFs — ordered sources' : 'Local source PDF'}</span>
          <button className="text-button" type="button" onClick={clear} disabled={!files.length && !pageText && !selectionError && job.state.status === 'idle'}>Clear</button>
        </div>
        {merge ? <PdfMergeIntake files={files} invalid={Boolean(selectionError)} select={select} reject={reject}
          move={(index, offset) => {
            const target = index + offset
            if (!files[index] || !files[target]) return
            invalidate()
            const next = [...files]
            const source = next[index]!
            next[index] = next[target]!
            next[target] = source
            setFiles(next)
          }}
          remove={(index) => { invalidate(); setFiles(files.filter((_, position) => position !== index)) }} />
          : <FileIntake file={files[0] ?? null} invalid={Boolean(selectionError)} select={select} reject={reject} accept=".pdf,application/pdf"
            typeHint="One nonempty PDF. Selection is local; upload requires the separate consent and server action below. Names and MIME types are only hints; the server validates the actual PDF." />}
        {!merge && <div className="native-page-options">
          <label className="field" htmlFor="native-page-plan"><span>{tool.operation === 'extract' ? 'Pages and forward ranges (1-based)' : 'All pages in the new order (1-based)'}</span>
            <input id="native-page-plan" type="text" maxLength={8000} spellCheck={false} inputMode="text" value={pageText}
              placeholder={tool.operation === 'extract' ? '1,3-5' : '3,1,2'} aria-describedby="native-pages-hint"
              onChange={(event) => { invalidate(); setPageText(event.target.value) }} />
          </label>
          <p id="native-pages-hint">{tool.operation === 'extract'
            ? 'Creates ONE PDF, preserving the entered term order. Use positive page numbers and forward inclusive ranges, such as 5,1-3. No duplicates, overlaps, or reversed ranges.'
            : 'Enter a comma-separated exact permutation of every page, once each. No ranges or duplicates. For a three-page PDF, 3,1,2 is valid; 3,1 is not.'} Actual page counts are checked by the server after upload, not during selection.</p>
        </div>}
      </section>

      <section className="editor-panel native-result" aria-label="Server PDF result" aria-busy={busy || job.state.downloading}>
        <div className="editor-heading"><span className="editor-label">Server PDF result</span>
          <button className="text-button icon-text" type="button" disabled={!complete || busy || job.state.downloading}
            onClick={() => { if (complete) void job.download(renderedRevision, complete) }}><Icon name="download" />{job.state.downloading ? 'Downloading…' : 'Download PDF'}</button>
        </div>
        {result && complete ? <>
          <dl className="native-result-details">
            <div><dt>Output</dt><dd>{result.pages.toLocaleString()} pages · {result.bytes.toLocaleString()} bytes</dd></div>
            <div><dt>Admitted source pages, in source order</dt><dd>{result.inputPages.join(', ')}</dd></div>
            <div><dt>Engine / assembly policy</dt><dd>qpdf {result.engineVersion} / {result.policy}</dd></div>
            <div><dt>Temporary result expiry</dt><dd>{new Date(complete.expiresAt!).toLocaleTimeString()} (within five minutes of completion)</dd></div>
          </dl>
          <p className="result-message">Ready for an explicit download only. The result remains an untrusted PDF; no preview or editor is provided. Source files have not been modified.</p>
        </> : <div className="result-placeholder" role="status">
          <span className="placeholder-glyph" aria-hidden="true">{tool.glyph}</span>
          <strong>{busy ? stageLabel(job.state.stage, job.state.uploadIndex, files.length) : job.state.status === 'expired' ? 'Result unavailable' : 'No server PDF yet'}</strong>
          <p>{busy ? 'The 30-second server deadline includes uploads and queue time. Cancel stops local transport and requests separate server cleanup.'
            : 'Choose PDFs and options, read the policy below, then give fresh consent for this action. Nothing uploads on selection.'}</p>
        </div>}
        {job.state.downloading && <p className="action-notice" role="status">Fetching and checking the bounded PDF bytes before requesting a local download…</p>}
        {job.state.notice && <p className="action-notice" role="status">{job.state.notice}</p>}
      </section>
    </div>

    <section className="native-disclosure" aria-labelledby="native-policy-heading">
      <h2 id="native-policy-heading"><Icon name="shield" />Before you upload</h2>
      {unencrypted && <p id="native-http-warning"><strong>This connection is not encrypted.</strong> People who can monitor your network may see PDFs you send or download and the temporary keys that control access to them. Use HTTPS for sensitive files.</p>}
      <p>Upload PDFs to this server for page assembly. You lose document features; the result remains untrusted. Inputs clear after processing; results expire after five minutes, but failed cleanup can leave deletion unconfirmed.</p>
      <details className="tool-details">
        <summary>Full processing, loss, and retention policy</summary>
        <p>This action uploads the selected PDFs to this Jellybox server&apos;s private temporary storage. The absolute processing deadline is 30 seconds from job creation, including uploads and queue time. Inputs are removed when processing ends; completed results expire after five minutes. Clear, changes, Cancel, and leaving this workspace abort local transport and request authenticated cleanup. A lost connection can prevent confirmation; server expiry / cleanup is a fallback, not proof of deletion.</p>
        <p><strong>Page assembly loses document features.</strong> Starting from an empty primary PDF removes document-level Info/XMP, bookmarks, page labels, document attachments, and tags/accessibility structure as document features. Pages, resources, and annotations may retain metadata, links, actions, and page-associated files. <strong>This is not sanitization.</strong> Originals are untouched.</p>
        <p>Encrypted PDFs, forms, XFA, widgets, signatures, certified inputs, and PDFs requiring warnings or repairs are rejected. Results are untrusted PDFs, offered only as attachment downloads. No preview, editor, redaction, password handling, or compression.</p>
        <p>Deletion is not secure erasure. The server is intended for personal use or a trusted local network, not public Internet access.</p>
      </details>
    </section>
    <div className="native-action-bar">
      <div className="native-consent">
        <label className="checkbox"><input type="checkbox" checked={consent} aria-describedby={unencrypted ? 'native-http-warning' : undefined} disabled={busy || job.state.downloading} onChange={(event) => {
          consentRef.current = event.target.checked
          setConsent(event.target.checked)
        }} /><span>I consent to upload these PDFs and process them on this server for this action, with the loss and retention policy above.</span></label>
        <p>Consent starts unchecked, is consumed when an attempt starts, and resets on every input or option change. It does not authorize another processing attempt.</p>
      </div>
      <div className="native-actions">
        <span className="input-length">No upload before the consented server action. Filenames stay in this tab.</span>
        {(busy || complete || job.state.downloading) && <button className="button" type="button" onClick={() => {
          consentRef.current = false
          setConsent(false)
          job.cancel(renderedRevision)
        }}>{busy ? 'Cancel job' : 'Delete server result'}</button>}
        <button className="button primary" type="submit" disabled={!consent || busy || job.state.downloading || !files.length || (merge && files.length < 2) || Boolean(capabilityError)}>{busy ? 'Processing on server…' : tool.action}<Icon name="arrow" /></button>
      </div>
    </div>
  </form>
}
