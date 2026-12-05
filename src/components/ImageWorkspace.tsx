import { useEffect, useRef, useState } from 'react'
import { useWorkspaceNavigation } from '../navigation'
import { validateFileSelection } from '../files/core'
import { fileCapabilityError } from '../files/useFileWorker'
import type { ImageTool } from '../images/catalog'
import { cropDimensions, isImageFormat, isImageRotation, rotationDimensions } from '../images/core'
import type { CropRectangle, ImageOperation, ImageResult, ImageRotation, ImageSourcePreview } from '../images/core'
import type { ImageFormat } from '../images/probe'
import { useImageWorker } from '../images/useImageWorker'
import type { ImageProcessingState } from '../images/useImageWorker'
import { boundedInteger } from '../tools/generate'
import { FileIntake } from './FileIntake'
import { Icon } from './Icon'
import { ImageResultPanel } from './ImageResultPanel'
import { ImageSelectionPreview } from './ImageSelectionPreview'
import { ToolNotes } from './ToolNotes'
import { FileRetentionNote, useSavedFiles } from '../saved-files/SavedFilesProvider'

function stageLabel(state: ImageProcessingState): string {
  if (state.status !== 'running') return ''
  switch (state.stage) {
    case 'starting': return 'Starting local image worker...'
    case 'probing': return 'Checking format, animation, and dimension limits...'
    case 'decoding': return 'Decoding the validated image...'
    case 'drawing': return 'Drawing bounded image pixels...'
    case 'encoding': return 'Encoding and verifying the chosen format...'
    case 'thumbnail': return 'Creating a bounded image thumbnail...'
  }
}

export function ImageWorkspace({ tool, initialFile }: { tool: ImageTool; initialFile?: File }) {
  const [file, setFile] = useState<File | null>(initialFile ?? null)
  const savedFiles = useSavedFiles()
  const [format, setFormat] = useState<ImageFormat | 'source'>(tool.id === 'image-convert' ? 'png' : 'source')
  const [quality, setQuality] = useState(tool.id === 'image-compress' ? '80' : '90')
  const [maxWidth, setMaxWidth] = useState('1600')
  const [maxHeight, setMaxHeight] = useState('1600')
  const [allowEnlargement, setAllowEnlargement] = useState(false)
  const [cropX, setCropX] = useState('0')
  const [cropY, setCropY] = useState('0')
  const [cropWidth, setCropWidth] = useState('')
  const [cropHeight, setCropHeight] = useState('')
  const [degrees, setDegrees] = useState<ImageRotation>(90)
  const [sourcePreview, setSourcePreview] = useState<{ selection: number; image: ImageSourcePreview } | null>(null)
  const [completed, setCompleted] = useState<{ revision: number; result: ImageResult } | null>(null)
  const [selectionError, setSelectionError] = useState('')
  const revision = useRef(0)
  const selection = useRef(0)
  const selectedFile = useRef<File | null>(initialFile ?? null)
  const pending = useRef<{ revision: number; selection: number; file: File; kind: 'preview' | 'transform' } | null>(null)
  const { state, run, cancel, reset } = useImageWorker()
  const { isCurrent, publishWhenCurrent } = useWorkspaceNavigation(clear)
  const errorRef = useRef<HTMLParagraphElement>(null)
  const capabilityError = fileCapabilityError('file-inspector')
  const error = selectionError || (state.status === 'error' ? state.message : '') || capabilityError
  const busy = state.status === 'running'
  const workerResult = state.status === 'complete' ? state.result : null
  const renderedRevision = revision.current
  const preview = sourcePreview?.selection === selection.current ? sourcePreview.image : null
  const result = completed?.revision === renderedRevision ? completed.result : null
  const needsPreview = tool.id === 'image-crop' || tool.id === 'image-rotate'
  let rectangle: CropRectangle | null = null
  let geometryMessage = ''
  let geometryError = ''
  if (preview && tool.id === 'image-crop') {
    try {
      rectangle = readRectangle()
      cropDimensions(preview.source.width, preview.source.height, rectangle)
      geometryMessage = `Crop: ${rectangle.width} x ${rectangle.height} px at (${rectangle.x}, ${rectangle.y}).`
    } catch (failure) {
      rectangle = null
      geometryError = failure instanceof Error ? failure.message : 'Enter an integer rectangle inside the oriented source.'
    }
  } else if (preview && tool.id === 'image-rotate') {
    const target = rotationDimensions(preview.source.width, preview.source.height, degrees)
    geometryMessage = `Rotated output: ${target.width} x ${target.height} px.`
  }

  useEffect(() => {
    if (!error) return
    return publishWhenCurrent(() => {
      if (revision.current === renderedRevision && isCurrent()) errorRef.current?.focus()
    })
  }, [error, renderedRevision, isCurrent, publishWhenCurrent])

  useEffect(() => {
    if (!workerResult) return
    const action = pending.current
    if (!action) return
    return publishWhenCurrent(() => {
      if (revision.current !== renderedRevision || action.revision !== renderedRevision || pending.current !== action
        || action.selection !== selection.current || action.file !== selectedFile.current || !isCurrent()) return
      pending.current = null
      if (action.kind === 'preview' && 'kind' in workerResult) {
        setSourcePreview({ selection: action.selection, image: workerResult })
        setCropX('0')
        setCropY('0')
        setCropWidth(String(workerResult.source.width))
        setCropHeight(String(workerResult.source.height))
      } else if (action.kind === 'transform' && !('kind' in workerResult)) {
        setCompleted({ revision: renderedRevision, result: workerResult })
      } else {
        invalidate()
        setSelectionError('The image worker returned the wrong operation. Load the preview or run the image tool again.')
      }
    })
  }, [workerResult, renderedRevision, isCurrent, publishWhenCurrent])

  function invalidate() {
    revision.current += 1
    pending.current = null
    reset()
    setCompleted(null)
    setSelectionError('')
  }

  function clear() {
    invalidate()
    selection.current += 1
    selectedFile.current = null
    setFile(null)
    setSourcePreview(null)
    setCropX('0')
    setCropY('0')
    setCropWidth('')
    setCropHeight('')
  }

  function readRectangle(): CropRectangle {
    return {
      x: boundedInteger(cropX, 'Crop X', 0, 8191),
      y: boundedInteger(cropY, 'Crop Y', 0, 8191),
      width: boundedInteger(cropWidth, 'Crop width', 1, 8192),
      height: boundedInteger(cropHeight, 'Crop height', 1, 8192),
    }
  }

  function loadPreview() {
    if (busy || !file || !isCurrent()) return
    invalidate()
    selection.current += 1
    setSourcePreview(null)
    pending.current = { kind: 'preview', revision: revision.current, selection: selection.current, file }
    run({ tool: 'image-preview', file })
  }

  function cancelCurrent() {
    revision.current += 1
    pending.current = null
    setCompleted(null)
    setSelectionError('')
    cancel()
  }

  function reject(message: string) {
    clear()
    setSelectionError(message)
  }

  function select(files: readonly File[] | FileList) {
    clear()
    try {
      const next = validateFileSelection(files)
      selectedFile.current = next
      setFile(next)
      savedFiles?.remember(tool.id, [next])
    } catch (failure) {
      setSelectionError(failure instanceof Error ? failure.message : 'The browser could not select this image. Use Open file in a current browser.')
    }
  }

  return <form className="tool-form image-tool-form" autoComplete="off" noValidate onSubmit={(event) => {
    event.preventDefault()
    if (busy || !isCurrent()) return
    if (!file) {
      reject('Choose one static PNG, JPEG, or WebP before running this tool.')
      return
    }
    invalidate()
    try {
      const encoding = { file, format, quality: format === 'png' ? 100 : boundedInteger(quality, 'JPEG / WebP quality', 1, 100) }
      let operation: ImageOperation
      if (tool.id === 'image-resize') {
        operation = {
          tool: tool.id, ...encoding, allowEnlargement,
          maxWidth: boundedInteger(maxWidth, 'Maximum width', 1, 8192),
          maxHeight: boundedInteger(maxHeight, 'Maximum height', 1, 8192),
        }
      } else if (tool.id === 'image-convert') {
        if (!isImageFormat(format)) throw new Error('Choose PNG, JPEG, or WebP as the output format.')
        operation = { ...encoding, tool: tool.id, format }
      } else if (tool.id === 'image-crop') {
        if (!preview) throw new Error('Load the validated image preview before choosing a crop rectangle.')
        const rectangle = readRectangle()
        cropDimensions(preview.source.width, preview.source.height, rectangle)
        operation = { ...encoding, tool: tool.id, rectangle }
      } else if (tool.id === 'image-rotate') {
        if (!preview) throw new Error('Load the validated image preview before rotating.')
        rotationDimensions(preview.source.width, preview.source.height, degrees)
        operation = { ...encoding, tool: tool.id, degrees }
      } else {
        operation = { ...encoding, tool: tool.id }
      }
      pending.current = { kind: 'transform', revision: revision.current, selection: selection.current, file }
      run(operation)
    } catch (failure) {
      setSelectionError(failure instanceof Error ? failure.message : 'Check the image options and try again.')
    }
  }}>
    <section className="options image-options" aria-label="Tool options">
      <div className={`image-option-fields ${tool.id}-fields`}>
        {tool.id === 'image-resize' && <>
          <label className="field number-field"><span className="mono-label">Maximum width (px)</span><input type="number" min="1" max="8192" step="1" value={maxWidth} onChange={(event) => { invalidate(); setMaxWidth(event.target.value) }} /></label>
          <label className="field number-field"><span className="mono-label">Maximum height (px)</span><input type="number" min="1" max="8192" step="1" value={maxHeight} onChange={(event) => { invalidate(); setMaxHeight(event.target.value) }} /></label>
          <label className="checkbox image-enlargement"><input type="checkbox" checked={allowEnlargement} onChange={(event) => { invalidate(); setAllowEnlargement(event.target.checked) }} />Allow enlargement</label>
        </>}
        {tool.id === 'image-crop' && <>
          <label className="field number-field"><span>Crop X (px)</span><input type="number" min="0" max="8191" step="1" value={cropX} disabled={!preview} aria-describedby="image-geometry-hint" onChange={(event) => { invalidate(); setCropX(event.target.value) }} /></label>
          <label className="field number-field"><span>Crop Y (px)</span><input type="number" min="0" max="8191" step="1" value={cropY} disabled={!preview} aria-describedby="image-geometry-hint" onChange={(event) => { invalidate(); setCropY(event.target.value) }} /></label>
          <label className="field number-field"><span>Crop width (px)</span><input type="number" min="1" max="8192" step="1" value={cropWidth} disabled={!preview} aria-describedby="image-geometry-hint" onChange={(event) => { invalidate(); setCropWidth(event.target.value) }} /></label>
          <label className="field number-field"><span>Crop height (px)</span><input type="number" min="1" max="8192" step="1" value={cropHeight} disabled={!preview} aria-describedby="image-geometry-hint" onChange={(event) => { invalidate(); setCropHeight(event.target.value) }} /></label>
        </>}
        {tool.id === 'image-rotate' && <label className="field image-rotation">
          <span className="mono-label">Clockwise rotation</span>
          <select value={degrees} onChange={(event) => {
            const next = Number(event.target.value)
            if (isImageRotation(next)) { invalidate(); setDegrees(next) }
          }}>
            <option value="90">90 degrees clockwise</option>
            <option value="180">180 degrees clockwise</option>
            <option value="270">270 degrees clockwise</option>
          </select>
        </label>}
        <label className="field image-format">
          <span className="mono-label">Output format</span>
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
        <label className="field number-field image-quality">
          <span className="mono-label">JPEG / WebP quality</span>
          <input type="number" min="1" max="100" step="1" value={quality} disabled={format === 'png'} aria-describedby="image-quality-hint" onChange={(event) => { invalidate(); setQuality(event.target.value) }} />
        </label>
      </div>
      <ToolNotes id="image-quality-hint" summary={tool.id === 'image-crop'
        ? 'Enter the crop rectangle in source pixels from the top-left. JPEG replaces transparency with white.'
        : tool.id === 'image-resize'
          ? 'Fit the image inside both maximum dimensions. JPEG replaces transparency with white.'
          : tool.id === 'image-rotate'
            ? 'Choose a clockwise rotation and output format. JPEG replaces transparency with white.'
            : 'Choose the output format and JPEG / WebP quality. PNG re-encoding may increase file size; JPEG replaces transparency with white.'}>
        {tool.id === 'image-crop' && <p id="image-geometry-hint" className="option-note full-width">X and Y start at the oriented image&apos;s top-left (0, 0), increasing right and down. Enter source pixels, not thumbnail pixels. The entire rectangle must fit; no clamping or resize after crop.</p>}
        <p className="option-note full-width">
          Quality 1-100 applies only to JPEG / WebP. PNG is a re-encode, not quality-based compression; it may be larger. To change PNG to JPEG or WebP, choose that format explicitly. JPEG uses a white background; PNG / WebP keep alpha where supported.
          {tool.id === 'image-resize' ? ' Fits inside both maxima with integer pixel rounding. No enlargement by default.'
            : tool.id === 'image-crop' ? ' Only the selected rectangle is exported.'
              : tool.id === 'image-rotate' ? ' EXIF orientation is applied first; 90 / 270 degrees swap width and height.'
                : ' Dimensions are preserved after applying EXIF orientation.'}
        </p>
        <p className="option-note">
          Limits: 16 MiB input, 16,000,000 pixels and 8,192 px per side before decoding and for output, 32 MiB encoded output, 30 seconds. Thumbnails fit within 1,024 x 1,024 px and 8 MiB encoded PNG each. Decoding and browser copies can use much more memory than the file size. Browser canvas re-encodes use 8-bit / sRGB-style pixels, not original metadata or guaranteed color-profile fidelity.
          {' '}Nonstandard or duplicate EXIF orientation is rejected. JPEG EXIF must precede scan data; PNG EXIF must precede image data. PNG XMP / raw-profile metadata and WebP EXIF / XMP metadata are not supported in this v1.
        </p>
        <p className="option-note">Static PNG, JPEG, or WebP only; no SVG, GIF, AVIF, HEIC, or animation. File bytes, not names or MIME hints, decide the format.</p>
      </ToolNotes>
    </section>

    {error && <p className="error-message" role="alert" ref={errorRef} tabIndex={-1}>{error}</p>}
    <div className={`workspace-grid file-workspace image-workspace${preview ? ' has-source-preview' : ''}`}>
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
          typeHint="Choose a static PNG, JPEG, or WebP image."
        />
        {needsPreview && <div className="image-preview-controls">
          <button className="button" type="button" onClick={loadPreview} disabled={!file || busy || Boolean(capabilityError)}><Icon name="image" />Load image preview</button>
          <p>Validate orientation and dimensions before selection. Previewing re-encodes a bounded PNG; it does not download the image.</p>
        </div>}
        {preview && <ImageSelectionPreview image={preview} rectangle={rectangle}
          isCurrentSource={() => sourcePreview?.image === preview && sourcePreview.selection === selection.current && isCurrent()}
          publishWhenCurrent={publishWhenCurrent} />}
        {(geometryMessage || geometryError) && <p className={`image-selection-status${geometryError ? ' invalid' : ''}`} role="status">{geometryError || geometryMessage}</p>}
        <div className="editor-footer">
          <div><span className="input-length">{needsPreview ? 'Validated PNG previews only. No raw image URL.' : 'Validated before decoding. No source-file preview.'}</span><br /><FileRetentionNote /></div>
          {busy && <button className="button" type="button" onClick={cancelCurrent}>Cancel</button>}
          <button className="button primary" type="submit" disabled={!file || busy || Boolean(capabilityError) || (needsPreview && !preview)}>{busy ? 'Working...' : tool.action}<Icon name="arrow" /></button>
        </div>
        {state.status === 'cancelled' && <p className="action-notice" role="status">Cancelled. The image worker has stopped; no result was kept. Run again or choose another image.</p>}
      </section>
      <ImageResultPanel result={result} busy={busy} status={stageLabel(state)} glyph={tool.glyph} action={tool.action} toolId={tool.id}
        isCurrentResult={() => completed !== null && completed.revision === revision.current && isCurrent()} />
    </div>
  </form>
}
