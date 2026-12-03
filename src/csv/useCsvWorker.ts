import { fileCapabilityError } from '../files/useFileWorker'
import { useLocalWorker } from '../workers/useLocalWorker'
import type { LocalProcessingState, LocalWorkerAdapter } from '../workers/useLocalWorker'
import { validateCsvOperation } from './model'
import type { CsvOperation, CsvResult, CsvStage } from './model'
import { isCsvWorkerResponse } from './protocol'

export type CsvProcessingState = LocalProcessingState<CsvResult, CsvStage>

export function csvCapabilityError(): string {
  const fileError = fileCapabilityError('file-inspector')
  if (fileError) return fileError
  if (typeof TextDecoder !== 'function' || typeof TextEncoder !== 'function') {
    return 'CSV needs strict UTF-8 decoding and encoding. Use a current browser with TextDecoder and TextEncoder.'
  }
  return ''
}

const csvWorkerAdapter: LocalWorkerAdapter<CsvOperation, CsvResult, CsvStage> = {
  createWorker: () => new Worker(new URL('./csv.worker.ts', import.meta.url), { type: 'module', name: 'jellybox-csv' }),
  validateRequest(operation) {
    const error = csvCapabilityError()
    if (error) throw new Error(error)
    validateCsvOperation(operation)
  },
  isResponse: isCsvWorkerResponse,
}

export function useCsvWorker() {
  return useLocalWorker(csvWorkerAdapter)
}
