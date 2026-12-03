import { Blob as NodeBlob, File as NodeFile } from 'node:buffer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NATIVE_LIMITS } from '../../shared/native-pdf'
import { pdfDescriptor, validatePdfSelection } from './model'

function source(overrides: Record<string, unknown> = {}) {
  const file = new File(['%PDF-fixture'], 'private-name.bin', { type: 'application/octet-stream' })
  for (const [key, value] of Object.entries(overrides)) Object.defineProperty(file, key, { value })
  return file
}

beforeEach(() => {
  vi.stubGlobal('File', NodeFile)
  vi.stubGlobal('Blob', NodeBlob)
})
afterEach(() => vi.unstubAllGlobals())

describe('local native PDF admission', () => {
  it('uses bounded metadata, not a filename or MIME claim, and sends only ordered lengths and page numbers', () => {
    const file = source()
    expect(validatePdfSelection([file], false)).toEqual([file])
    expect(pdfDescriptor('extract', [file], '5, 1-3')).toEqual({ operation: 'extract', inputs: [{ bytes: file.size }], pages: [5, 1, 2, 3] })
    expect(pdfDescriptor('reorder', [file], '3,1,2').pages).toEqual([3, 1, 2])
    expect(pdfDescriptor('merge', [file, source({ size: 20 })], '')).toEqual({ operation: 'merge', inputs: [{ bytes: file.size }, { bytes: 20 }] })
  })

  it.each([
    ['empty source', { size: 0 }],
    ['oversized source', { size: NATIVE_LIMITS.fileBytes + 1 }],
    ['unsafe size', { size: Number.NaN }],
    ['overlong name', { name: 'x'.repeat(1025) }],
    ['invalid timestamp', { lastModified: Number.POSITIVE_INFINITY }],
    ['folder selection', { webkitRelativePath: 'folder/file.pdf' }],
  ])('rejects %s before an action can upload', (_name, metadata) => {
    expect(() => validatePdfSelection([source(metadata)], false)).toThrow()
  })

  it('enforces input count and aggregate byte limits before descriptor construction', () => {
    expect(() => pdfDescriptor('merge', [source()], '')).toThrow()
    expect(() => validatePdfSelection(Array.from({ length: 9 }, () => source()), true)).toThrow()
    expect(() => validatePdfSelection([source(), source()], false)).toThrow()
    expect(() => validatePdfSelection(Array.from({ length: 3 }, () => source({ size: NATIVE_LIMITS.fileBytes })), true)).toThrow(/32 MiB/)
    expect(() => pdfDescriptor('extract', [source()], '1,'.repeat(4001))).toThrow()
  })
})
