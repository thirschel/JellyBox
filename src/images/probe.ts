import { imageSize } from 'image-size'

export type ImageFormat = 'png' | 'jpeg' | 'webp'

export const IMAGE_MIME_TYPES = { png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp' } as const
export const MAX_IMAGE_PIXELS = 16_000_000
export const MAX_IMAGE_SIDE = 8192
export const MAX_ENCODED_IMAGE_BYTES = 32 * 1024 * 1024
export const IMAGE_PREVIEW_SIDE = 1024

export interface ImageProbe {
  format: ImageFormat
  /** Raw coded dimensions, before EXIF orientation. */
  width: number
  height: number
  orientation: number
}

type Dimensions = Pick<ImageProbe, 'width' | 'height'>

export function assertImageDimensions(width: number, height: number, label = 'Image'): void {
  const name = label.slice(0, 80) || 'Image'
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0) {
    throw new Error(`${name} dimensions must be positive, safe whole numbers. Select a valid image or enter valid dimensions.`)
  }
  if (width > MAX_IMAGE_SIDE || height > MAX_IMAGE_SIDE) {
    throw new Error(`${name} exceeds 8192 pixels per side. Resize the image to at most 8192 × 8192 and 16,000,000 pixels.`)
  }
  if (width * height > MAX_IMAGE_PIXELS) {
    throw new Error(`${name} exceeds 16,000,000 pixels. Reduce the width or height before trying again.`)
  }
}

function invalid(format: string, reason: string): never {
  throw new Error(`Invalid ${format}: ${reason}. Re-export the image and try again.`)
}

function animated(format: string): never {
  throw new Error(`Animated ${format} is not supported. Export a single static PNG, JPEG, or WebP frame.`)
}

function unsupportedMetadata(format: string): never {
  throw new Error(`${format} orientation metadata is not supported in this version. Remove the EXIF/XMP metadata or re-export as JPEG with EXIF orientation.`)
}

function hasText(bytes: Uint8Array, offset: number, text: string): boolean {
  if (offset + text.length > bytes.length) return false
  for (let index = 0; index < text.length; index += 1) {
    if (bytes[offset + index] !== text.charCodeAt(index)) return false
  }
  return true
}

function dataView(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
}

function tag(view: DataView, offset: number): string {
  return String.fromCharCode(
    view.getUint8(offset), view.getUint8(offset + 1), view.getUint8(offset + 2), view.getUint8(offset + 3),
  )
}

function readSize(bytes: Uint8Array, format: string): ReturnType<typeof imageSize> {
  try {
    return imageSize(bytes)
  } catch {
    return invalid(format, 'the dimension or EXIF header is malformed or truncated')
  }
}

function orientation(value: number | undefined, format: string): number {
  if (value === undefined) return 1
  if (!Number.isInteger(value) || value < 1 || value > 8) {
    return invalid(format, 'EXIF orientation must be between 1 and 8')
  }
  return value
}

function assertExifStructure(bytes: Uint8Array, format: string): void {
  const littleEndian = hasText(bytes, 0, 'II')
  if (bytes.length < 14 || (!littleEndian && !hasText(bytes, 0, 'MM'))) {
    invalid(format, 'malformed EXIF TIFF header')
  }
  const view = dataView(bytes)
  const offset = view.getUint32(4, littleEndian)
  if (view.getUint16(2, littleEndian) !== 42 || offset < 8 || offset > bytes.length - 6) {
    invalid(format, 'malformed EXIF directory offset')
  }
  const entries = view.getUint16(offset, littleEndian)
  if (offset + 2 + entries * 12 + 4 > bytes.length) {
    invalid(format, 'truncated EXIF directory')
  }
}

function probePng(bytes: Uint8Array): ImageProbe {
  const view = dataView(bytes)
  let offset = 8
  let size: Dimensions | undefined
  let exifChunk: Uint8Array | undefined
  let seenIdat = false
  let endedIdat = false
  let seenIend = false
  let seenPalette = false
  let colorType = 0

  while (offset < bytes.length) {
    if (bytes.length - offset < 8) invalid('PNG', 'truncated chunk header')
    const length = view.getUint32(offset)
    const type = tag(view, offset + 4)
    if (type === 'acTL' || type === 'fcTL' || type === 'fdAT') animated('PNG (APNG)')
    if (seenIend) invalid('PNG', 'data after IEND is not supported')
    if (length > 0x7fffffff || length > bytes.length - offset - 12) {
      invalid('PNG', 'a chunk length exceeds the available bytes')
    }
    if (!/^[A-Za-z]{2}[A-Z][A-Za-z]$/.test(type)) invalid('PNG', 'malformed chunk type')
    if (offset === 8 && type !== 'IHDR') invalid('PNG', 'IHDR must be the first chunk')
    const start = offset + 8
    const end = start + length + 4
    if (seenIdat && type !== 'IDAT') endedIdat = true

    if (type === 'IHDR') {
      if (size) invalid('PNG', 'duplicate IHDR dimension headers')
      if (length !== 13) invalid('PNG', 'IHDR must contain exactly 13 bytes')
      const depth = view.getUint8(start + 8)
      colorType = view.getUint8(start + 9)
      const validDepth = colorType === 0
        ? [1, 2, 4, 8, 16].includes(depth)
        : colorType === 3
          ? [1, 2, 4, 8].includes(depth)
          : [2, 4, 6].includes(colorType) && [8, 16].includes(depth)
      if (!validDepth || view.getUint8(start + 10) !== 0 || view.getUint8(start + 11) !== 0 || view.getUint8(start + 12) > 1) {
        invalid('PNG', 'unsupported or malformed IHDR fields')
      }
      size = readSize(bytes.subarray(0, end), 'PNG')
      assertImageDimensions(size.width, size.height, 'Source PNG')
    } else if (type === 'PLTE') {
      if (seenPalette || seenIdat || length === 0 || length > 768 || length % 3 !== 0) {
        invalid('PNG', 'malformed or misplaced palette')
      }
      seenPalette = true
    } else if (type === 'IDAT') {
      if (endedIdat) invalid('PNG', 'IDAT chunks must be consecutive')
      if (colorType === 3 && !seenPalette) invalid('PNG', 'indexed images require a palette before IDAT')
      seenIdat = true
    } else if (type === 'IEND') {
      if (length !== 0 || !seenIdat) invalid('PNG', 'IEND must be empty and follow image data')
      seenIend = true
    } else if (type === 'eXIf') {
      if (seenIdat) {
        throw new Error('PNG EXIF metadata must precede image data (IDAT). Choose another image or re-export as JPEG.')
      }
      if (exifChunk) invalid('PNG', 'duplicate EXIF metadata')
      assertExifStructure(bytes.subarray(start, start + length), 'PNG')
      exifChunk = bytes.subarray(offset, end)
    } else if (type === 'iTXt' || type === 'tEXt' || type === 'zTXt') {
      const payload = bytes.subarray(start, start + length)
      if (['XML:com.adobe.xmp', 'Raw profile type exif', 'Raw profile type xmp'].some((keyword) => hasText(payload, 0, `${keyword}\0`))) {
        unsupportedMetadata('PNG XMP/raw-profile')
      }
    } else if (/^[A-Z]/.test(type)) {
      invalid('PNG', 'unsupported critical chunk')
    }
    offset = end
  }

  if (!size || !seenIend) invalid('PNG', 'missing IHDR, image data, or IEND')
  let exifOrientation = 1
  if (exifChunk) {
    // Only pass the validated IHDR and pre-IDAT EXIF to the metadata probe.
    const header = new Uint8Array(33 + exifChunk.length)
    header.set(bytes.subarray(0, 33))
    header.set(exifChunk, 33)
    exifOrientation = orientation(readSize(header, 'PNG EXIF').orientation, 'PNG')
  }
  return { format: 'png', width: size.width, height: size.height, orientation: exifOrientation }
}

function probeWebpRaster(bytes: Uint8Array, start: number, length: number, type: string): Dimensions {
  const headerLength = type === 'VP8 ' ? 10 : 5
  if (length < headerLength) invalid('WebP', 'truncated raster header')
  const view = dataView(bytes)
  if (type === 'VP8 ') {
    if ((view.getUint8(start) & 1) !== 0 || !hasText(bytes, start + 3, '\x9d\x01\x2a')) {
      invalid('WebP', 'malformed VP8 key-frame header')
    }
    if ((view.getUint16(start + 6, true) & 0xc000) !== 0 || (view.getUint16(start + 8, true) & 0xc000) !== 0) {
      invalid('WebP', 'scaled VP8 dimension headers are not supported')
    }
  } else if (view.getUint8(start) !== 0x2f || (view.getUint8(start + 4) & 0xe0) !== 0) {
    invalid('WebP', 'malformed VP8L signature or version')
  }

  // VP8X can conceal a much larger coded raster. Probe each actual payload separately.
  const header = new Uint8Array(20 + headerLength + headerLength % 2)
  header.set([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50])
  const headerView = dataView(header)
  headerView.setUint32(4, header.length - 8, true)
  for (let index = 0; index < 4; index += 1) header[12 + index] = type.charCodeAt(index)
  headerView.setUint32(16, headerLength, true)
  header.set(bytes.subarray(start, start + headerLength), 20)
  const size = readSize(header, 'WebP raster')
  assertImageDimensions(size.width, size.height, 'Source WebP raster')
  return size
}

function probeWebp(bytes: Uint8Array): ImageProbe {
  const view = dataView(bytes)
  if (view.getUint32(4, true) < 4 || view.getUint32(4, true) !== bytes.length - 8) {
    invalid('WebP', 'RIFF length does not match the complete file')
  }
  let offset = 12
  let canvas: Dimensions | undefined
  let raster: Dimensions | undefined

  while (offset < bytes.length) {
    if (bytes.length - offset < 4) invalid('WebP', 'truncated chunk header')
    const type = tag(view, offset)
    if (type === 'ANIM' || type === 'ANMF') animated('WebP')
    if (type === 'EXIF' || type === 'XMP ') unsupportedMetadata('WebP EXIF/XMP')
    if (bytes.length - offset < 8) invalid('WebP', 'truncated chunk length')
    const length = view.getUint32(offset + 4, true)
    const start = offset + 8
    if (type === 'VP8X' && length > 0 && start < bytes.length) {
      const flags = view.getUint8(start)
      if ((flags & 0x02) !== 0) animated('WebP')
      if ((flags & 0x0c) !== 0) unsupportedMetadata('WebP EXIF/XMP')
    }
    if (length > bytes.length - start || length + length % 2 > bytes.length - start) {
      invalid('WebP', 'a chunk length or its padding exceeds the available bytes')
    }
    const end = start + length
    if (length % 2 !== 0 && view.getUint8(end) !== 0) invalid('WebP', 'chunk padding must be zero')

    if (type === 'VP8X') {
      if (canvas) invalid('WebP', 'duplicate VP8X dimension headers')
      if (offset !== 12 || length !== 10) invalid('WebP', 'VP8X must be the first chunk and contain exactly 10 bytes')
      if ((view.getUint8(start) & 0xc1) !== 0 || view.getUint8(start + 1) !== 0 || view.getUint8(start + 2) !== 0 || view.getUint8(start + 3) !== 0) {
        invalid('WebP', 'reserved VP8X fields must be zero')
      }
      canvas = readSize(bytes.subarray(0, end), 'WebP canvas')
      assertImageDimensions(canvas.width, canvas.height, 'Source WebP canvas')
    } else if (type === 'VP8 ' || type === 'VP8L') {
      if (raster) invalid('WebP', 'duplicate raster payloads are not supported')
      raster = probeWebpRaster(bytes, start, length, type)
    }
    offset = end + length % 2
  }

  if (!raster) invalid('WebP', 'missing VP8 or VP8L raster payload')
  if (canvas && (canvas.width !== raster.width || canvas.height !== raster.height)) {
    invalid('WebP', 'VP8X canvas dimensions conflict with the coded raster dimensions')
  }
  return { format: 'webp', width: raster.width, height: raster.height, orientation: 1 }
}

function isJpegSof(marker: number): boolean {
  return marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc
}

function probeJpeg(bytes: Uint8Array): ImageProbe {
  const view = dataView(bytes)
  let offset = 2
  let inScan = false
  let seenScan = false
  let seenEoi = false
  let size: Dimensions | undefined
  let frameHeader: Uint8Array | undefined
  let frameComponents = 0
  let exifSegment: Uint8Array | undefined

  while (offset < bytes.length) {
    if (inScan) {
      while (offset < bytes.length && bytes[offset] !== 0xff) offset += 1
    } else if (bytes[offset] !== 0xff) {
      invalid('JPEG', 'expected a segment marker before scan data')
    }
    let markerOffset = offset + 1
    while (markerOffset < bytes.length && bytes[markerOffset] === 0xff) markerOffset += 1
    if (markerOffset >= bytes.length) invalid('JPEG', 'truncated marker or scan data')
    const marker = view.getUint8(markerOffset)
    offset = markerOffset + 1
    const restart = marker >= 0xd0 && marker <= 0xd7
    if (inScan && (marker === 0 || restart || marker === 0x01)) continue
    inScan = false
    if (marker === 0xdc) {
      throw new Error('JPEG zero-height/DNL images are not supported. Re-export with fixed, positive dimensions.')
    }
    if (marker === 0xd9) {
      if (!size || !seenScan) invalid('JPEG', 'EOI must follow a frame and scan')
      if (offset !== bytes.length) invalid('JPEG', 'trailing data or multiple images after EOI are not supported')
      seenEoi = true
      break
    }
    if (marker === 0xd8 || restart || marker === 0) invalid('JPEG', 'unexpected standalone marker')
    if (marker === 0x01) continue
    if (marker < 0xc0) invalid('JPEG', 'unsupported or malformed segment marker')
    if (bytes.length - offset < 2) invalid('JPEG', 'truncated segment length')
    const length = view.getUint16(offset)
    if (length < 2 || length > bytes.length - offset) invalid('JPEG', 'malformed or truncated segment length')
    const start = offset + 2
    const end = offset + length

    if (isJpegSof(marker)) {
      if (size) invalid('JPEG', 'multiple frame (SOF) dimension headers are not supported')
      if (marker !== 0xc0 && marker !== 0xc1 && marker !== 0xc2) {
        invalid('JPEG', 'only baseline, extended sequential, and progressive frames are supported')
      }
      if (length < 8) invalid('JPEG', 'truncated SOF dimension header')
      frameComponents = view.getUint8(start + 5)
      if (frameComponents === 0 || length !== 8 + 3 * frameComponents) invalid('JPEG', 'malformed SOF component length')
      const precision = view.getUint8(start)
      if (precision !== 8 && (marker === 0xc0 || precision !== 12)) invalid('JPEG', 'unsupported SOF sample precision')
      frameHeader = new Uint8Array(4 + length)
      frameHeader.set([0xff, 0xd8, 0xff, marker])
      frameHeader.set(bytes.subarray(offset, end), 4)
      size = readSize(frameHeader, 'JPEG')
      if (size.height === 0) {
        throw new Error('JPEG zero-height/DNL images are not supported. Re-export with fixed, positive dimensions.')
      }
      assertImageDimensions(size.width, size.height, 'Source JPEG')
    } else if (marker === 0xe1 && hasText(bytes.subarray(start, end), 0, 'Exif')) {
      if (exifSegment) invalid('JPEG', 'duplicate EXIF metadata')
      if (!hasText(bytes.subarray(start, end), 0, 'Exif\0\0')) invalid('JPEG', 'malformed EXIF signature')
      assertExifStructure(bytes.subarray(start + 6, end), 'JPEG')
      exifSegment = bytes.subarray(markerOffset - 1, end)
    } else if (marker === 0xda) {
      if (!size) invalid('JPEG', 'scan data precedes the SOF dimensions')
      if (length < 6) invalid('JPEG', 'truncated SOS header')
      const components = view.getUint8(start)
      if (components === 0 || components > 4 || components > frameComponents || length !== 6 + 2 * components) {
        invalid('JPEG', 'malformed SOS component length')
      }
      inScan = true
      seenScan = true
    }
    offset = end
  }

  if (!size || !frameHeader || !seenEoi) invalid('JPEG', 'missing frame, scan, or final EOI marker')
  let exifOrientation = 1
  if (exifSegment) {
    // Keep EXIF adjacent to the frame for the library, including APP1 found after SOF.
    const header = new Uint8Array(exifSegment.length + frameHeader.length)
    header.set([0xff, 0xd8])
    header.set(exifSegment, 2)
    header.set(frameHeader.subarray(2), 2 + exifSegment.length)
    exifOrientation = orientation(readSize(header, 'JPEG EXIF').orientation, 'JPEG')
  }
  return { format: 'jpeg', width: size.width, height: size.height, orientation: exifOrientation }
}

/** Predecode container/resource gate only; CRCs and compressed image data still need decoder validation. */
export function probeImage(bytes: Uint8Array): ImageProbe {
  if (hasText(bytes, 0, '\x89PNG\r\n\x1a\n')) return probePng(bytes)
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return probeJpeg(bytes)
  if (hasText(bytes, 0, 'RIFF') && hasText(bytes, 8, 'WEBP')) return probeWebp(bytes)
  throw new Error('Unsupported or unrecognized image format. Use a static PNG, JPEG, or WebP. SVG, GIF, AVIF, and HEIC are not supported.')
}
