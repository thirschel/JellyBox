import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { DEFAULT_SETTINGS, runTool, toolExample } from '../tools/catalog'
import type { Tool, ToolId, ToolResult, ToolSettings } from '../tools/catalog'
import { convertTimestamp } from '../tools/timestamp'
import { qrPngBlob, qrSvgBlob } from '../tools/qr'
import { Icon } from './Icon'
import { ToolControls } from './ToolControls'
import { QrPreview } from './QrPreview'

function requestDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.append(link)
  try {
    link.click()
  } finally {
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
}

export function ToolWorkspace({ tool }: { tool: Tool }) {
  const [input, setInput] = useState('')
  const [settings, setSettings] = useState<ToolSettings>(DEFAULT_SETTINGS)
  const [result, setResult] = useState<ToolResult | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const [exporting, setExporting] = useState(false)
  const revision = useRef(0)
  const formRef = useRef<HTMLFormElement>(null)
  const errorRef = useRef<HTMLParagraphElement>(null)

  useEffect(() => () => { revision.current += 1 }, [])
  useEffect(() => { if (error) errorRef.current?.focus() }, [error])

  function invalidate() {
    revision.current += 1
    setResult(null)
    setError('')
    setNotice(null)
    setBusy(false)
    setExporting(false)
  }

  function changeInput(value: string) {
    invalidate()
    setInput(value)
  }

  function update<K extends ToolId>(id: K, value: ToolSettings[K]) {
    invalidate()
    setSettings((previous) => ({ ...previous, [id]: value }))
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const currentRevision = ++revision.current
    setResult(null)
    setError('')
    setNotice(null)
    setBusy(true)
    setExporting(false)
    try {
      const next = await runTool(tool.id, input, settings)
      if (revision.current === currentRevision) setResult(next)
    } catch (failure) {
      if (revision.current === currentRevision) {
        setError(failure instanceof Error ? failure.message : 'The browser could not complete this operation. Try again in a current browser.')
      }
    } finally {
      if (revision.current === currentRevision) setBusy(false)
    }
  }

  async function copyResult() {
    if (!result?.text) return
    const currentRevision = revision.current
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error('Clipboard access needs HTTPS or localhost in a current browser.')
      }
      await navigator.clipboard.writeText(result.text)
      if (revision.current === currentRevision) setNotice({ text: 'Result copied to your clipboard.', error: false })
    } catch (failure) {
      if (revision.current === currentRevision) {
        const detail = failure instanceof Error ? failure.message : 'Clipboard access failed.'
        setNotice({ text: `${detail} Select the result and copy it with your keyboard.`, error: true })
      }
    }
  }

  function downloadResult() {
    if (!result?.text) return
    try {
      const isJson = tool.id === 'json'
      const format = result.download ?? { extension: isJson ? 'json' : 'txt', mimeType: isJson ? 'application/json' : 'text/plain' }
      requestDownload(new Blob([result.text], { type: `${format.mimeType};charset=utf-8` }), `jellybox-${tool.id}.${format.extension}`)
      setNotice({ text: 'Download requested. Check your browser downloads.', error: false })
    } catch (failure) {
      setNotice({ text: `Download failed: ${failure instanceof Error ? failure.message : 'This browser does not support local downloads.'}`, error: true })
    }
  }

  async function downloadQr(format: 'png' | 'svg') {
    if (!result?.qr || exporting) return
    const currentRevision = revision.current
    setExporting(true)
    try {
      const blob = format === 'png' ? await qrPngBlob(result.qr) : qrSvgBlob(result.qr)
      if (revision.current !== currentRevision) return
      requestDownload(blob, `jellybox-qr.${format}`)
      setNotice({ text: 'Download requested. Check your browser downloads.', error: false })
    } catch (failure) {
      if (revision.current === currentRevision) {
        setNotice({ text: `Download failed: ${failure instanceof Error ? failure.message : 'This browser does not support local downloads.'}`, error: true })
      }
    } finally {
      if (revision.current === currentRevision) setExporting(false)
    }
  }

  function currentTime() {
    const now = convertTimestamp(Date.now().toString(), 'milliseconds')
    const source = settings.timestamp.source
    changeInput(source === 'iso' ? now.iso : source === 'seconds' ? now.seconds : now.milliseconds)
  }

  return (
    <form className="tool-form" ref={formRef} onSubmit={submit} noValidate autoComplete="off">
      <section className="options" aria-label="Tool options">
        <ToolControls id={tool.id} settings={settings} update={update} />
      </section>

      {error && <p className="error-message" id="workspace-error" role="alert" ref={errorRef} tabIndex={-1}>{error}</p>}

      {!tool.hasInput && <div className="generator-run">
        <p>Generate in this tab. Copy or download only when you choose.</p>
        <button className="button primary" type="submit" disabled={busy}>{busy ? 'Generating...' : tool.action}<Icon name="arrow" /></button>
      </div>}

      <div className={`workspace-grid${tool.hasInput ? '' : ' output-only'}`}>
        {tool.hasInput && <section className="editor-panel" aria-label="Input editor">
          <div className="editor-heading">
            <label htmlFor="tool-input">Input</label>
            <div className="compact-actions">
              <button className="text-button" type="button" onClick={() => changeInput(toolExample(tool.id, settings))}>Use example</button>
              <button className="text-button" type="button" onClick={() => changeInput('')} disabled={!input}>Clear</button>
            </div>
          </div>
          <textarea
            id="tool-input"
            className="code-editor"
            value={input}
            onChange={(event) => changeInput(event.target.value)}
            placeholder={tool.id === 'timestamp' ? 'Enter a timestamp in the selected input format...' : 'Type or paste your text here...'}
            spellCheck={false}
            autoCapitalize="off"
            autoComplete="off"
            aria-invalid={Boolean(error)}
            aria-describedby={error ? 'input-hint workspace-error' : 'input-hint'}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                event.preventDefault()
                formRef.current?.requestSubmit()
              }
            }}
          />
          <div className="editor-footer">
            <span className="input-length">{input.length.toLocaleString()} code units</span>
            {tool.id === 'timestamp' && <button className="text-button now-button" type="button" onClick={currentTime}>Use now</button>}
            <button className="button primary" type="submit" disabled={busy}>{busy ? 'Working...' : tool.action}<Icon name="arrow" /></button>
          </div>
          <p className="input-hint" id="input-hint">{'inputHint' in tool ? tool.inputHint : 'Up to 2 million code units.'} Ctrl / Cmd + Enter to run.</p>
        </section>}

        <section className="editor-panel result-panel" aria-label="Result" aria-busy={busy}>
          <div className="editor-heading">
            <span className="editor-label">Result</span>
            <div className="compact-actions">
              {tool.id === 'qr' ? <>
                <button className="text-button icon-text" type="button" onClick={() => downloadQr('png')} disabled={!result?.qr || exporting}><Icon name="download" />PNG</button>
                <button className="text-button icon-text" type="button" onClick={() => downloadQr('svg')} disabled={!result?.qr || exporting}><Icon name="download" />SVG</button>
              </> : <>
                <button className="text-button icon-text" type="button" onClick={copyResult} disabled={!result?.text}><Icon name="copy" />Copy</button>
                <button className="text-button icon-text" type="button" onClick={downloadResult} disabled={!result?.text}><Icon name="download" />Download</button>
              </>}
            </div>
          </div>
          {result ? <div className="result-content">
            {result.metrics && <dl className="metrics">{result.metrics.map((metric) => <div key={metric.label}><dt>{metric.label}</dt><dd>{metric.value.toLocaleString()}</dd></div>)}</dl>}
            {result.qr ? <QrPreview qr={result.qr} /> : result.text.length ? <textarea id="tool-output" className={`code-editor output-editor${result.metrics ? ' with-metrics' : ''}`} value={result.text} readOnly spellCheck={false} autoComplete="off" aria-label="Result text" /> : <div className="empty-result" id="tool-output">The result is empty.</div>}
            <p className="result-message" role="status">{result.message}</p>
          </div> : <div className="result-placeholder" id="tool-output" role="status">
            <span className="placeholder-glyph" aria-hidden="true">{tool.glyph}</span>
            <strong>{busy ? 'Working in your browser...' : 'No result yet'}</strong>
            <p>{busy ? 'Your input stays in this tab.' : tool.hasInput ? `Enter your input, then choose "${tool.action}".` : 'Choose your options, then generate.'}</p>
          </div>}
          {notice && <p className={`action-notice${notice.error ? ' failed' : ''}`} role={notice.error ? 'alert' : 'status'}>{notice.text}</p>}
        </section>
      </div>
    </form>
  )
}
