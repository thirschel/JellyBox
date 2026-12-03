import { fileCapabilityError } from '../files/useFileWorker'
import { useLocalWorker } from '../workers/useLocalWorker'
import type { LocalProcessingState, LocalWorkerAdapter } from '../workers/useLocalWorker'
import { validateArchiveOperation } from './model'
import type { ArchiveOperation, ArchiveResult, ArchiveStage } from './model'
import { isArchiveWorkerResponse } from './protocol'

export type ArchiveProcessingState = LocalProcessingState<ArchiveResult, ArchiveStage>

export function archiveCapabilityError(): string {
  const error = fileCapabilityError('file-inspector')
  if (error) return error
  return typeof TextDecoder !== 'function' || typeof TextEncoder !== 'function'
    ? 'ZIP tools need strict UTF-8 encoding and decoding. Use a current browser.'
    : ''
}

const archiveWorkerAdapter: LocalWorkerAdapter<ArchiveOperation, ArchiveResult, ArchiveStage> = {
  createWorker: () => new Worker(new URL('./archive.worker.ts', import.meta.url), { type: 'module', name: 'jellybox-zip' }),
  validateRequest(operation) {
    const error = archiveCapabilityError()
    if (error) throw new Error(error)
    validateArchiveOperation(operation)
  },
  isResponse: isArchiveWorkerResponse,
}

export function useArchiveWorker() {
  return useLocalWorker(archiveWorkerAdapter)
}
