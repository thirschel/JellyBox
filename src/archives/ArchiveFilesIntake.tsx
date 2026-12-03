import { useEffect, useRef, useState } from 'react'
import { Icon } from '../components/Icon'

export function ArchiveFilesIntake({ files, invalid, select, reject }: {
  files: File[]
  invalid: boolean
  select: (files: readonly File[] | FileList) => void
  reject: (message: string) => void
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [dragOver, setDragOver] = useState(false)
  useEffect(() => {
    const input = inputRef.current
    const onCancel = () => select([])
    input?.addEventListener('cancel', onCancel)
    return () => input?.removeEventListener('cancel', onCancel)
  }, [select])

  return <div className={`file-dropzone${dragOver ? ' drag-over' : ''}`} role="group" aria-label="Local ZIP source files"
    aria-describedby="archive-files-hint" aria-invalid={invalid} tabIndex={0}
    onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; setDragOver(true) }}
    onDragLeave={(event) => {
      if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDragOver(false)
    }}
    onDrop={(event) => {
      event.preventDefault()
      setDragOver(false)
      try {
        const items = Array.from(event.dataTransfer.items).filter((item) => item.kind === 'file')
        if (items.length !== event.dataTransfer.files.length
          || items.some((item) => typeof item.webkitGetAsEntry !== 'function' || !item.webkitGetAsEntry()?.isFile)) {
          reject('Drop individual files only, not folders. If this browser cannot identify dropped files, use Open files.')
          return
        }
        select(event.dataTransfer.files)
      } catch {
        reject('The browser could not read the dropped files. Use Open files instead.')
      }
    }}>
    <span className="file-dropzone-icon" aria-hidden="true"><Icon name="upload_file" /></span>
    <strong>{files.length ? `${files.length} selected ${files.length === 1 ? 'file' : 'files'}` : 'Open or drop local files here'}</strong>
    {files.length ? <>
      <p>{files.reduce((total, file) => total + file.size, 0).toLocaleString()} source bytes</p>
      <ul className="archive-source-list" aria-label="Selected source files">{files.map((file, index) => <li key={index}><bdi>{file.name}</bdi><span>{file.size.toLocaleString()} bytes</span></li>)}</ul>
    </> : <p>No files selected. Your files stay in this tab.</p>}
    <button className="button" type="button" onClick={() => inputRef.current?.click()}>{files.length ? 'Replace selected files' : 'Open files'}</button>
    <input ref={inputRef} type="file" multiple hidden aria-label="Open local ZIP source files" onChange={(event) => {
      select(event.currentTarget.files ?? [])
      event.currentTarget.value = ''
    }} />
    <p id="archive-files-hint" className="file-intake-hint">Choose 1-50 individual files, up to 16 MiB in total. Empty files work. Each new selection replaces the list. No folders, pasted content, or silent name changes.</p>
  </div>
}
