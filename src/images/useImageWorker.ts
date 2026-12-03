import { fileCapabilityError } from '../files/useFileWorker'
import { useLocalWorker } from '../workers/useLocalWorker'
import type { LocalProcessingState, LocalWorkerAdapter } from '../workers/useLocalWorker'
import { validateImageOperation } from './core'
import type { ImageOperation, ImageResult, ImageStage } from './core'
import { isImageWorkerResponse } from './protocol'

export type ImageProcessingState = LocalProcessingState<ImageResult, ImageStage>

const imageWorkerAdapter: LocalWorkerAdapter<ImageOperation, ImageResult, ImageStage> = {
  createWorker: () => new Worker(new URL('./image.worker.ts', import.meta.url), { type: 'module', name: 'jellybox-image' }),
  validateRequest(operation) {
    const capabilityError = fileCapabilityError('file-inspector')
    if (capabilityError) throw new Error(capabilityError)
    validateImageOperation(operation)
  },
  isResponse: isImageWorkerResponse,
}

export function useImageWorker() {
  return useLocalWorker(imageWorkerAdapter)
}
