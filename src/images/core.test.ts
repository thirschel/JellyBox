import { deflateSync } from 'node:zlib'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fitDimensions, processImage, verifyEncodedImage } from './core'
import type { ImageOperation } from './core'
import { isImageWorkerResponse } from './protocol'

function png(width = 4, height = 2): Uint8Array<ArrayBuffer> {
  function chunk(name: string, data: Uint8Array) {
    const body = Buffer.concat([Buffer.from(name), data])
    let crc = 0xffffffff
    for (const byte of body) {
      crc ^= byte
      for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
    }
    const length = Buffer.alloc(4)
    length.writeUInt32BE(data.length)
    const checksum = Buffer.alloc(4)
    checksum.writeUInt32BE((crc ^ 0xffffffff) >>> 0)
    return Buffer.concat([length, body, checksum])
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header[8] = 8
  header[9] = 6
  return new Uint8Array(Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.alloc(width > 0 && width <= 16 && height <= 16 ? height * (width * 4 + 1) : 5))),
    chunk('IEND', new Uint8Array()),
  ]))
}

const encode = vi.fn<(canvas: TestCanvas, options: { type?: string; quality?: number }) => Promise<Blob>>()
class TestCanvas {
  static instances: TestCanvas[] = []
  static drawingFailure = false
  context = {
    fillStyle: '', fillRect: vi.fn(), drawImage: vi.fn(),
    imageSmoothingEnabled: false, imageSmoothingQuality: '',
  }
  getContext = vi.fn(() => {
    if (TestCanvas.drawingFailure) this.context.drawImage.mockImplementation(() => { throw new Error('Synthetic drawing failure') })
    return this.context
  })
  constructor(public width: number, public height: number) {
    TestCanvas.instances.push(this)
  }
  convertToBlob(options: { type?: string; quality?: number }) { return encode(this, options) }
}

const close = vi.fn()
const decoder = vi.fn()
const sourceFile = (bytes = png(), type = 'image/png') => new File([bytes], 'synthetic.bin', { type })
const operation = (file = sourceFile()): ImageOperation => ({ tool: 'image-compress', file, format: 'png', quality: 80 })

beforeEach(() => {
  TestCanvas.instances = []
  TestCanvas.drawingFailure = false
  close.mockClear()
  decoder.mockReset().mockResolvedValue({ width: 4, height: 2, close })
  encode.mockReset().mockImplementation(async (canvas, options) => new Blob([png(canvas.width, canvas.height)], { type: options.type }))
  vi.stubGlobal('OffscreenCanvas', TestCanvas)
  vi.stubGlobal('createImageBitmap', decoder)
})
afterEach(() => vi.unstubAllGlobals())

describe('bounded image geometry and processing', () => {
  it('fits inside both maxima, rounds down, and only enlarges when explicitly allowed', () => {
    expect(fitDimensions(4000, 3000, 1600, 1000)).toEqual({ width: 1333, height: 1000 })
    expect(fitDimensions(120, 80, 1000, 1000)).toEqual({ width: 120, height: 80 })
    expect(fitDimensions(120, 80, 1000, 1000, true)).toEqual({ width: 1000, height: 666 })
    expect(() => fitDimensions(100, 100, 8192, 8192, true)).toThrow(/pixel|16,?000,?000/i)
    expect(() => fitDimensions(4000, 4001, 100, 100)).toThrow(/pixel|16,?000,?000/i)
  })

  it('uses file bytes rather than MIME hints, re-encodes PNG without quality, and closes resources', async () => {
    const stages: string[] = []
    const file = sourceFile(png(), 'image/gif')
    const result = await processImage(operation(file), (stage) => stages.push(stage))
    expect(result.source).toEqual({ format: 'png', width: 4, height: 2, bytes: file.size, orientation: 1 })
    expect(result.output).toMatchObject({ format: 'png', width: 4, height: 2 })
    expect(result.blob).not.toBe(file)
    expect(result.output.bytes).toBe(result.blob.size)
    expect(result.preview).toMatchObject({ width: 4, height: 2 })
    expect(decoder.mock.calls[0]?.[0].type).toBe('image/png')
    expect(decoder.mock.calls[0]?.[1]).toMatchObject({ imageOrientation: 'from-image' })
    expect(encode.mock.calls[0]?.[1]).toEqual({ type: 'image/png' })
    expect(close).toHaveBeenCalledOnce()
    expect(TestCanvas.instances[0]).toMatchObject({ width: 0, height: 0 })
    expect(stages).toEqual(['probing', 'decoding', 'drawing', 'encoding', 'thumbnail'])
  })

  it.each([
    ['unsupported content', new Uint8Array([71, 73, 70, 56, 57, 97])],
    ['oversized side', png(8193, 1)],
    ['pixel bomb', png(4001, 4000)],
    ['zero width', png(0, 2)],
  ])('rejects %s before invoking a decoder or allocating a canvas', async (_, bytes) => {
    await expect(processImage(operation(sourceFile(bytes, 'image/png')), () => {})).rejects.toThrow()
    expect(decoder).not.toHaveBeenCalled()
    expect(TestCanvas.instances).toHaveLength(0)
  })

  it('checks enlarged output bounds before decoding, not just before drawing', async () => {
    await expect(processImage({
      ...operation(), tool: 'image-resize', maxWidth: 8192, maxHeight: 8192, allowEnlargement: true,
    }, () => {})).rejects.toThrow(/pixel|16,?000,?000/i)
    expect(decoder).not.toHaveBeenCalled()
    expect(TestCanvas.instances).toHaveLength(0)
  })

  it('verifies decoded dimensions and closes a mismatched bitmap before allocating any canvas', async () => {
    decoder.mockResolvedValue({ width: 8000, height: 8000, close })
    await expect(processImage(operation(), () => {})).rejects.toThrow(/pixel|16,?000,?000/i)
    expect(close).toHaveBeenCalledOnce()
    expect(TestCanvas.instances).toHaveLength(0)
    decoder.mockResolvedValue({ width: 3, height: 2, close })
    await expect(processImage(operation(), () => {})).rejects.toThrow(/do not match/)
    expect(close).toHaveBeenCalledTimes(2)
  })

  it('resizes to the actual fitted dimensions, without an original-file fallback', async () => {
    const result = await processImage({
      ...operation(), tool: 'image-resize', maxWidth: 2, maxHeight: 2, allowEnlargement: false,
    }, () => {})
    expect(result.output).toMatchObject({ width: 2, height: 1 })
    expect(TestCanvas.instances[0]!.context.drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 2, 1)
  })

  it.each(['jpeg', 'webp'] as const)('passes explicit %s quality and only flattens JPEG onto white before drawing', async (format) => {
    encode.mockRejectedValue(new Error('Synthetic encoder failure'))
    await expect(processImage({ ...operation(), format, quality: 63 }, () => {})).rejects.toThrow(/could not encode/)
    const canvas = TestCanvas.instances[0]!
    expect(encode.mock.calls[0]?.[1]).toEqual({ type: `image/${format}`, quality: 0.63 })
    if (format === 'jpeg') {
      expect(canvas.context.fillStyle).toBe('#ffffff')
      expect(canvas.context.fillRect).toHaveBeenCalledWith(0, 0, 4, 2)
      expect(canvas.context.fillRect.mock.invocationCallOrder[0]).toBeLessThan(canvas.context.drawImage.mock.invocationCallOrder[0]!)
    } else {
      expect(canvas.context.fillRect).not.toHaveBeenCalled()
    }
    expect(canvas).toMatchObject({ width: 0, height: 0 })
    expect(close).toHaveBeenCalledOnce()
  })

  it('surfaces missing worker canvas support rather than decoding on the main thread', async () => {
    vi.stubGlobal('OffscreenCanvas', undefined)
    await expect(processImage(operation(), () => {})).rejects.toThrow(/dedicated worker.*no upload or main-thread fallback/)
    expect(decoder).not.toHaveBeenCalled()
  })

  it('closes the bitmap and canvas when drawing fails', async () => {
    TestCanvas.drawingFailure = true
    await expect(processImage(operation(), () => {})).rejects.toThrow('Synthetic drawing failure')
    expect(close).toHaveBeenCalledOnce()
    expect(TestCanvas.instances[0]).toMatchObject({ width: 0, height: 0 })
    expect(encode).not.toHaveBeenCalled()
  })
})

describe('encoded image and protocol boundary', () => {
  it('rejects MIME fallback and falsely relabelled bytes rather than presenting them as the requested format', async () => {
    const bytes = png()
    await expect(verifyEncodedImage(new Blob([bytes], { type: 'image/png' }), 'jpeg', { width: 4, height: 2 })).rejects.toThrow(/fallback was rejected/)
    await expect(verifyEncodedImage(new Blob([bytes], { type: 'image/jpeg' }), 'jpeg', { width: 4, height: 2 })).rejects.toThrow(/encoded bytes do not match/)
  })

  it('rejects empty or oversized encoded output before reading it', async () => {
    await expect(verifyEncodedImage(new Blob([], { type: 'image/png' }), 'png', { width: 4, height: 2 })).rejects.toThrow(/empty/)
    const blob = new Blob([png()], { type: 'image/png' })
    Object.defineProperty(blob, 'size', { value: 32 * 1024 * 1024 + 1 })
    const read = vi.spyOn(blob, 'arrayBuffer')
    await expect(verifyEncodedImage(blob, 'png', { width: 4, height: 2 })).rejects.toThrow(/32 MiB/)
    expect(read).not.toHaveBeenCalled()
  })

  it('checks worker result blob type, actual byte count, and thumbnail bounds', async () => {
    const result = await processImage(operation(), () => {})
    const response = { id: 1, tool: 'image-compress', kind: 'result', result }
    expect(isImageWorkerResponse(response)).toBe(true)
    expect(isImageWorkerResponse({ ...response, result: { ...result, output: { ...result.output, bytes: 1 } } })).toBe(false)
    expect(isImageWorkerResponse({ ...response, result: { ...result, preview: { ...result.preview, width: 1025 } } })).toBe(false)
    expect(isImageWorkerResponse({ ...response, result: { ...result, blob: new Blob(['wrong'], { type: 'text/plain' }) } })).toBe(false)
  })
})
