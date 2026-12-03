import { afterEach, describe, expect, it, vi } from 'vitest'
import { assertImageDimensions, probeImage } from './probe'

afterEach(() => vi.unstubAllGlobals())

function text(value: string): Uint8Array {
  return Uint8Array.from(value, (character) => character.charCodeAt(0))
}

function join(...parts: Uint8Array[]): Uint8Array {
  const result = new Uint8Array(parts.reduce((length, part) => length + part.length, 0))
  let offset = 0
  for (const part of parts) {
    result.set(part, offset)
    offset += part.length
  }
  return result
}

function view(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
}

function pngChunk(type: string, payload: Uint8Array = new Uint8Array()): Uint8Array {
  const result = new Uint8Array(12 + payload.length)
  view(result).setUint32(0, payload.length)
  result.set(text(type), 4)
  result.set(payload, 8)
  return result
}

const pngSignature = text('\x89PNG\r\n\x1a\n')
const pngData = pngChunk('IDAT', Uint8Array.of(0))
const pngEnd = pngChunk('IEND')

function pngHeader(width = 320, height = 180): Uint8Array {
  const payload = new Uint8Array(13)
  view(payload).setUint32(0, width)
  view(payload).setUint32(4, height)
  payload.set([8, 6, 0, 0, 0], 8)
  return pngChunk('IHDR', payload)
}

function png(width = 320, height = 180, ...extra: Uint8Array[]): Uint8Array {
  return join(pngSignature, pngHeader(width, height), ...extra, pngData, pngEnd)
}

function exif(value: number | readonly number[] | null = 6, littleEndian = true, long = false, offset = 8): Uint8Array {
  const values = value === null ? [] : typeof value === 'number' ? [value] : value
  const result = new Uint8Array(offset + 2 + values.length * 12 + 4)
  result.set(text(littleEndian ? 'II' : 'MM'))
  const data = view(result)
  data.setUint16(2, 42, littleEndian)
  data.setUint32(4, offset, littleEndian)
  data.setUint16(offset, values.length, littleEndian)
  for (const [index, orientation] of values.entries()) {
    const entry = offset + 2 + index * 12
    data.setUint16(entry, 0x0112, littleEndian)
    data.setUint16(entry + 2, long ? 4 : 3, littleEndian)
    data.setUint32(entry + 4, 1, littleEndian)
    if (long) data.setUint32(entry + 8, orientation, littleEndian)
    else data.setUint16(entry + 8, orientation, littleEndian)
  }
  return result
}

function jpegSegment(marker: number, payload: Uint8Array): Uint8Array {
  const result = new Uint8Array(4 + payload.length)
  result.set([0xff, marker])
  view(result).setUint16(2, payload.length + 2)
  result.set(payload, 4)
  return result
}

const jpegStart = Uint8Array.of(0xff, 0xd8)
const jpegEnd = Uint8Array.of(0xff, 0xd9)
const jpegEntropy = Uint8Array.of(0x11, 0xff, 0x00, 0x22, 0xff, 0xd0, 0x33)
const jpegScan = jpegSegment(0xda, Uint8Array.of(3, 1, 0, 2, 0x11, 3, 0x11, 0, 63, 0))

function jpegFrame(width = 320, height = 180, marker = 0xc0): Uint8Array {
  const payload = new Uint8Array(15)
  payload[0] = 8
  view(payload).setUint16(1, height)
  view(payload).setUint16(3, width)
  payload.set([3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1], 5)
  return jpegSegment(marker, payload)
}

function jpegExif(payload = exif()): Uint8Array {
  return jpegSegment(0xe1, join(text('Exif\0\0'), payload))
}

function jpeg(width = 320, height = 180, ...extra: Uint8Array[]): Uint8Array {
  return join(jpegStart, ...extra, jpegFrame(width, height), jpegScan, jpegEntropy, jpegEnd)
}

function webpChunk(type: string, payload: Uint8Array): Uint8Array {
  const result = new Uint8Array(8 + payload.length + payload.length % 2)
  result.set(text(type))
  view(result).setUint32(4, payload.length, true)
  result.set(payload, 8)
  return result
}

function riff(...chunks: Uint8Array[]): Uint8Array {
  const result = join(text('RIFF'), new Uint8Array(4), text('WEBP'), ...chunks)
  view(result).setUint32(4, result.length - 8, true)
  return result
}

function vp8(width = 320, height = 180): Uint8Array {
  const payload = Uint8Array.of(0x10, 0, 0, 0x9d, 0x01, 0x2a, 0, 0, 0, 0)
  view(payload).setUint16(6, width, true)
  view(payload).setUint16(8, height, true)
  return webpChunk('VP8 ', payload)
}

function vp8l(width = 320, height = 180): Uint8Array {
  const payload = new Uint8Array(5)
  payload[0] = 0x2f
  view(payload).setUint32(1, (width - 1) | ((height - 1) << 14), true)
  return webpChunk('VP8L', payload)
}

function vp8x(width = 320, height = 180, flags = 0): Uint8Array {
  const payload = new Uint8Array(10)
  payload[0] = flags
  for (let index = 0; index < 3; index += 1) {
    payload[4 + index] = ((width - 1) >>> (8 * index)) & 0xff
    payload[7 + index] = ((height - 1) >>> (8 * index)) & 0xff
  }
  return webpChunk('VP8X', payload)
}

describe('image dimension resource gate', () => {
  it.each([[1, 1], [8192, 1], [1, 8192], [4000, 4000]])('accepts inclusive safe dimensions %s × %s', (width, height) => {
    expect(() => assertImageDimensions(width, height)).not.toThrow()
  })

  it.each([0, -1, 0.5, NaN, Infinity, -Infinity, Number.MAX_SAFE_INTEGER + 1])('rejects invalid dimension %s on either axis', (value) => {
    expect(() => assertImageDimensions(value, 1, 'Target')).toThrow('Target dimensions must be positive, safe whole numbers')
    expect(() => assertImageDimensions(1, value)).toThrow('positive, safe whole numbers')
  })

  it.each([[8193, 1], [1, 8193]])('rejects an oversized side %s × %s', (width, height) => {
    expect(() => assertImageDimensions(width, height, 'Decoded image')).toThrow('Decoded image exceeds 8192 pixels per side')
  })

  it.each([[4001, 4000], [8192, 8192]])('rejects excessive pixel area %s × %s', (width, height) => {
    expect(() => assertImageDimensions(width, height)).toThrow('16,000,000 pixels')
  })

  it('keeps actionable errors bounded even with an oversized caller label', () => {
    try {
      assertImageDimensions(0, 1, 'x'.repeat(10_000))
      expect.fail('Expected a dimension error')
    } catch (error) {
      expect(error).toBeInstanceOf(Error)
      expect((error as Error).message.length).toBeLessThan(256)
    }
  })
})

describe('signature-only image dispatch', () => {
  it.each([
    ['PNG', png(), { format: 'png', width: 320, height: 180, orientation: 1 }],
    ['JPEG', jpeg(), { format: 'jpeg', width: 320, height: 180, orientation: 1 }],
    ['lossy WebP', riff(vp8()), { format: 'webp', width: 320, height: 180, orientation: 1 }],
    ['lossless WebP', riff(vp8l()), { format: 'webp', width: 320, height: 180, orientation: 1 }],
  ])('probes a static %s container without needing a filename or MIME', (_name, bytes, expected) => {
    expect(probeImage(bytes as Uint8Array)).toEqual(expected)
  })

  it.each([
    ['SVG', text('<svg xmlns="http://www.w3.org/2000/svg"><image href="photo.png"/></svg>')],
    ['GIF', text('GIF89a')],
    ['AVIF', join(Uint8Array.of(0, 0, 0, 24), text('ftypavif'))],
    ['HEIC', join(Uint8Array.of(0, 0, 0, 24), text('ftypheic'))],
    ['renamed text', text('picture.jpg image/png')],
    ['another RIFF format', riff(vp8()).map((byte, index) => index === 8 ? 0x41 : byte)],
    ['empty file', new Uint8Array()],
  ])('explicitly rejects unsupported %s bytes', (_name, bytes) => {
    expect(() => probeImage(bytes)).toThrow('Use a static PNG, JPEG, or WebP')
    expect(() => probeImage(bytes)).toThrow('SVG, GIF, AVIF, and HEIC are not supported')
  })

  it.each([['PNG', png()], ['JPEG', jpeg()], ['WebP', riff(vp8l())]] as const)('rejects every truncated prefix of %s', (_format, bytes) => {
    for (let length = 0; length < bytes.length; length += 1) {
      expect(() => probeImage(bytes.subarray(0, length)), `prefix ${length}`).toThrow(Error)
    }
  })

  it.each([png(), jpeg(), riff(vp8l())])('respects Uint8Array offsets and lengths', (bytes) => {
    const padded = join(text('ignored'), bytes, text('also ignored'))
    expect(probeImage(padded.subarray(7, 7 + bytes.length))).toEqual(probeImage(bytes))
  })
})

describe('PNG container gate', () => {
  it.each([1, 2, 3, 4, 5, 6, 7, 8])('preserves pre-IDAT eXIf orientation %s in either byte order', (value) => {
    for (const littleEndian of [true, false]) {
      const metadata = pngChunk('eXIf', exif(value, littleEndian))
      expect(probeImage(png(320, 180, metadata))).toEqual({ format: 'png', width: 320, height: 180, orientation: value })
    }
  })

  it.each([2, 3, 4, 6])('rejects late eXIf orientation %s after image data has begun', (value) => {
    for (const littleEndian of [true, false]) {
      const metadata = pngChunk('eXIf', exif(value, littleEndian))
      for (const firstData of [pngData, pngChunk('IDAT')]) {
        const bytes = join(pngSignature, pngHeader(), firstData, metadata, pngEnd)
        expect(() => probeImage(bytes)).toThrow('PNG EXIF metadata must precede image data (IDAT). Choose another image or re-export as JPEG.')
      }
    }
  })

  it('defaults to orientation 1 when EXIF contains no orientation entry', () => {
    expect(probeImage(png(320, 180, pngChunk('eXIf', exif(null))))).toMatchObject({ orientation: 1 })
  })

  it.each(['acTL', 'fcTL', 'fdAT'])('explicitly rejects early, late, trailing, and truncated %s animation chunks', (type) => {
    const animation = pngChunk(type)
    const truncated = join(Uint8Array.of(0, 0, 1, 0), text(type))
    for (const bytes of [
      png(320, 180, animation),
      join(pngSignature, pngHeader(), pngData, animation, pngEnd),
      join(png(), animation),
      join(pngSignature, pngHeader(), pngData, truncated),
    ]) {
      expect(() => probeImage(bytes)).toThrow('Animated PNG (APNG) is not supported')
    }
  })

  it('does not mistake strings inside chunk payloads for animation chunks', () => {
    const bytes = join(pngSignature, pngHeader(), pngChunk('IDAT', text('acTLfcTLfdAT')), pngEnd)
    expect(probeImage(bytes)).toMatchObject({ format: 'png' })
  })

  it.each([
    [0, 1, 'positive'],
    [1, 0, 'positive'],
    [8193, 1, '8192'],
    [1, 8193, '8192'],
    [4001, 4000, '16,000,000'],
  ] as const)('gates actual IHDR dimensions %s × %s', (width, height, message) => {
    expect(() => probeImage(png(width, height))).toThrow(message)
  })

  it.each([
    ['missing first IHDR', join(pngSignature, pngData, pngEnd)],
    ['duplicate matching IHDR', png(320, 180, pngHeader())],
    ['conflicting IHDR', png(320, 180, pngHeader(8193, 1))],
    ['short IHDR', join(pngSignature, pngChunk('IHDR', new Uint8Array(12)), pngData, pngEnd)],
    ['long IHDR', join(pngSignature, pngChunk('IHDR', new Uint8Array(14)), pngData, pngEnd)],
    ['missing IEND', join(pngSignature, pngHeader(), pngData)],
    ['missing IDAT', join(pngSignature, pngHeader(), pngEnd)],
    ['nonempty IEND', join(pngSignature, pngHeader(), pngData, pngChunk('IEND', Uint8Array.of(0)))],
    ['trailing bytes', join(png(), Uint8Array.of(0))],
    ['nonconsecutive IDAT', join(pngSignature, pngHeader(), pngData, pngChunk('tEXt'), pngData, pngEnd)],
    ['unknown critical chunk', png(320, 180, pngChunk('ABCD'))],
    ['invalid chunk type', png(320, 180, pngChunk('ab1d'))],
  ])('rejects %s', (_name, bytes) => {
    expect(() => probeImage(bytes)).toThrow(/Invalid PNG/)
  })

  it('rejects hostile chunk lengths without allocating from them', () => {
    const bytes = png(320, 180, pngChunk('tEXt'))
    view(bytes).setUint32(33, 0xffffffff)
    expect(() => probeImage(bytes)).toThrow('chunk length exceeds the available bytes')
  })

  it.each([8, 9, 10, 11, 12])('rejects an invalid IHDR field at payload offset %s', (offset) => {
    const bytes = png()
    bytes[16 + offset] = 99
    expect(() => probeImage(bytes)).toThrow('IHDR fields')
  })

  it('rejects duplicate or malformed EXIF and invalid supported orientation values', () => {
    const metadata = pngChunk('eXIf', exif())
    expect(() => probeImage(png(320, 180, metadata, metadata))).toThrow('duplicate EXIF')
    expect(() => probeImage(png(320, 180, pngChunk('eXIf', text('invalid TIFF'))))).toThrow('EXIF')
    expect(() => probeImage(png(320, 180, pngChunk('eXIf', exif(9))))).toThrow('orientation must be between 1 and 8')
  })

  it.each([
    ['iTXt', 'XML:com.adobe.xmp'],
    ['tEXt', 'Raw profile type exif'],
    ['zTXt', 'Raw profile type xmp'],
  ])('explicitly rejects unsupported %s %s orientation metadata', (type, keyword) => {
    expect(() => probeImage(png(320, 180, pngChunk(type, text(`${keyword}\0metadata`))))).toThrow('orientation metadata is not supported')
    expect(probeImage(png(320, 180, pngChunk(type, text('Comment\0harmless metadata'))))).toMatchObject({ orientation: 1 })
  })
})

describe('WebP RIFF and coded raster gate', () => {
  it.each([vp8, vp8l])('accepts matching extended dimensions with odd-sized ancillary chunks', (raster) => {
    expect(probeImage(riff(vp8x(), webpChunk('ICCP', Uint8Array.of(0)), raster()))).toEqual({
      format: 'webp', width: 320, height: 180, orientation: 1,
    })
  })

  it('accepts static extended lossy alpha', () => {
    expect(probeImage(riff(vp8x(320, 180, 0x10), webpChunk('ALPH', Uint8Array.of(0)), vp8()))).toMatchObject({
      width: 320, height: 180,
    })
  })

  it.each(['ANIM', 'ANMF'])('rejects %s before/after raster data and even a truncated animation chunk', (type) => {
    for (const chunks of [
      [webpChunk(type, new Uint8Array()), vp8()],
      [vp8(), webpChunk(type, new Uint8Array())],
      [vp8(), text(type)],
    ]) {
      expect(() => probeImage(riff(...chunks))).toThrow('Animated WebP is not supported')
    }
  })

  it('rejects the VP8X animation flag even without ANIM/ANMF or a complete VP8X payload', () => {
    expect(() => probeImage(riff(vp8x(320, 180, 0x02), vp8()))).toThrow('Animated WebP')
    const truncated = join(text('VP8X'), Uint8Array.of(10, 0, 0, 0, 0x02))
    expect(() => probeImage(riff(truncated))).toThrow('Animated WebP')
  })

  it.each([vp8, vp8l])('rejects conflicting canvas/raster dimensions on either axis', (raster) => {
    expect(() => probeImage(riff(vp8x(321, 180), raster()))).toThrow('dimensions conflict')
    expect(() => probeImage(riff(vp8x(320, 181), raster()))).toThrow('dimensions conflict')
    expect(() => probeImage(riff(vp8x(1, 1), raster()))).toThrow('dimensions conflict')
  })

  it.each([vp8, vp8l])('does not let a tiny VP8X conceal an oversized coded raster', (raster) => {
    expect(() => probeImage(riff(vp8x(1, 1), raster(8193, 1)))).toThrow('Source WebP raster exceeds 8192')
    expect(() => probeImage(riff(vp8x(1, 1), raster(4001, 4000)))).toThrow('Source WebP raster exceeds 16,000,000')
    expect(() => probeImage(riff(vp8x(8193, 1), raster(1, 1)))).toThrow('Source WebP canvas exceeds 8192')
  })

  it.each([
    ['zero width', vp8(0, 1), 'positive'],
    ['zero height', vp8(1, 0), 'positive'],
    ['oversized lossless side', vp8l(1, 8193), '8192'],
    ['oversized extended area', vp8x(4001, 4000), '16,000,000'],
  ])('gates %s from the actual header', (_name, chunk, message) => {
    expect(() => probeImage(riff(chunk as Uint8Array))).toThrow(message as string)
  })

  it.each([
    ['duplicate lossy payload', [vp8(), vp8()]],
    ['duplicate mixed payload', [vp8(), vp8l()]],
    ['duplicate VP8X', [vp8x(), vp8x(), vp8()]],
    ['misplaced VP8X', [webpChunk('JUNK', new Uint8Array()), vp8x(), vp8()]],
    ['missing raster', [vp8x()]],
    ['empty RIFF', []],
    ['short VP8X', [webpChunk('VP8X', new Uint8Array(9)), vp8()]],
    ['short VP8', [webpChunk('VP8 ', new Uint8Array(9))]],
    ['short VP8L', [webpChunk('VP8L', new Uint8Array(4))]],
  ] as const)('rejects %s', (_name, chunks) => {
    expect(() => probeImage(riff(...chunks))).toThrow('Invalid WebP')
  })

  it.each([0x01, 0x40, 0x80])('rejects reserved VP8X flag %s', (flags) => {
    expect(() => probeImage(riff(vp8x(320, 180, flags), vp8()))).toThrow('reserved VP8X')
  })

  it.each([1, 2, 3])('rejects a nonzero VP8X reserved byte %s', (offset) => {
    const chunk = vp8x()
    chunk[8 + offset] = 1
    expect(() => probeImage(riff(chunk, vp8()))).toThrow('reserved VP8X')
  })

  it.each(['EXIF', 'XMP '])('explicitly rejects unsupported %s orientation metadata anywhere', (type) => {
    const metadata = webpChunk(type, exif())
    expect(() => probeImage(riff(metadata, vp8()))).toThrow('WebP EXIF/XMP orientation metadata is not supported')
    expect(() => probeImage(riff(vp8(), metadata))).toThrow('WebP EXIF/XMP orientation metadata is not supported')
  })

  it.each([0x04, 0x08])('rejects unsupported VP8X metadata flag %s', (flag) => {
    expect(() => probeImage(riff(vp8x(320, 180, flag), vp8()))).toThrow('orientation metadata is not supported')
  })

  it('checks RIFF lengths against the complete file, including trailing bytes', () => {
    for (const delta of [-1, 1, 0xffffffff]) {
      const bytes = riff(vp8())
      view(bytes).setUint32(4, delta === 0xffffffff ? delta : bytes.length - 8 + delta, true)
      expect(() => probeImage(bytes)).toThrow('RIFF length does not match')
    }
    expect(() => probeImage(join(riff(vp8()), Uint8Array.of(0)))).toThrow('RIFF length does not match')
  })

  it('rejects oversized/truncated chunk lengths and incomplete padding', () => {
    const hostile = vp8()
    view(hostile).setUint32(4, 0xffffffff, true)
    expect(() => probeImage(riff(hostile))).toThrow('chunk length or its padding')
    expect(() => probeImage(riff(vp8(), Uint8Array.of(0)))).toThrow('truncated chunk header')
    const odd = webpChunk('JUNK', Uint8Array.of(0))
    expect(() => probeImage(riff(vp8(), odd.subarray(0, odd.length - 1)))).toThrow('padding')
    odd[odd.length - 1] = 1
    expect(() => probeImage(riff(vp8(), odd))).toThrow('padding must be zero')
  })

  it.each([
    ['VP8 start code', vp8(), 11, 0],
    ['VP8 inter-frame', vp8(), 8, 1],
    ['VP8 dimension scaling', vp8(), 15, 0x40],
    ['VP8L signature', vp8l(), 8, 0],
    ['VP8L version', vp8l(), 12, 0xe0],
  ] as const)('rejects malformed %s', (_name, chunk, offset, value) => {
    const changed = chunk.slice()
    changed[offset] = value
    expect(() => probeImage(riff(changed))).toThrow('Invalid WebP')
  })

  it('ignores apparent animation signatures within actual chunk data', () => {
    expect(probeImage(riff(webpChunk('JUNK', text('ANIMANMF')), vp8()))).toMatchObject({ format: 'webp' })
  })
})

describe('JPEG segment and scan gate', () => {
  it.each([0xc0, 0xc1, 0xc2])('accepts static frame marker %s with leading segments and marker fill', (marker) => {
    const bytes = join(
      jpegStart, Uint8Array.of(0xff), jpegSegment(0xe0, text('JFIF\0metadata')), jpegFrame(320, 180, marker),
      jpegScan, jpegEntropy, jpegEnd,
    )
    expect(probeImage(bytes)).toEqual({ format: 'jpeg', width: 320, height: 180, orientation: 1 })
  })

  it('preserves multi-scan progressive JPEGs with stuffed bytes, restart markers, and between-scan segments', () => {
    const scan = jpegSegment(0xda, Uint8Array.of(1, 1, 0, 0, 0, 0))
    const bytes = join(
      jpegStart, jpegFrame(320, 180, 0xc2), scan, jpegEntropy,
      jpegSegment(0xc4, new Uint8Array()), scan, jpegEntropy, jpegEnd,
    )
    expect(probeImage(bytes)).toMatchObject({ width: 320, height: 180, orientation: 1 })
  })

  it.each([1, 2, 3, 4, 5, 6, 7, 8])('preserves raw dimensions and pre-SOS EXIF orientation %s in either byte order and APP1 location', (value) => {
    for (const littleEndian of [true, false]) {
      const metadata = jpegExif(exif(value, littleEndian))
      for (const bytes of [
        jpeg(320, 180, metadata),
        join(jpegStart, jpegFrame(), metadata, jpegScan, jpegEntropy, jpegEnd),
      ]) {
        expect(probeImage(bytes)).toEqual({ format: 'jpeg', width: 320, height: 180, orientation: value })
      }
    }
  })

  it.each([2, 3, 4, 6])('rejects post-SOS EXIF orientation %s in either byte order', (value) => {
    for (const littleEndian of [true, false]) {
      const metadata = jpegExif(exif(value, littleEndian))
      for (const bytes of [
        join(jpegStart, jpegFrame(), jpegScan, jpegEntropy, metadata, jpegEnd),
        join(jpegStart, jpegFrame(320, 180, 0xc2), jpegScan, jpegEntropy, metadata, jpegScan, jpegEntropy, jpegEnd),
      ]) {
        expect(() => probeImage(bytes)).toThrow('JPEG EXIF must precede image scan data (SOS). Choose another image or re-export with EXIF before the first scan.')
      }
    }
  })

  it('supports SHORT EXIF orientation and a non-default directory offset', () => {
    for (const littleEndian of [true, false]) {
      expect(probeImage(jpeg(320, 180, jpegExif(exif(6, littleEndian, false, 16))))).toMatchObject({
        width: 320, height: 180, orientation: 6,
      })
    }
  })

  it('defaults to orientation 1 when EXIF has no orientation tag', () => {
    expect(probeImage(jpeg(320, 180, jpegExif(exif(null))))).toMatchObject({ orientation: 1 })
  })

  it.each([
    [0, 1, 'positive'],
    [1, 0, 'zero-height/DNL'],
    [8193, 1, '8192'],
    [1, 8193, '8192'],
    [4001, 4000, '16,000,000'],
  ] as const)('gates actual SOF dimensions %s × %s', (width, height, message) => {
    expect(() => probeImage(jpeg(width, height))).toThrow(message)
  })

  it('rejects DNL both before and after scan data, even with a nonzero SOF height', () => {
    const dnl = jpegSegment(0xdc, Uint8Array.of(0, 180))
    expect(() => probeImage(jpeg(320, 180, dnl))).toThrow('zero-height/DNL images are not supported')
    expect(() => probeImage(join(jpegStart, jpegFrame(), jpegScan, jpegEntropy, dnl, jpegEnd))).toThrow('zero-height/DNL')
  })

  it.each([0, 1, 0xffff])('rejects malformed/truncated pre-scan segment length %s', (length) => {
    const segment = jpegSegment(0xe0, text('metadata'))
    view(segment).setUint16(2, length)
    expect(() => probeImage(jpeg(320, 180, segment))).toThrow('segment length')
  })

  it('does not stop validating segments when dimensions have already been found', () => {
    const truncated = Uint8Array.of(0xff, 0xe2, 0xff, 0xff)
    expect(() => probeImage(join(jpegStart, jpegFrame(), truncated, jpegScan, jpegEnd))).toThrow('segment length')
  })

  it('rejects matching or conflicting additional SOF headers before or after scans', () => {
    for (const second of [jpegFrame(), jpegFrame(8193, 1), jpegFrame(320, 180, 0xc2)]) {
      expect(() => probeImage(join(jpegStart, jpegFrame(), second, jpegScan, jpegEnd))).toThrow('multiple frame (SOF)')
      expect(() => probeImage(join(jpegStart, jpegFrame(), jpegScan, jpegEntropy, second, jpegEnd))).toThrow('multiple frame (SOF)')
    }
  })

  it.each([
    ['truncated SOF', jpegSegment(0xc0, new Uint8Array(5))],
    ['missing SOF components', jpegSegment(0xc0, Uint8Array.of(8, 0, 180, 1, 64, 0))],
    ['inconsistent SOF components', jpegSegment(0xc0, Uint8Array.of(8, 0, 180, 1, 64, 3))],
    ['unsupported lossless frame', jpegFrame(320, 180, 0xc3)],
  ])('rejects %s', (_name, segment) => {
    expect(() => probeImage(join(jpegStart, segment, jpegScan, jpegEntropy, jpegEnd))).toThrow('Invalid JPEG')
  })

  it.each([
    ['no frame', join(jpegStart, jpegScan, jpegEnd)],
    ['no scan', join(jpegStart, jpegFrame(), jpegEnd)],
    ['no EOI', join(jpegStart, jpegFrame(), jpegScan, jpegEntropy)],
    ['truncated marker', join(jpegStart, jpegFrame(), Uint8Array.of(0xff))],
    ['unexpected SOI', join(jpegStart, jpegStart, jpegFrame(), jpegScan, jpegEnd)],
    ['unstuffed data before scan', join(jpegStart, Uint8Array.of(0), jpegFrame(), jpegScan, jpegEnd)],
    ['restart before scan', join(jpegStart, Uint8Array.of(0xff, 0xd0), jpegFrame(), jpegScan, jpegEnd)],
    ['trailing second image', join(jpeg(), jpeg())],
    ['truncated SOS', join(jpegStart, jpegFrame(), jpegSegment(0xda, new Uint8Array()), jpegEnd)],
    ['invalid SOS count', join(jpegStart, jpegFrame(), jpegSegment(0xda, Uint8Array.of(0, 0, 0, 0)), jpegEnd)],
  ])('rejects %s', (_name, bytes) => {
    expect(() => probeImage(bytes)).toThrow('Invalid JPEG')
  })

  it('rejects duplicate EXIF, truncated EXIF directories, and invalid orientations', () => {
    const metadata = jpegExif()
    expect(() => probeImage(jpeg(320, 180, metadata, metadata))).toThrow('duplicate EXIF')
    expect(() => probeImage(jpeg(320, 180, jpegExif(exif().subarray(0, 14))))).toThrow('truncated EXIF directory')
    expect(() => probeImage(jpeg(320, 180, jpegExif(exif(9))))).toThrow('orientation must be between 1 and 8')
  })

  it.each(['signature', 'byte order', 'TIFF magic', 'directory offset'])('rejects malformed EXIF %s with a bounded error', (field) => {
    const metadata = jpegExif()
    if (field === 'signature') metadata[8] = 1
    if (field === 'byte order') metadata[10] = 0
    if (field === 'TIFF magic') metadata[12] = 0
    if (field === 'directory offset') view(metadata).setUint32(14, 0xffffffff, true)
    expect(() => probeImage(jpeg(320, 180, metadata))).toThrow(/Invalid JPEG: malformed EXIF/)
  })
})

describe.each([
  ['PNG', (metadata: Uint8Array) => png(320, 180, pngChunk('eXIf', metadata))],
  ['JPEG', (metadata: Uint8Array) => jpeg(320, 180, jpegExif(metadata))],
] as const)('%s EXIF orientation fidelity', (_format, withExif) => {
  it.each([
    ['LONG 3', [3], 4, 1, 'single SHORT value'],
    ['LONG 6', [6], 4, 1, 'single SHORT value'],
    ['BYTE', [6], 1, 1, 'single SHORT value'],
    ['ASCII', [6], 2, 1, 'single SHORT value'],
    ['zero count', [6], 3, 0, 'single SHORT value'],
    ['multiple values', [6], 3, 2, 'single SHORT value'],
    ['hostile count', [6], 3, 0xffffffff, 'single SHORT value'],
    ['zero value', [0], 3, 1, 'orientation must be between 1 and 8'],
    ['out-of-range value', [9], 3, 1, 'orientation must be between 1 and 8'],
    ['duplicates [3, 1]', [3, 1], 3, 1, 'duplicate EXIF orientation tags'],
    ['duplicates [1, 3]', [1, 3], 3, 1, 'duplicate EXIF orientation tags'],
    ['duplicates [99, 1]', [99, 1], 3, 1, 'duplicate EXIF orientation tags'],
    ['identical duplicates', [3, 3], 3, 1, 'duplicate EXIF orientation tags'],
  ] as const)('rejects %s in either byte order', (_name, values, type, count, message) => {
    for (const littleEndian of [true, false]) {
      const metadata = exif(values, littleEndian, type === 4)
      view(metadata).setUint16(12, type, littleEndian)
      view(metadata).setUint32(14, count, littleEndian)
      expect(() => probeImage(withExif(metadata))).toThrow(message)
    }
  })
})

describe('predecode-only boundary', () => {
  it('performs the source gate without decoding, creating previews, canvas, networking, or storage', () => {
    const forbidden = vi.fn(() => { throw new Error('An image must not be decoded or exposed here') })
    for (const name of ['Image', 'createImageBitmap', 'OffscreenCanvas', 'fetch', 'FileReader']) vi.stubGlobal(name, forbidden)
    vi.stubGlobal('URL', { createObjectURL: forbidden })
    vi.stubGlobal('document', { createElement: forbidden })
    vi.stubGlobal('localStorage', { getItem: forbidden, setItem: forbidden })
    for (const bytes of [png(), jpeg(), riff(vp8l())]) expect(() => probeImage(bytes)).not.toThrow()
    for (const bytes of [
      png(8193, 1), jpeg(8193, 1), riff(vp8x(1, 1), vp8(8193, 1)), riff(vp8x(1, 1), vp8l(8193, 1)),
    ]) {
      expect(() => probeImage(bytes)).toThrow('8192')
    }
    expect(forbidden).not.toHaveBeenCalled()
  })
})
