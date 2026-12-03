// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { generateQr, qrPngBlob, qrSvgBlob } from './qr'

afterEach(() => vi.restoreAllMocks())

describe('local QR generation and export', () => {
  it('encodes Unicode and exports safe SVG with a quiet zone and the selected dimensions', async () => {
    const qr = generateQr('https://example.test/?q=caf\u00e9&text=<script>alert(1)</script>', 512)
    expect(qr.size).toBeGreaterThan(20)
    expect(qr.modules).toHaveLength(qr.size ** 2)
    expect(new Set(qr.modules)).toEqual(new Set([0, 1]))
    expect(qr.path).toMatch(/^M\d+ \d+h\d+v1H\d+z/)
    const blob = qrSvgBlob(qr)
    expect(blob.type).toBe('image/svg+xml')
    const svg = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = reject
      reader.readAsText(blob)
    })
    expect(svg).toContain(`viewBox="0 0 ${qr.size + 8} ${qr.size + 8}"`)
    expect(svg).toContain('width="512" height="512"')
    expect(svg).not.toContain('example.test')
    expect(svg).not.toContain('<script>')
  })

  it('bounds actual UTF-8 payload bytes, rejects malformed Unicode, and never truncates', () => {
    expect(generateQr('\u00e9'.repeat(1000), 256).size).toBeLessThanOrEqual(177)
    expect(() => generateQr('\u00e9'.repeat(1001), 256)).toThrow('2,000 UTF-8 bytes')
    expect(() => generateQr('a'.repeat(2001), 512)).toThrow('nothing has been truncated')
    expect(() => generateQr('', 512)).toThrow('Enter text')
    expect(() => generateQr('\ud800', 512)).toThrow('surrogate')
  })

  it('draws integer-sized PNG modules and checks the actual encoded MIME type', async () => {
    const context = { fillStyle: '', fillRect: vi.fn<(x: number, y: number, width: number, height: number) => void>() }
    const descriptor = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, 'getContext')
    if (!descriptor) throw new Error('Canvas prototype is missing getContext.')
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', { ...descriptor, value: () => context })
    try {
      const toBlob = vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (this: HTMLCanvasElement, callback) {
        expect(this.width).toBe(1024)
        expect(this.height).toBe(1024)
        callback(new Blob(['png'], { type: 'image/png' }))
      })
      expect((await qrPngBlob(generateQr('Hello', 1024))).type).toBe('image/png')
      expect(context.fillRect.mock.calls.slice(1).every((args) => args.every(Number.isInteger))).toBe(true)
      toBlob.mockImplementation((callback) => callback(new Blob(['not png'], { type: 'image/jpeg' })))
      await expect(qrPngBlob(generateQr('Hello', 256))).rejects.toThrow('image/png')
      toBlob.mockImplementation((callback) => callback(null))
      await expect(qrPngBlob(generateQr('Hello', 256))).rejects.toThrow('image/png')
    } finally {
      Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', descriptor)
    }
  })

  it('explains unavailable PNG capability without preventing SVG generation', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    const qr = generateQr('Hello', 256)
    await expect(qrPngBlob(qr)).rejects.toThrow('Download SVG instead')
    expect(qrSvgBlob(qr).type).toBe('image/svg+xml')
  })
})
