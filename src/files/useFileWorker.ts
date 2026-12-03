import type { FileOperation, FileResult, FileStage } from './core'
import { isFileWorkerResponse } from './protocol'
import { LOCAL_TASK_TIMEOUT_MS, useLocalWorker } from '../workers/useLocalWorker'
import type { LocalProcessingState, LocalWorkerAdapter } from '../workers/useLocalWorker'

export const FILE_TASK_TIMEOUT_MS = LOCAL_TASK_TIMEOUT_MS

export type FileProcessingState = LocalProcessingState<FileResult, FileStage>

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

const fileWorkerAdapter: LocalWorkerAdapter<FileOperation, FileResult, FileStage> = {
  createWorker: () => new Worker(new URL('./file.worker.ts', import.meta.url), { type: 'module', name: 'jellybox-file' }),
  validateRequest(operation) {
    const capabilityError = fileCapabilityError(operation.tool)
    if (capabilityError) throw new Error(capabilityError)
  },
  isResponse: isFileWorkerResponse,
}

export function useFileWorker() {
  return useLocalWorker(fileWorkerAdapter)
}
