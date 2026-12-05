import { Component, lazy, Suspense, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { ToolResult } from '../tools/catalog'
import { qrPngBlob, qrSvgBlob } from '../tools/qr'
import { useWorkspaceNavigation } from '../navigation'
import { Icon } from './Icon'
import { QrPreview } from './QrPreview'
import { ContrastPreview } from './ContrastPreview'
import { WhitespacePreview } from './WhitespacePreview'
import { useLocalDownload } from './useLocalDownload'

const JsonTreePreview = lazy(() => import('./JsonTreePreview'))

class JsonTreeBoundary extends Component<{ source: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() {
    if (this.state.failed) return <>
      <p className="error-message" role="alert" tabIndex={-1} ref={(element) => element?.focus()}>Could not load the JSON tree preview. Copy/download still exports the complete original JSON, shown below. Reload this page to retry the preview.</p>
      <textarea id="tool-output" className="code-editor output-editor" value={this.props.source} readOnly spellCheck={false} autoComplete="off" aria-label="Original JSON" />
    </>
    return this.props.children
  }
}

export function ResultPanel({ result, busy, glyph, placeholder, status = 'Working in your browser...', downloadName, contentType = 'text/plain;charset=utf-8', outputKind = 'text', heading, children, isCurrentResult = () => true }: {
  result: ToolResult | null
  busy: boolean
  glyph: string
  placeholder: string
  status?: string
  downloadName: string
  contentType?: string
  outputKind?: 'text' | 'qr' | 'whitespace'
  heading?: string
  children?: ReactNode
  isCurrentResult?: () => boolean
}) {
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(null)
  const [exporting, setExporting] = useState(false)
  const revision = useRef(0)
  const isWhitespace = outputKind === 'whitespace'
  const canExportText = result !== null && (result.text.length > 0 || Boolean(result.whitespace))
  const { requestDownload, clearDownloads } = useLocalDownload()
  const { isCurrent, publishWhenCurrent } = useWorkspaceNavigation(() => {
    revision.current += 1
    setNotice(null)
    setExporting(false)
  })

  useEffect(() => {
    setNotice(null)
    setExporting(false)
    return () => {
      revision.current += 1
      clearDownloads()
    }
  }, [result, clearDownloads])

  async function copyResult() {
    if (!result || !canExportText || !isCurrent() || !isCurrentResult()) return
    const currentRevision = revision.current
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard access needs HTTPS or localhost in a current browser.')
      await navigator.clipboard.writeText(result.text)
      publishWhenCurrent(() => {
        if (revision.current === currentRevision && isCurrentResult()) setNotice({ text: isWhitespace ? 'Source text copied to your clipboard.' : 'Result copied to your clipboard.', error: false })
      })
    } catch (failure) {
      publishWhenCurrent(() => {
        if (revision.current === currentRevision && isCurrentResult()) {
          const detail = failure instanceof Error ? failure.message : 'Clipboard access failed.'
          setNotice({ text: `${detail} ${isWhitespace ? 'Expand Source snapshot to select and copy it with your keyboard.' : children != null ? 'Download the complete result instead.' : 'Select the result and copy it with your keyboard.'}`, error: true })
        }
      })
    }
  }

  function downloadResult() {
    if (!result || !canExportText || !isCurrent() || !isCurrentResult()) return
    try {
      requestDownload(new Blob([result.text], { type: contentType }), downloadName)
      setNotice({ text: 'Download requested. Check your browser downloads.', error: false })
    } catch (failure) {
      setNotice({ text: `Download failed: ${failure instanceof Error ? failure.message : 'This browser does not support local downloads.'}`, error: true })
    }
  }

  async function downloadQr(format: 'png' | 'svg') {
    if (!result?.qr || exporting || !isCurrent() || !isCurrentResult()) return
    const currentRevision = revision.current
    setExporting(true)
    try {
      const blob = format === 'png' ? await qrPngBlob(result.qr) : qrSvgBlob(result.qr)
      publishWhenCurrent(() => {
        if (revision.current !== currentRevision || !isCurrentResult()) return
        try {
          requestDownload(blob, `jellybox-qr.${format}`)
          setNotice({ text: 'Download requested. Check your browser downloads.', error: false })
        } catch (failure) {
          setNotice({ text: `Download failed: ${failure instanceof Error ? failure.message : 'This browser does not support local downloads.'}`, error: true })
        }
      })
    } catch (failure) {
      publishWhenCurrent(() => {
        if (revision.current === currentRevision && isCurrentResult()) {
          setNotice({ text: `Download failed: ${failure instanceof Error ? failure.message : 'This browser does not support local downloads.'}`, error: true })
        }
      })
    } finally {
      publishWhenCurrent(() => {
        if (revision.current === currentRevision && isCurrentResult()) setExporting(false)
      })
    }
  }

  return <section className="editor-panel result-panel" aria-label="Result" aria-busy={busy}>
    <div className="editor-heading">
      <span className="editor-label">{heading ?? (isWhitespace ? 'Whitespace view' : 'Result')}</span>
      <div className="compact-actions">
        {outputKind === 'qr' ? <>
          <button className="text-button icon-text" type="button" onClick={() => downloadQr('png')} disabled={!result?.qr || exporting}><Icon name="download" />PNG</button>
          <button className="text-button icon-text" type="button" onClick={() => downloadQr('svg')} disabled={!result?.qr || exporting}><Icon name="download" />SVG</button>
        </> : <>
          <button className="text-button icon-text" type="button" onClick={copyResult} disabled={!canExportText}><Icon name="content_copy" />{isWhitespace ? 'Copy source' : 'Copy'}</button>
          <button className="text-button icon-text" type="button" onClick={downloadResult} disabled={!canExportText}><Icon name="download" />{isWhitespace ? 'Download source' : 'Download'}</button>
        </>}
      </div>
    </div>
    {result ? <div className="result-content">
      {result.metrics && <dl className="metrics">{result.metrics.map((metric) => <div key={metric.label}><dt>{metric.label}</dt><dd>{metric.value.toLocaleString()}</dd></div>)}</dl>}
      {children ?? (outputKind === 'qr' && result.qr ? <QrPreview qr={result.qr} />
        : result.whitespace ? <WhitespacePreview inspection={result.whitespace} />
        : result.contrast ? <>
          <ContrastPreview report={result.contrast} />
          <details className="contrast-report">
            <summary>JSON report</summary>
            <textarea id="tool-output" className="code-editor output-editor" value={result.text} readOnly spellCheck={false} autoComplete="off" aria-label="Result text" />
          </details>
        </> : result.jsonTree ? <JsonTreeBoundary source={result.text}>
          <Suspense fallback={<p className="result-message" role="status">Loading JSON tree preview...</p>}>
            <JsonTreePreview node={result.jsonTree} source={result.text} />
          </Suspense>
        </JsonTreeBoundary>
          : result.text.length ? <textarea id="tool-output" className={`code-editor output-editor${result.metrics ? ' with-metrics' : ''}`} value={result.text} readOnly spellCheck={false} autoComplete="off" aria-label="Result text" /> : <div className="empty-result" id="tool-output">The result is empty.</div>)}
      <p className="result-message" role="status">{result.message}</p>
    </div> : <div className="result-placeholder" id="tool-output" role="status">
      <span className="placeholder-glyph" aria-hidden="true">{glyph}</span>
      <strong>{busy ? status : 'No result yet'}</strong>
      <p>{busy ? 'Your input stays in this tab.' : placeholder}</p>
    </div>}
    {notice && <p className={`action-notice${notice.error ? ' failed' : ''}`} role={notice.error ? 'alert' : 'status'}>{notice.text}</p>}
  </section>
}
