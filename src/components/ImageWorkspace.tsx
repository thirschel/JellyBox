import { useEffect, useRef, useState } from 'react'
import { useWorkspaceNavigation } from '../navigation'
import { validateFileSelection } from '../files/core'
import { fileCapabilityError } from '../files/useFileWorker'
import type { ImageTool } from '../images/catalog'
import { isImageFormat } from '../images/core'
import type { ImageFormat } from '../images/probe'
import { useImageWorker } from '../images/useImageWorker'
import type { ImageProcessingState } from '../images/useImageWorker'
import { boundedInteger } from '../tools/generate'
import { FileIntake } from './FileIntake'
import { Icon } from './Icon'
import { ImageResultPanel } from './ImageResultPanel'

function stageLabel(state: ImageProcessingState): string {
  if (state.status !== 'running') return ''
  switch (state.stage) {
    case 'starting': return 'Starting local image worker...'
    case 'probing': return 'Checking format, animation, and dimension limits...'
    case 'decoding': return 'Decoding the validated image...'
    case 'drawing': return 'Drawing bounded image pixels...'
    case 'encoding': return 'Encoding and verifying the chosen format...'
    case 'thumbnail': return 'Creating a bounded output thumbnail...'
  }
}

export function ImageWorkspace({ tool }: { tool: ImageTool }) {
  const [file, setFile] = useState<File | null>(null)
  const [format, setFormat] = useState<ImageFormat | 'source'>(tool.id === 'image-convert' ? 'png' : 'source')
  const [quality, setQuality] = useState(tool.id === 'image-compress' ? '80' : '90')
  const [maxWidth, setMaxWidth] = useState('1600')
  const [maxHeight, setMaxHeight] = useState('1600')
  const [allowEnlargement, setAllowEnlargement] = useState(false)
  const [selectionError, setSelectionError] = useState('')
  const { state, run, cancel, reset } = useImageWorker()
  const errorRef = useRef<HTMLParagraphElement>(null)
  const capabilityError = fileCapabilityError('file-inspector')
  const error = selectionError || (state.status === 'error' ? state.message : '') || capabilityError
  const busy = state.status === 'running'
  const result = state.status === 'complete' ? state.result : null

  useEffect(() => { if (error) errorRef.current?.focus() }, [error])

  function invalidate() {
    reset()
    setSelectionError('')
  }
  useWorkspaceNavigation(invalidate)

  function clear() {
    invalidate()
    setFile(null)
  }

  function reject(message: string) {
    clear()
    setSelectionError(message)
  }

  function select(files: readonly File[] | FileList) {
    clear()
    try {
      setFile(validateFileSelection(files))
    } catch (failure) {
      setSelectionError(failure instanceof Error ? failure.message : 'The browser could not select this image. Use Open file in a current browser.')
    }
  }

  return <form className="tool-form" autoComplete="off" noValidate onSubmit={(event) => {
    event.preventDefault()
    if (busy) return
    if (!file) {
      reject('Choose one static PNG, JPEG, or WebP before running this tool.')
      return
    }
    invalidate()
    try {
      const encoding = { file, format, quality: format === 'png' ? 100 : boundedInteger(quality, 'JPEG / WebP quality', 1, 100) }
      if (tool.id === 'image-resize') {
        run({
          tool: tool.id, ...encoding, allowEnlargement,
          maxWidth: boundedInteger(maxWidth, 'Maximum width', 1, 8192),
          maxHeight: boundedInteger(maxHeight, 'Maximum height', 1, 8192),
        })
      } else if (tool.id === 'image-convert') {
        if (!isImageFormat(format)) throw new Error('Choose PNG, JPEG, or WebP as the output format.')
        run({ ...encoding, tool: tool.id, format })
      } else {
        run({ ...encoding, tool: tool.id })
      }
    } catch (failure) {
      setSelectionError(failure instanceof Error ? failure.message : 'Check the image options and try again.')
    }
  }}>
    <section className="options" aria-label="Tool options">
      {tool.id === 'image-resize' && <>
        <label className="field number-field"><span>Maximum width (px)</span><input type="number" min="1" max="8192" step="1" value={maxWidth} onChange={(event) => { invalidate(); setMaxWidth(event.target.value) }} /></label>
        <label className="field number-field"><span>Maximum height (px)</span><input type="number" min="1" max="8192" step="1" value={maxHeight} onChange={(event) => { invalidate(); setMaxHeight(event.target.value) }} /></label>
        <label className="checkbox image-enlargement"><input type="checkbox" checked={allowEnlargement} onChange={(event) => { invalidate(); setAllowEnlargement(event.target.checked) }} />Allow enlargement</label>
      </>}
      <label className="field">
        <span>Output format</span>
        <select value={format} onChange={(event) => {
          const next = event.target.value
          if (isImageFormat(next) || (next === 'source' && tool.id !== 'image-convert')) {
            invalidate()
            setFormat(next)
          }
        }}>
          {tool.id !== 'image-convert' && <option value="source">Keep source format</option>}
          <option value="png">PNG (re-encode)</option>
          <option value="jpeg">JPEG (white background)</option>
          <option value="webp">WebP</option>
        </select>
      </label>
      <label className="field number-field">
        <span>JPEG / WebP quality</span>
        <input type="number" min="1" max="100" step="1" value={quality} disabled={format === 'png'} aria-describedby="image-quality-hint" onChange={(event) => { invalidate(); setQuality(event.target.value) }} />
      </label>
      <p id="image-quality-hint" className="option-note full-width">
        Quality 1-100 applies only to JPEG / WebP. PNG is a re-encode, not quality-based compression; it may be larger. To change PNG to JPEG or WebP, choose that format explicitly. JPEG uses a white background; PNG / WebP keep alpha where supported.
        {tool.id === 'image-resize' ? ' Fits inside both maxima with integer pixel rounding. No enlargement by default.' : ' Dimensions are preserved after applying EXIF orientation.'}
      </p>
    </section>

    {error && <p className="error-message" role="alert" ref={errorRef} tabIndex={-1}>{error}</p>}
    <div className="workspace-grid file-workspace image-workspace">
      <section className="editor-panel" aria-label="Image input">
        <div className="editor-heading">
          <span className="editor-label">Local image</span>
          <button className="text-button" type="button" onClick={clear} disabled={!file && !selectionError}>Clear</button>
        </div>
        <FileIntake
          file={file}
          invalid={Boolean(selectionError)}
          select={select}
          reject={reject}
          accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
          typeHint="Static PNG, JPEG, or WebP only; no SVG, GIF, AVIF, HEIC, or animation. File bytes, not names or MIME hints, decide the format."
        />
        <div className="editor-footer">
          <span className="input-length">Validated before decoding. No source-file preview.</span>
          {busy && <button className="button" type="button" onClick={cancel}>Cancel</button>}
          <button className="button primary" type="submit" disabled={!file || busy || Boolean(capabilityError)}>{busy ? 'Working...' : tool.action}<Icon name="arrow" /></button>
        </div>
        {state.status === 'cancelled' && <p className="action-notice" role="status">Cancelled. The image worker has stopped; no result was kept. Run again or choose another image.</p>}
      </section>
      <ImageResultPanel result={result} busy={busy} status={stageLabel(state)} glyph={tool.glyph} action={tool.action} toolId={tool.id} />
    </div>
    <p className="image-limits">
      Limits: 16 MiB input, 16,000,000 pixels and 8,192 px per side before decoding and for output, 32 MiB encoded output, 30 seconds. Thumbnails fit within 1,024 x 1,024 px. Decoding and browser copies can use much more memory than the file size. Browser canvas re-encodes use 8-bit / sRGB-style pixels, not original metadata or guaranteed color-profile fidelity.
      {' '}Nonstandard or duplicate EXIF orientation is rejected. JPEG EXIF must precede scan data; PNG EXIF must precede image data. PNG XMP / raw-profile metadata and WebP EXIF / XMP metadata are not supported in this v1.
    </p>
  </form>
}
