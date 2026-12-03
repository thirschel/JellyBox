import { MAX_FILE_BYTES } from '../files/core'
import type { LocalWorkerRequest, LocalWorkerResponse } from '../workers/useLocalWorker'
import { isImageFormat, MAX_IMAGE_PREVIEW_BYTES } from './core'
import type { ImageOperation, ImageResult, ImageStage } from './core'
import { IMAGE_MIME_TYPES, IMAGE_PREVIEW_SIDE, MAX_ENCODED_IMAGE_BYTES, MAX_IMAGE_PIXELS, MAX_IMAGE_SIDE } from './probe'

export type ImageWorkerRequest = LocalWorkerRequest<ImageOperation>
export type ImageWorkerResponse = LocalWorkerResponse<ImageResult, ImageStage> & { tool: ImageOperation['tool'] }

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function whole(value: unknown, maximum: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= maximum
}

function summary(value: unknown, maxBytes: number): value is ImageResult['output'] {
  return record(value) && isImageFormat(value.format) && whole(value.width, MAX_IMAGE_SIDE)
    && whole(value.height, MAX_IMAGE_SIDE) && value.width * value.height <= MAX_IMAGE_PIXELS
    && whole(value.bytes, maxBytes)
}

function result(value: unknown): value is ImageResult {
  if (!record(value) || !summary(value.source, MAX_FILE_BYTES) || !('orientation' in value.source)
    || !whole(value.source.orientation, 8) || !summary(value.output, MAX_ENCODED_IMAGE_BYTES)
    || !(value.blob instanceof Blob) || value.blob.size !== value.output.bytes
    || value.blob.type !== IMAGE_MIME_TYPES[value.output.format] || !record(value.preview)) return false
  const preview = value.preview
  return preview.blob instanceof Blob && preview.blob.type === 'image/png' && whole(preview.blob.size, MAX_IMAGE_PREVIEW_BYTES)
    && whole(preview.width, IMAGE_PREVIEW_SIDE) && whole(preview.height, IMAGE_PREVIEW_SIDE)
    && preview.width <= value.output.width && preview.height <= value.output.height
}

export function isImageWorkerResponse(value: unknown): value is ImageWorkerResponse {
  if (!record(value) || !whole(value.id, Number.MAX_SAFE_INTEGER) || typeof value.tool !== 'string'
    || !['image-resize', 'image-convert', 'image-compress'].includes(value.tool)) return false
  switch (value.kind) {
    case 'stage':
      return value.stage === 'probing' || value.stage === 'decoding' || value.stage === 'drawing'
        || value.stage === 'encoding' || value.stage === 'thumbnail'
    case 'result': return result(value.result)
    case 'error': return typeof value.message === 'string' && value.message.length > 0 && value.message.length <= 512
    default: return false
  }
}
