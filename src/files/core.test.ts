import { createHash } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SHA_ALGORITHMS } from '../tools/generate'
import type { ShaAlgorithm } from '../tools/generate'
import { detectSignature, HEADER_BYTES, MAX_FILE_BYTES, processFile, validateFile, validateFileSelection } from './core'
import type { FileOperation, FileStage } from './core'

afterEach(() => vi.unstubAllGlobals())

const signatures: [string, number[], string][] = [
  ['PNG', [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 'PNG'],
  ['JPEG', [0xff, 0xd8, 0xff], 'JPEG'],
  ['GIF87a', [0x47, 0x49, 0x46, 0x38, 0x37, 0x61], 'GIF87a'],
  ['GIF89a', [0x47, 0x49, 0x46, 0x38, 0x39, 0x61], 'GIF89a'],
  ['PDF', [0x25, 0x50, 0x44, 0x46, 0x2d], 'PDF'],
  ['ZIP local entry', [0x50, 0x4b, 0x03, 0x04], 'ZIP'],
  ['ZIP empty archive', [0x50, 0x4b, 0x05, 0x06], 'ZIP'],
  ['ZIP split archive', [0x50, 0x4b, 0x07, 0x08], 'ZIP'],
  ['gzip', [0x1f, 0x8b, 0x08], 'gzip'],
  ['WebP', [0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50], 'WebP'],
  ['WAV', [0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x41, 0x56, 0x45], 'WAV'],
]

describe('local file validation', () => {
  it('requires exactly one actual File, including for FileList-shaped selections', () => {
    const file = new File([], 'empty.bin', { lastModified: 0 })
    expect(() => validateFileSelection([])).toThrow('Select one')
    expect(() => validateFileSelection([file, file])).toThrow('only one')
    expect(validateFileSelection([file] as const)).toBe(file)
    expect(validateFileSelection({ 0: file, length: 1 } as unknown as FileList)).toBe(file)
    expect(() => validateFileSelection([{} as File])).toThrow('actual local file')
  })

  it.each([
    undefined, null, 'file.txt', new Blob(['not a file']),
    { kind: 'directory' },
    { name: 'fake.bin', type: '', size: 0, lastModified: 0, slice: vi.fn(), arrayBuffer: vi.fn() },
  ])('rejects non-file input %j', (value) => {
    expect(() => validateFile(value)).toThrow('actual local file')
  })

  it.each(['', 'application/x-custom', 'image/png', 'text/plain; charset=utf-8'])('accepts empty files with MIME %j', (type) => {
    expect(() => validateFile(new File([], 'empty', { type, lastModified: 0 }))).not.toThrow()
  })

  it('includes the 16 MiB boundary but rejects one byte more', () => {
    const file = new File([], 'large.bin')
    Object.defineProperty(file, 'size', { value: MAX_FILE_BYTES, configurable: true })
    expect(() => validateFile(file)).not.toThrow()
    Object.defineProperty(file, 'size', { value: MAX_FILE_BYTES + 1 })
    expect(() => validateFile(file)).toThrow('at most 16 MiB')
  })

  it.each([-1, 0.5, NaN, Infinity, -Infinity, Number.MAX_SAFE_INTEGER + 1])('rejects invalid byte size %s', (size) => {
    const file = new File([], 'invalid.bin')
    Object.defineProperty(file, 'size', { value: size })
    expect(() => validateFile(file)).toThrow('finite, safe, nonnegative whole number')
  })

  it('bounds name and MIME metadata in UTF-16 code units, inclusively', () => {
    const name = '\u{1f34a}'.repeat(512)
    const type = 'a'.repeat(255)
    expect(() => validateFile(new File([], name, { type }))).not.toThrow()
    expect(() => validateFile(new File([], `${name}x`))).toThrow('1024 UTF-16 code units')
    expect(() => validateFile(new File([], 'file', { type: `${type}x` }))).toThrow('255 UTF-16 code units')
  })

  it.each(['name', 'type'])('rejects non-string %s metadata', (property) => {
    const file = new File([], 'invalid.bin')
    Object.defineProperty(file, property, { value: null })
    expect(() => validateFile(file)).toThrow('must be a string')
  })

  it.each([-8640000000000000, 0, 8640000000000000])('accepts last-modified time %s in the Date range', (lastModified) => {
    expect(() => validateFile(new File([], 'file', { lastModified }))).not.toThrow()
  })

  it.each([NaN, Infinity, -Infinity, -8640000000000001, 8640000000000001, '0'])('rejects invalid last-modified time %s', (lastModified) => {
    const file = new File([], 'invalid.bin')
    Object.defineProperty(file, 'lastModified', { value: lastModified })
    expect(() => validateFile(file)).toThrow('valid Date range')
  })

  it.each(['File', 'Blob'])('explains unavailable %s browser support', (api) => {
    const file = new File([], 'file')
    vi.stubGlobal(api, undefined)
    expect(() => validateFile(file)).toThrow('Use a current browser')
  })

  it.each(['arrayBuffer', 'slice'])('explains unavailable file.%s capability', (method) => {
    const file = new File([], 'file')
    Object.defineProperty(file, method, { value: undefined })
    expect(() => validateFile(file)).toThrow('arrayBuffer() APIs')
  })

  it('requires arrayBuffer support on sliced Blobs as well as the File', () => {
    const file = new File([], 'file')
    vi.stubGlobal('Blob', class {})
    expect(() => validateFile(file)).toThrow('Use a current browser')
  })

  it.each(['file-inspector', 'file-checksum'] as const)('revalidates %s input at the processing boundary', async (tool) => {
    const operation = { tool, file: {}, algorithm: 'SHA-256' } as FileOperation
    const onStage = vi.fn()
    await expect(processFile(operation, onStage)).rejects.toThrow('actual local file')
    expect(onStage).not.toHaveBeenCalled()
  })
})

describe('explicit signature hints', () => {
  it.each(signatures)('recognizes %s without claiming complete format validity', (_name, bytes, expected) => {
    expect(detectSignature(Uint8Array.from(bytes))).toBe(expected)
    expect(detectSignature(Uint8Array.from([...bytes, 0xff, 0]))).toBe(expected)
  })

  it.each(signatures)('does not recognize truncated or near-miss %s bytes', (_name, bytes) => {
    for (let length = 0; length < bytes.length; length += 1) {
      expect(detectSignature(Uint8Array.from(bytes.slice(0, length)))).toBe('Unknown')
    }
    for (const index of [0, bytes.length - 1]) {
      const nearMiss = Uint8Array.from(bytes)
      nearMiss[index] = (nearMiss[index] ?? 0) ^ 1
      expect(detectSignature(nearMiss)).toBe('Unknown')
    }
  })

  it('leaves unknown, unsupported, or non-leading signatures unknown', () => {
    expect(detectSignature(new Uint8Array())).toBe('Unknown')
    expect(detectSignature(Uint8Array.from([0x68, 0x65, 0x6c, 0x6c, 0x6f]))).toBe('Unknown')
    expect(detectSignature(Uint8Array.from([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x41, 0x56, 0x49, 0x20]))).toBe('Unknown')
    expect(detectSignature(Uint8Array.from([0, 0x25, 0x50, 0x44, 0x46, 0x2d]))).toBe('Unknown')
  })
})

describe('bounded file inspection', () => {
  it('escapes the name, separates declared MIME from an unknown signature, and renders fixed hex / ASCII lines', async () => {
    const bytes = Uint8Array.from([0, 0x1f, 0x20, 0x21, 0x41, 0x7e, 0x7f, 0xff, 1, 2, 3, 4, 5, 6, 7, 8, 0x42])
    const file = new File([bytes], 'quote"\nfile.png', { type: 'image/png', lastModified: 0 })
    const stages: FileStage[] = []
    const result = await processFile({ tool: 'file-inspector', file }, (stage) => stages.push(stage))
    expect(stages).toEqual(['reading-header', 'inspecting-header'])
    expect(result.text).toBe([
      'File name: "quote\\"\\nfile.png"',
      'Size: 17 bytes',
      'Last modified: 1970-01-01T00:00:00.000Z',
      'Declared MIME: image/png',
      'Detected signature: Unknown',
      'Signature matches are hints, not proof of a valid, complete file format.',
      'Header bytes: 17 (maximum 256)',
      'Hex / ASCII:',
      '0000  00 1f 20 21 41 7e 7f ff 01 02 03 04 05 06 07 08  |.. !A~..........|',
      `0010  42${' '.repeat(47)}|B|`,
    ].join('\n'))
    expect(result.message).toContain('not complete format validation')
  })

  it('distinguishes an absent declared MIME from a detected signature', async () => {
    const file = new File([Uint8Array.from([0xff, 0xd8, 0xff])], 'no-extension', { lastModified: 0 })
    const { text } = await processFile({ tool: 'file-inspector', file }, vi.fn())
    expect(text).toContain('Declared MIME: Not supplied\nDetected signature: JPEG')
    expect(text).toContain('not proof of a valid, complete file format')
  })

  it('slices only the header, never reads the full file, and caps an unexpectedly oversized header response', async () => {
    const bytes = new Uint8Array(HEADER_BYTES + 32).fill(0x41)
    const file = new File([bytes], 'bounded.bin')
    const stages: FileStage[] = []
    const fullRead = vi.spyOn(file, 'arrayBuffer').mockRejectedValue(new Error('Do not read the full file'))
    const blob = new Blob([bytes])
    const headerRead = vi.spyOn(blob, 'arrayBuffer').mockImplementation(async () => {
      expect(stages).toEqual(['reading-header'])
      return bytes.buffer
    })
    const slice = vi.spyOn(file, 'slice').mockReturnValue(blob)
    const { text } = await processFile({ tool: 'file-inspector', file }, (stage) => stages.push(stage))
    expect(slice).toHaveBeenCalledExactlyOnceWith(0, HEADER_BYTES)
    expect(headerRead).toHaveBeenCalledTimes(1)
    expect(fullRead).not.toHaveBeenCalled()
    expect(stages).toEqual(['reading-header', 'inspecting-header'])
    expect(text).toContain('Header bytes: 256 (maximum 256)')
    const lines = text.split('\n').filter((line) => /^[0-9a-f]{4}  /.test(line))
    expect(lines).toHaveLength(16)
    expect(lines.at(-1)).toMatch(/^00f0  /)
  })

  it('inspects empty files without inventing a signature or header bytes', async () => {
    const file = new File([], 'empty', { lastModified: 0 })
    const { text } = await processFile({ tool: 'file-inspector', file }, vi.fn())
    expect(text).toContain('Size: 0 bytes')
    expect(text).toContain('Detected signature: Unknown')
    expect(text).toContain('Header bytes: 0 (maximum 256)\nHex / ASCII:\n(empty)')
  })

  it('keeps maximum accepted metadata and a full header within the report bound', async () => {
    const file = new File([new Uint8Array(HEADER_BYTES)], '\0'.repeat(1024), {
      type: 'x'.repeat(255), lastModified: 8640000000000000,
    })
    const { text } = await processFile({ tool: 'file-inspector', file }, vi.fn())
    expect(text.length).toBeLessThanOrEqual(8192)
    expect(text).toContain('Last modified: +275760-09-13T00:00:00.000Z')
    expect(text).toContain(`File name: "${'\\u0000'.repeat(1024)}"`)
  })

  it.each(['slice', 'arrayBuffer'] as const)('sanitizes header %s failures', async (method) => {
    const file = new File([], 'file')
    const sensitiveError = new Error('Private path C:\\private\\secret.bin')
    if (method === 'slice') {
      vi.spyOn(file, 'slice').mockImplementation(() => { throw sensitiveError })
    } else {
      const blob = new Blob([])
      vi.spyOn(blob, 'arrayBuffer').mockRejectedValue(sensitiveError)
      vi.spyOn(file, 'slice').mockReturnValue(blob)
    }
    const stages: FileStage[] = []
    const result = processFile({ tool: 'file-inspector', file }, (stage) => stages.push(stage))
    await expect(result).rejects.toThrow('Unable to read the file header. Select the file again')
    await expect(result).rejects.not.toThrow('Private path')
    expect(stages).toEqual(['reading-header'])
  })
})

describe('raw-byte file checksums', () => {
  it.each(SHA_ALGORITHMS)('hashes binary/non-UTF-8 and empty files using %s', async (algorithm) => {
    for (const bytes of [Uint8Array.from([0, 0xff, 0xc0, 0x80, 0xc3, 0x28, 0xfe, 0x7f, 0x0d, 0x0a]), new Uint8Array()]) {
      const file = new File([bytes], 'binary.dat', { type: 'application/octet-stream' })
      const stages: FileStage[] = []
      const read = vi.spyOn(file, 'arrayBuffer').mockImplementation(async () => {
        expect(stages).toEqual(['reading-file'])
        return bytes.buffer
      })
      const slice = vi.spyOn(file, 'slice')
      const expected = createHash(algorithm.toLowerCase().replace('-', '')).update(bytes).digest('hex')
      const result = await processFile({ tool: 'file-checksum', file, algorithm }, (stage) => stages.push(stage))
      expect(read).toHaveBeenCalledTimes(1)
      expect(slice).not.toHaveBeenCalled()
      expect(stages).toEqual(['reading-file', 'hashing'])
      expect(result).toEqual({
        text: expected,
        message: `${algorithm} checksum of ${bytes.byteLength} raw bytes (not re-encoded text).`,
      })
    }
  })

  it.each(['MD5', 'SHA-1', 'sha-256', ''])('rejects unsupported algorithm %j before reading', async (algorithm) => {
    const file = new File([], 'file')
    const read = vi.spyOn(file, 'arrayBuffer')
    const onStage = vi.fn()
    await expect(processFile({ tool: 'file-checksum', file, algorithm: algorithm as ShaAlgorithm }, onStage))
      .rejects.toThrow('Choose SHA-256, SHA-384, or SHA-512')
    expect(read).not.toHaveBeenCalled()
    expect(onStage).not.toHaveBeenCalled()
  })

  it.each([undefined, {}, { subtle: {} }, { subtle: { digest: undefined } }])('explains unavailable Web Crypto %j before reading', async (crypto) => {
    const file = new File([], 'file')
    const read = vi.spyOn(file, 'arrayBuffer')
    const onStage = vi.fn()
    vi.stubGlobal('crypto', crypto)
    await expect(processFile({ tool: 'file-checksum', file, algorithm: 'SHA-256' }, onStage)).rejects.toThrow('HTTPS or localhost')
    expect(read).not.toHaveBeenCalled()
    expect(onStage).not.toHaveBeenCalled()
  })

  it('rejects an explicitly insecure context even if a digest function exists', async () => {
    const digest = vi.fn()
    vi.stubGlobal('crypto', { subtle: { digest } })
    vi.stubGlobal('isSecureContext', false)
    const onStage = vi.fn()
    await expect(processFile({ tool: 'file-checksum', file: new File([], 'file'), algorithm: 'SHA-256' }, onStage))
      .rejects.toThrow('Web Crypto in a secure context')
    expect(digest).not.toHaveBeenCalled()
    expect(onStage).not.toHaveBeenCalled()
  })

  it('sanitizes full-file read failures without claiming to hash', async () => {
    const file = new File([], 'file')
    vi.spyOn(file, 'arrayBuffer').mockRejectedValue(new Error('Private path C:\\private\\secret.bin'))
    const stages: FileStage[] = []
    const result = processFile({ tool: 'file-checksum', file, algorithm: 'SHA-256' }, (stage) => stages.push(stage))
    await expect(result).rejects.toThrow('Unable to read the file. Select it again')
    await expect(result).rejects.not.toThrow('Private path')
    expect(stages).toEqual(['reading-file'])
  })

  it.each(['throw', 'reject'] as const)('sanitizes a digest %s after reporting the hashing stage', async (failure) => {
    const stages: FileStage[] = []
    const digest = vi.fn(() => {
      expect(stages).toEqual(['reading-file', 'hashing'])
      const error = new Error('Private digest details')
      if (failure === 'throw') throw error
      return Promise.reject(error)
    })
    vi.stubGlobal('crypto', { subtle: { digest } })
    const result = processFile({ tool: 'file-checksum', file: new File([], 'file'), algorithm: 'SHA-384' }, (stage) => stages.push(stage))
    await expect(result).rejects.toThrow('Unable to compute the file checksum')
    await expect(result).rejects.not.toThrow('Private digest details')
    expect(digest).toHaveBeenCalledExactlyOnceWith('SHA-384', expect.any(ArrayBuffer))
  })

  it('fails explicitly instead of returning an unexpectedly oversized result', async () => {
    vi.stubGlobal('crypto', { subtle: { digest: vi.fn().mockResolvedValue(new ArrayBuffer(4097)) } })
    await expect(processFile({ tool: 'file-checksum', file: new File([], 'file'), algorithm: 'SHA-512' }, vi.fn()))
      .rejects.toThrow('8192-code-unit limit')
  })
})
