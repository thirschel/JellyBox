import { useEffect, useRef } from 'react'

export function FileIntake({ file, invalid, select, reject, accept, typeHint = 'Any file type, no folders.' }: {
  file: File | null
  invalid: boolean
  select: (files: readonly File[] | FileList) => void
  reject: (message: string) => void
  accept?: string
  typeHint?: string
}) {
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const input = inputRef.current
    if (!input) return
    const onCancel = () => select([])
    input.addEventListener('cancel', onCancel)
    return () => input.removeEventListener('cancel', onCancel)
  }, [select])

  function acceptTransfer(transfer: DataTransfer, source: 'drop' | 'paste') {
    try {
      if (Array.from(transfer.items).some((item) => item.kind === 'file' && item.webkitGetAsEntry?.()?.isDirectory)) {
        reject('Folders are not supported. Choose one file instead.')
      } else if (source === 'paste' && !transfer.files.length) {
        reject('The clipboard has no file. Copy one file, or use Open file. Text paste belongs in a text workspace.')
      } else {
        select(transfer.files)
      }
    } catch {
      reject(`The browser could not read the ${source === 'drop' ? 'dropped' : 'pasted'} file. Use Open file instead.`)
    }
  }

  return <div
    className="file-dropzone"
    role="group"
    aria-label="Local file intake"
    aria-describedby="file-intake-hint"
    aria-invalid={invalid}
    tabIndex={0}
    onDragOver={(event) => {
      event.preventDefault()
      event.dataTransfer.dropEffect = 'copy'
    }}
    onDrop={(event) => {
      event.preventDefault()
      acceptTransfer(event.dataTransfer, 'drop')
    }}
    onPaste={(event) => {
      if (event.clipboardData.files.length) event.preventDefault()
      acceptTransfer(event.clipboardData, 'paste')
    }}
  >
    <strong>{file ? 'Selected file' : 'Open, drop, or paste one file here'}</strong>
    {file ? <dl className="file-details">
      <div><dt>Filename</dt><dd><bdi>{file.name || '(unnamed file)'}</bdi></dd></div>
      <div><dt>Size</dt><dd>{file.size.toLocaleString()} bytes</dd></div>
    </dl> : <p>No file selected. Your file stays in this tab.</p>}
    <button className="button" type="button" onClick={() => inputRef.current?.click()}>{file ? 'Choose another file' : 'Open file'}</button>
    <input
      ref={inputRef}
      type="file"
      accept={accept}
      hidden
      aria-label="Open local file"
      onChange={(event) => {
        select(event.currentTarget.files ?? [])
        event.currentTarget.value = ''
      }}
    />
    <p id="file-intake-hint" className="file-intake-hint">One file, up to 16 MiB (16,777,216 bytes). {typeHint} To paste a file, focus this area and press Ctrl / Cmd + V.</p>
  </div>
}
