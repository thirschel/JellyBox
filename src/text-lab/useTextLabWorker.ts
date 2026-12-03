import { useLocalWorker } from '../workers/useLocalWorker'
import type { LocalProcessingState, LocalWorkerAdapter } from '../workers/useLocalWorker'
import { validateTextLabOperation } from './model'
import type { TextLabOperation, TextLabResult, TextLabStage } from './model'
import { isTextLabWorkerResponse } from './protocol'

export type TextLabProcessingState = LocalProcessingState<TextLabResult, TextLabStage>

export function textLabCapabilityError(): string {
  return typeof Worker === 'function'
    ? ''
    : 'These text tools need same-origin module workers in a current browser. There is no main-thread or upload fallback.'
}

const textLabAdapter: LocalWorkerAdapter<TextLabOperation, TextLabResult, TextLabStage> = {
  createWorker: () => new Worker(new URL('./text-lab.worker.ts', import.meta.url), { type: 'module', name: 'jellybox-text-lab' }),
  validateRequest(operation) {
    const error = textLabCapabilityError()
    if (error) throw new Error(error)
    validateTextLabOperation(operation)
  },
  isResponse: isTextLabWorkerResponse,
}

export function useTextLabWorker() {
  return useLocalWorker(textLabAdapter)
}
