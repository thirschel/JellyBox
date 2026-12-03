import { useEffect, useRef, useState } from 'react'
import type { ImageResult, ImageSummary } from '../images/core'
import { useWorkspaceNavigation } from '../navigation'
import { Icon } from './Icon'

const FORMAT_LABELS = { png: 'PNG', jpeg: 'JPEG', webp: 'WebP' } as const

function summaryText(summary: ImageSummary) {
  return `${FORMAT_LABELS[summary.format]} / ${summary.width.toLocaleString()} x ${summary.height.toLocaleString()} px / ${summary.bytes.toLocaleString()} bytes`
}

function sizeChange(result: ImageResult) {
  const difference = result.output.bytes - result.source.bytes
  if (!difference) return 'Same byte size. No size reduction.'
  const percentage = (Math.abs(difference) / result.source.bytes * 100).toFixed(1)
  return difference > 0
    ? `Output is ${difference.toLocaleString()} bytes larger (${percentage}%). No size reduction.`
    : `Reduced by ${Math.abs(difference).toLocaleString()} bytes (${percentage}%).`
}

export function ImageResultPanel({ result, busy, status, glyph, action, toolId, isCurrentResult = () => true }: {
  result: ImageResult | null
  busy: boolean
  status: string
  glyph: string
  action: string
  toolId: string
  isCurrentResult?: () => boolean
}) {
  const [urls, setUrls] = useState<{ result: ImageResult; preview: string; download: string } | null>(null)
  const [notice, setNotice] = useState<{ message: string; error: boolean } | null>(null)
  const releaseUrls = useRef<(() => void) | null>(null)
  const { isCurrent, publishWhenCurrent } = useWorkspaceNavigation(() => {
    releaseUrls.current?.()
    setUrls(null)
    setNotice(null)
  })

  useEffect(() => {
    setNotice(null)
    setUrls(null)
    if (!result) return
    let preview = ''
    let download = ''
    function release() {
      if (preview) URL.revokeObjectURL(preview)
      if (download) URL.revokeObjectURL(download)
      preview = ''
      download = ''
    }
    releaseUrls.current = release
    const cancel = publishWhenCurrent(() => {
      if (!isCurrentResult()) return
      try {
        preview = URL.createObjectURL(result.preview.blob)
        if (!isCurrentResult() || !isCurrent()) { release(); return }
        download = URL.createObjectURL(result.blob)
        if (!isCurrentResult() || !isCurrent()) { release(); return }
        setUrls({ result, preview, download })
      } catch {
        release()
        if (isCurrentResult() && isCurrent()) setNotice({ message: 'This browser could not create local preview / download URLs. Try again in a current browser.', error: true })
      }
    })
    return () => {
      cancel()
      release()
      if (releaseUrls.current === release) releaseUrls.current = null
    }
  }, [result, publishWhenCurrent])

  const currentUrls = urls?.result === result ? urls : null
  return <section className="editor-panel result-panel" aria-label="Image result" aria-busy={busy}>
    <div className="editor-heading">
      <span className="editor-label">Result</span>
      {result && currentUrls ? <a
        className="text-button icon-text image-download"
        href={currentUrls.download}
        download={`jellybox-${toolId}.${result.output.format === 'jpeg' ? 'jpg' : result.output.format}`}
        onClick={(event) => {
          if (!isCurrent() || !isCurrentResult()) { event.preventDefault(); return }
          setNotice({ message: 'Download requested. Check your browser downloads.', error: false })
        }}
      ><Icon name="download" />Download {FORMAT_LABELS[result.output.format]}</a>
        : <button className="text-button icon-text" type="button" disabled><Icon name="download" />Download</button>}
    </div>
    {result ? <div className="result-content">
      <dl className="image-comparison">
        <div><dt>Original (oriented)</dt><dd>{summaryText(result.source)}</dd></div>
        <div><dt>Output</dt><dd>{summaryText(result.output)}</dd></div>
      </dl>
      <p className={`image-size-change${result.output.bytes < result.source.bytes ? ' is-reduction' : ''}`} role="status">{sizeChange(result)}</p>
      {currentUrls && <figure className="image-preview">
        <div className="image-preview-surface"><img
          src={currentUrls.preview}
          alt={`Processed ${FORMAT_LABELS[result.output.format]} thumbnail`}
          width={result.preview.width}
          height={result.preview.height}
          onError={() => {
            if (isCurrentResult() && isCurrent()) setNotice({ message: 'The browser could not display the local thumbnail. Try a current browser; the processed download is still available.', error: true })
          }}
        /></div>
        <figcaption>{result.preview.width.toLocaleString()} x {result.preview.height.toLocaleString()} px thumbnail of the encoded output. Download uses the full output dimensions.</figcaption>
      </figure>}
      <p className="result-message">
        {result.source.orientation !== 1 && 'EXIF orientation applied. '}
        {result.output.format === 'jpeg' ? 'JPEG transparency is flattened onto white. ' : 'PNG / WebP preserve transparency where supported. '}
        Re-encoded browser pixels; metadata, profiles, and original file bytes are not retained.
      </p>
    </div> : <div className="result-placeholder" role="status">
      <span className="placeholder-glyph" aria-hidden="true">{glyph}</span>
      <strong>{busy ? status : 'No result yet'}</strong>
      <p>{busy ? 'One local worker. No upload.' : `Choose one static image, then choose "${action}". A validated, bounded thumbnail appears here.`}</p>
    </div>}
    {notice && <p className={`action-notice${notice.error ? ' failed' : ''}`} role={notice.error ? 'alert' : 'status'}>{notice.message}</p>}
  </section>
}
