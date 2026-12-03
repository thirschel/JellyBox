import { useEffect, useRef, useState } from 'react'
import type { ToolResult } from '../tools/catalog'
import { Icon } from './Icon'

export function ResultPanel({ result, busy, glyph, placeholder, status = 'Working in your browser...', downloadName, contentType = 'text/plain;charset=utf-8' }: {
  result: ToolResult | null
  busy: boolean
  glyph: string
  placeholder: string
  status?: string
  downloadName: string
  contentType?: string
}) {
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(null)
  const revision = useRef(0)
  const downloads = useRef(new Map<string, number>())

  useEffect(() => {
    setNotice(null)
    return () => {
      revision.current += 1
      for (const [url, timer] of downloads.current) {
        window.clearTimeout(timer)
        URL.revokeObjectURL(url)
      }
      downloads.current.clear()
    }
  }, [result])

  async function copyResult() {
    if (!result?.text) return
    const currentRevision = revision.current
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard access needs HTTPS or localhost in a current browser.')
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
      const url = URL.createObjectURL(new Blob([result.text], { type: contentType }))
      const timer = window.setTimeout(() => {
        URL.revokeObjectURL(url)
        downloads.current.delete(url)
      }, 1000)
      downloads.current.set(url, timer)
      const link = document.createElement('a')
      link.href = url
      link.download = downloadName
      document.body.append(link)
      try {
        link.click()
      } finally {
        link.remove()
      }
      setNotice({ text: 'Download requested. Check your browser downloads.', error: false })
    } catch (failure) {
      setNotice({ text: `Download failed: ${failure instanceof Error ? failure.message : 'This browser does not support local downloads.'}`, error: true })
    }
  }

  return <section className="editor-panel result-panel" aria-label="Result" aria-busy={busy}>
    <div className="editor-heading">
      <span className="editor-label">Result</span>
      <div className="compact-actions">
        <button className="text-button icon-text" type="button" onClick={copyResult} disabled={!result?.text}><Icon name="copy" />Copy</button>
        <button className="text-button icon-text" type="button" onClick={downloadResult} disabled={!result?.text}><Icon name="download" />Download</button>
      </div>
    </div>
    {result ? <div className="result-content">
      {result.metrics && <dl className="metrics">{result.metrics.map((metric) => <div key={metric.label}><dt>{metric.label}</dt><dd>{metric.value.toLocaleString()}</dd></div>)}</dl>}
      {result.text.length ? <textarea id="tool-output" className={`code-editor output-editor${result.metrics ? ' with-metrics' : ''}`} value={result.text} readOnly spellCheck={false} autoComplete="off" aria-label="Result text" /> : <div className="empty-result" id="tool-output">The result is empty.</div>}
      <p className="result-message" role="status">{result.message}</p>
    </div> : <div className="result-placeholder" id="tool-output" role="status">
      <span className="placeholder-glyph" aria-hidden="true">{glyph}</span>
      <strong>{busy ? status : 'No result yet'}</strong>
      <p>{busy ? 'Your input stays in this tab.' : placeholder}</p>
    </div>}
    {notice && <p className={`action-notice${notice.error ? ' failed' : ''}`} role={notice.error ? 'alert' : 'status'}>{notice.text}</p>}
  </section>
}
