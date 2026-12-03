import { useEffect, useRef, useState } from 'react'
import type { FileOperation, FileResult, FileStage } from './core'
import { isFileWorkerResponse } from './protocol'
import type { FileWorkerRequest } from './protocol'

export const FILE_TASK_TIMEOUT_MS = 30_000

export type FileProcessingState =
  | { status: 'idle' }
  | { status: 'running'; stage: FileStage | 'starting' }
  | { status: 'complete'; result: FileResult }
  | { status: 'error'; message: string }
  | { status: 'cancelled' }

interface ActiveTask {
  worker: Worker
  timer: number
  id: number
}

export function fileCapabilityError(tool: FileOperation['tool']): string {
  if (typeof File === 'undefined' || typeof Blob === 'undefined' || typeof Blob.prototype.arrayBuffer !== 'function') {
    return 'Local file reading is unavailable. Use a current browser with the File and Blob APIs.'
  }
  if (typeof Worker === 'undefined') {
    return 'Dedicated workers are unavailable. Use a current browser that allows same-origin workers; Jellybox has no upload fallback.'
  }
  if (tool === 'file-checksum' && (globalThis.isSecureContext === false || !globalThis.crypto?.subtle?.digest)) {
    return 'File checksums require HTTPS or localhost and Web Crypto in a current browser. Jellybox does not upload files as a fallback.'
  }
  return ''
}

export function useFileWorker() {
  const [state, setState] = useState<FileProcessingState>({ status: 'idle' })
  const active = useRef<ActiveTask | null>(null)
  const revision = useRef(0)

  function stop() {
    revision.current += 1
    const task = active.current
    active.current = null
    if (!task) return
    window.clearTimeout(task.timer)
    task.worker.onmessage = null
    task.worker.onerror = null
    task.worker.onmessageerror = null
    task.worker.terminate()
  }

  useEffect(() => stop, [])

  function reset() {
    stop()
    setState({ status: 'idle' })
  }

  function cancel() {
    if (!active.current) return
    stop()
    setState({ status: 'cancelled' })
  }

  function run(operation: FileOperation) {
    stop()
    const capabilityError = fileCapabilityError(operation.tool)
    if (capabilityError) {
      setState({ status: 'error', message: capabilityError })
      return
    }
    setState({ status: 'running', stage: 'starting' })
    const id = ++revision.current
    let worker: Worker
    try {
      worker = new Worker(new URL('./file.worker.ts', import.meta.url), { type: 'module', name: 'jellybox-file' })
    } catch {
      setState({ status: 'error', message: 'The file worker could not start. Allow same-origin workers in a current browser, then try again.' })
      return
    }

    function fail(message: string) {
      if (active.current?.id !== id) return
      stop()
      setState({ status: 'error', message })
    }

    active.current = {
      worker, id,
      timer: window.setTimeout(() => fail('File processing exceeded 30 seconds and was stopped. Try a smaller file in a current browser.'), FILE_TASK_TIMEOUT_MS),
    }
    worker.onmessage = (event: MessageEvent<unknown>) => {
      if (active.current?.id !== id) return
      const value = event.data
      if (typeof value === 'object' && value !== null && 'id' in value && value.id !== id) return
      if (!isFileWorkerResponse(value) || value.tool !== operation.tool) {
        fail('The file worker returned an invalid response. Reload Jellybox and try again.')
        return
      }
      switch (value.kind) {
        case 'stage':
          setState({ status: 'running', stage: value.stage })
          break
        case 'result':
          stop()
          setState({ status: 'complete', result: value.result })
          break
        case 'error':
          fail(value.message)
          break
      }
    }
    worker.onerror = (event) => {
      event.preventDefault()
      fail('The file worker failed. Try again with a smaller file in a current browser.')
    }
    worker.onmessageerror = () => fail('The browser could not read the file worker response. Reload Jellybox and try again.')
    try {
      const request: FileWorkerRequest = { ...operation, id }
      worker.postMessage(request)
    } catch {
      fail('The browser could not pass this file to its local worker. Choose the file again in a current browser.')
    }
  }

  return { state, run, cancel, reset }
}
