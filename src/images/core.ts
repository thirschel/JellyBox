import { MAX_FILE_BYTES, validateFile } from '../files/core'
import {
  assertImageDimensions, IMAGE_MIME_TYPES, IMAGE_PREVIEW_SIDE, MAX_ENCODED_IMAGE_BYTES,
  MAX_IMAGE_SIDE, probeImage,
} from './probe'
import type { ImageFormat, ImageProbe } from './probe'

export const MAX_IMAGE_PREVIEW_BYTES = 8 * 1024 * 1024

type EncodingOptions = { file: File; format: ImageFormat | 'source'; quality: number }
export type ImageOperation =
  | (EncodingOptions & { tool: 'image-resize'; maxWidth: number; maxHeight: number; allowEnlargement: boolean })
  | (EncodingOptions & { tool: 'image-convert'; format: ImageFormat })
  | (EncodingOptions & { tool: 'image-compress' })

export type ImageStage = 'probing' | 'decoding' | 'drawing' | 'encoding' | 'thumbnail'

export interface ImageSummary {
  format: ImageFormat
  width: number
  height: number
  bytes: number
}

export interface ImageResult {
  source: ImageSummary & { orientation: number }
  output: ImageSummary
  blob: Blob
  preview: { blob: Blob; width: number; height: number }
}

export function isImageFormat(value: unknown): value is ImageFormat {
  return value === 'png' || value === 'jpeg' || value === 'webp'
}

export function validateImageOperation(operation: ImageOperation): void {
  if (!operation || !['image-resize', 'image-convert', 'image-compress'].includes(operation.tool)) {
    throw new Error('Choose Image resize, Image convert, or Image compress.')
  }
  validateFile(operation.file)
  if (operation.tool === 'image-convert'
    ? !isImageFormat(operation.format)
    : operation.format !== 'source' && !isImageFormat(operation.format)) {
    throw new Error('Choose PNG, JPEG, or WebP as the output format.')
  }
  if (!Number.isInteger(operation.quality) || operation.quality < 1 || operation.quality > 100) {
    throw new Error('JPEG / WebP quality must be a whole number from 1 to 100. PNG ignores quality.')
  }
  if (operation.tool === 'image-resize') {
    validateMaximum(operation.maxWidth, 'Maximum width')
    validateMaximum(operation.maxHeight, 'Maximum height')
    if (typeof operation.allowEnlargement !== 'boolean') throw new Error('Choose whether to allow image enlargement.')
  }
}

function validateMaximum(value: number, label: string) {
  if (!Number.isSafeInteger(value) || value < 1 || value > MAX_IMAGE_SIDE) {
    throw new Error(`${label} must be a whole number from 1 to ${MAX_IMAGE_SIDE} pixels.`)
  }
}

export function orientedDimensions(probe: ImageProbe) {
  return probe.orientation >= 5
    ? { width: probe.height, height: probe.width }
    : { width: probe.width, height: probe.height }
}

export function fitDimensions(width: number, height: number, maxWidth: number, maxHeight: number, allowEnlargement = false) {
  assertImageDimensions(width, height, 'Source image')
  validateMaximum(maxWidth, 'Maximum width')
  validateMaximum(maxHeight, 'Maximum height')
  const scale = Math.min(maxWidth / width, maxHeight / height, allowEnlargement ? Infinity : 1)
  const target = { width: Math.max(1, Math.floor(width * scale)), height: Math.max(1, Math.floor(height * scale)) }
  assertImageDimensions(target.width, target.height, 'Output image')
  return target
}

export function imageProcessingCapabilityError(): string {
  if (typeof globalThis.createImageBitmap !== 'function'
    || typeof globalThis.OffscreenCanvas !== 'function'
    || typeof OffscreenCanvas.prototype.convertToBlob !== 'function') {
    return 'Image tools require createImageBitmap, OffscreenCanvas, and convertToBlob in a dedicated worker. Use a current browser; there is no upload or main-thread fallback.'
  }
  return ''
}

function verifyDecoded(bitmap: ImageBitmap, expected: { width: number; height: number }) {
  assertImageDimensions(bitmap.width, bitmap.height, 'Decoded image')
  if (bitmap.width !== expected.width || bitmap.height !== expected.height) {
    throw new Error('The decoded dimensions do not match the validated image header and orientation. Choose another image or use a current browser.')
  }
}

export async function verifyEncodedImage(
  blob: Blob, format: ImageFormat, expected: { width: number; height: number }, maxBytes = MAX_ENCODED_IMAGE_BYTES,
): Promise<void> {
  if (!(blob instanceof Blob) || !blob.size || blob.size > maxBytes) {
    throw new Error(`The encoded image is empty or exceeds the ${maxBytes === MAX_ENCODED_IMAGE_BYTES ? '32 MiB output' : '8 MiB thumbnail'} limit. Use smaller dimensions or lower JPEG / WebP quality.`)
  }
  if (blob.type !== IMAGE_MIME_TYPES[format]) {
    throw new Error(`This browser did not encode ${format.toUpperCase()}. Its fallback was rejected, not relabelled. Choose another output format in a current browser.`)
  }
  const encoded = probeImage(new Uint8Array(await blob.arrayBuffer()))
  if (encoded.format !== format || encoded.width !== expected.width || encoded.height !== expected.height || encoded.orientation !== 1) {
    throw new Error('The encoded bytes do not match the requested format or dimensions. No fallback file was kept. Try another output format in a current browser.')
  }
}

async function decode(blob: Blob): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(blob, { imageOrientation: 'from-image', colorSpaceConversion: 'default' })
  } catch {
    throw new Error('This browser could not decode the validated image. Choose a valid static PNG, JPEG, or WebP and try again in a current browser.')
  }
}

async function encode(canvas: OffscreenCanvas, format: ImageFormat, quality: number): Promise<Blob> {
  try {
    return await canvas.convertToBlob({ type: IMAGE_MIME_TYPES[format], ...(format === 'png' ? {} : { quality: quality / 100 }) })
  } catch {
    throw new Error(`The browser could not encode ${format.toUpperCase()}. Try smaller dimensions or another output format in a current browser.`)
  }
}

export async function processImage(operation: ImageOperation, onStage: (stage: ImageStage) => void): Promise<ImageResult> {
  validateImageOperation(operation)
  onStage('probing')
  let bytes: Uint8Array<ArrayBuffer>
  try {
    bytes = new Uint8Array(await operation.file.arrayBuffer())
  } catch {
    throw new Error('Unable to read this image. Select the file again; it may have changed or access may have been lost.')
  }
  if (bytes.byteLength !== operation.file.size || bytes.byteLength > MAX_FILE_BYTES) {
    throw new Error('The image bytes do not match the selected file or exceed 16 MiB. Select a smaller file again.')
  }
  const probe = probeImage(bytes)
  const sourceSize = orientedDimensions(probe)
  assertImageDimensions(sourceSize.width, sourceSize.height, 'Oriented source image')
  const target = operation.tool === 'image-resize'
    ? fitDimensions(sourceSize.width, sourceSize.height, operation.maxWidth, operation.maxHeight, operation.allowEnlargement)
    : sourceSize
  assertImageDimensions(target.width, target.height, 'Output image')
  const format = operation.format === 'source' ? probe.format : operation.format
  const capabilityError = imageProcessingCapabilityError()
  if (capabilityError) throw new Error(capabilityError)

  let bitmap: ImageBitmap | null = null
  let canvas: OffscreenCanvas | null = null
  let thumbnail: OffscreenCanvas | null = null
  try {
    onStage('decoding')
    bitmap = await decode(new Blob([bytes], { type: IMAGE_MIME_TYPES[probe.format] }))
    verifyDecoded(bitmap, sourceSize)
    onStage('drawing')
    canvas = new OffscreenCanvas(target.width, target.height)
    const context = canvas.getContext('2d', { alpha: format !== 'jpeg', colorSpace: 'srgb' })
    if (!context) throw new Error('The worker could not create a 2D image canvas. Try smaller dimensions in a current browser.')
    if (format === 'jpeg') {
      context.fillStyle = '#ffffff'
      context.fillRect(0, 0, target.width, target.height)
    }
    context.imageSmoothingEnabled = true
    context.imageSmoothingQuality = 'high'
    context.drawImage(bitmap, 0, 0, target.width, target.height)
    bitmap.close()
    bitmap = null

    onStage('encoding')
    const blob = await encode(canvas, format, operation.quality)
    await verifyEncodedImage(blob, format, target)
    canvas.width = 0
    canvas.height = 0
    canvas = null

    onStage('thumbnail')
    const previewSize = fitDimensions(target.width, target.height, IMAGE_PREVIEW_SIDE, IMAGE_PREVIEW_SIDE)
    let previewBlob: Blob
    if (format === 'png' && target.width === previewSize.width && target.height === previewSize.height) {
      previewBlob = blob
    } else {
      bitmap = await decode(blob)
      verifyDecoded(bitmap, target)
      thumbnail = new OffscreenCanvas(previewSize.width, previewSize.height)
      const previewContext = thumbnail.getContext('2d', { alpha: true, colorSpace: 'srgb' })
      if (!previewContext) throw new Error('The worker could not create a bounded thumbnail. Try smaller dimensions in a current browser.')
      previewContext.drawImage(bitmap, 0, 0, previewSize.width, previewSize.height)
      bitmap.close()
      bitmap = null
      previewBlob = await encode(thumbnail, 'png', 100)
    }
    await verifyEncodedImage(previewBlob, 'png', previewSize, MAX_IMAGE_PREVIEW_BYTES)
    return {
      source: { format: probe.format, ...sourceSize, bytes: bytes.byteLength, orientation: probe.orientation },
      output: { format, ...target, bytes: blob.size },
      blob,
      preview: { blob: previewBlob, ...previewSize },
    }
  } finally {
    bitmap?.close()
    if (canvas) { canvas.width = 0; canvas.height = 0 }
    if (thumbnail) { thumbnail.width = 0; thumbnail.height = 0 }
  }
}
