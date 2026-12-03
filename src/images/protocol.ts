import { MAX_FILE_BYTES } from '../files/core'
import type { LocalWorkerRequest, LocalWorkerResponse } from '../workers/useLocalWorker'
import { fitDimensions, isImageFormat, MAX_IMAGE_PREVIEW_BYTES } from './core'
import type { ImageOperation, ImageRequest, ImageResult, ImageSourcePreview, ImageStage } from './core'
import { IMAGE_MIME_TYPES, IMAGE_PREVIEW_SIDE, MAX_ENCODED_IMAGE_BYTES, MAX_IMAGE_PIXELS, MAX_IMAGE_SIDE } from './probe'

export type ImageWorkerRequest = LocalWorkerRequest<ImageRequest>
export type ImageWorkerResponse =
  | (LocalWorkerResponse<ImageResult, ImageStage> & { tool: ImageOperation['tool'] })
  | (LocalWorkerResponse<ImageSourcePreview, ImageStage> & { tool: 'image-preview' })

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

function source(value: unknown): value is ImageResult['source'] {
  return summary(value, MAX_FILE_BYTES) && 'orientation' in value && whole(value.orientation, 8)
}

function preview(value: unknown, owner: ImageResult['output']): value is ImageResult['preview'] {
  if (!record(value)) return false
  const size = fitDimensions(owner.width, owner.height, IMAGE_PREVIEW_SIDE, IMAGE_PREVIEW_SIDE)
  return value.blob instanceof Blob && value.blob.type === 'image/png' && whole(value.blob.size, MAX_IMAGE_PREVIEW_BYTES)
    && value.width === size.width && value.height === size.height
}

function result(value: unknown): value is ImageResult {
  if (!record(value) || !source(value.source) || !summary(value.output, MAX_ENCODED_IMAGE_BYTES)
    || !(value.blob instanceof Blob) || value.blob.size !== value.output.bytes
    || value.blob.type !== IMAGE_MIME_TYPES[value.output.format]) return false
  return preview(value.preview, value.output)
}

function sourcePreview(value: unknown): value is ImageSourcePreview {
  return record(value) && value.kind === 'source-preview' && source(value.source) && preview(value.preview, value.source)
}

export function isImageWorkerResponse(value: unknown): value is ImageWorkerResponse {
  if (!record(value) || !whole(value.id, Number.MAX_SAFE_INTEGER) || typeof value.tool !== 'string'
    || !['image-resize', 'image-convert', 'image-compress', 'image-crop', 'image-rotate', 'image-preview'].includes(value.tool)) return false
  switch (value.kind) {
    case 'stage':
      return value.stage === 'probing' || value.stage === 'decoding' || value.stage === 'drawing'
        || value.stage === 'encoding' || value.stage === 'thumbnail'
    case 'result': return value.tool === 'image-preview' ? sourcePreview(value.result) : result(value.result)
    case 'error': return typeof value.message === 'string' && value.message.length > 0 && value.message.length <= 512
    default: return false
  }
}
