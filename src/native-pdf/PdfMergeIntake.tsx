import { useEffect, useRef } from 'react'

export function PdfMergeIntake({ files, invalid, select, reject, move, remove }: {
  files: readonly File[]
  invalid: boolean
  select: (selection: readonly File[] | FileList) => void
  reject: (message: string) => void
  move: (index: number, offset: -1 | 1) => void
  remove: (index: number) => void
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const input = inputRef.current
    const cancel = () => select([])
    input?.addEventListener('cancel', cancel)
    return () => input?.removeEventListener('cancel', cancel)
  }, [select])

  return <div className="file-dropzone native-merge-intake" role="group" aria-label="Local PDF merge selection"
    aria-describedby="native-merge-hint" aria-invalid={invalid} tabIndex={0}
    onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = 'copy' }}
    onDrop={(event) => {
      event.preventDefault()
      try {
        const items = Array.from(event.dataTransfer.items).filter((item) => item.kind === 'file')
        if (items.length !== event.dataTransfer.files.length
          || items.some((item) => typeof item.webkitGetAsEntry !== 'function' || !item.webkitGetAsEntry()?.isFile)) {
          reject('Drop individual PDFs, not folders. Use Open PDFs if this browser cannot identify dropped files.')
          return
        }
        select(event.dataTransfer.files)
      } catch {
        reject('The browser could not read the dropped files. Use Open PDFs instead.')
      }
    }}
    onPaste={(event) => {
      event.preventDefault()
      reject('Pasting is not supported for PDF merge. Use Open PDFs or drop individual PDFs.')
    }}>
    <strong>{files.length ? 'Merge in this order' : 'Open or drop 2-8 PDFs'}</strong>
    {files.length ? <>
      <p>{files.length} {files.length === 1 ? 'PDF' : 'PDFs'} · {files.reduce((sum, file) => sum + file.size, 0).toLocaleString()} source bytes · not uploaded</p>
      <ol className="native-source-list" aria-label="PDF merge order">{files.map((file, index) => <li key={index}>
        <div className="native-source-name"><bdi>{file.name || '(unnamed file)'}</bdi><span>{file.size.toLocaleString()} bytes</span></div>
        <div className="native-order-actions">
          <button className="text-button" type="button" disabled={index === 0} aria-label={`Move PDF ${index + 1} up`} onClick={() => move(index, -1)}>Move up</button>
          <button className="text-button" type="button" disabled={index === files.length - 1} aria-label={`Move PDF ${index + 1} down`} onClick={() => move(index, 1)}>Move down</button>
          <button className="text-button" type="button" aria-label={`Remove PDF ${index + 1}`} onClick={() => remove(index)}>Remove</button>
        </div>
      </li>)}</ol>
    </> : <p>No PDFs selected. Selection does not upload anything.</p>}
    <button className="button" type="button" onClick={() => inputRef.current?.click()}>{files.length ? 'Replace PDFs' : 'Open PDFs'}</button>
    <input ref={inputRef} type="file" multiple hidden accept=".pdf,application/pdf" aria-label="Open local PDFs for merge" onChange={(event) => {
      select(event.currentTarget.files ?? [])
      event.currentTarget.value = ''
    }} />
    <p id="native-merge-hint" className="file-intake-hint">2-8 individual PDFs, at most 16 MiB each and 32 MiB total. Each new selection replaces the list. Use Move up / Move down to set the exact order. No folders or paste. Names and MIME types are only hints; the server validates actual PDFs after consent.</p>
  </div>
}
