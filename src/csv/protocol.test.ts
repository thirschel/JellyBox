import { describe, expect, it } from 'vitest'
import { processCsv } from './core'
import { DEFAULT_CSV_SETTINGS, MAX_EXPORT_BYTES } from './model'
import type { CsvResult } from './model'
import { isCsvWorkerResponse } from './protocol'

const preview = (): CsvResult => ({
  kind: 'preview',
  counts: { sourceRows: 1, matchedRows: 1, duplicatesRemoved: 0, outputRows: 1 },
  preview: { headers: ['id'], rows: [['001']], renderedCells: 2, truncatedCells: 0 },
})
const response = (result: unknown) => ({ id: 1, tool: 'csv', kind: 'result', result })

describe('bounded CSV worker messages', () => {
  it('accepts actual preview and full Blob outputs from the core', async () => {
    for (const action of ['preview', 'export-csv', 'export-json'] as const) {
      const result = await processCsv({
        tool: 'csv', file: new File(['__proto__,constructor\n001,900719925474099312345'], 'synthetic.csv'),
        settings: DEFAULT_CSV_SETTINGS, action,
      }, () => {})
      expect(isCsvWorkerResponse(response(result))).toBe(true)
    }
  })

  it.each([
    null, {}, { id: 0, tool: 'csv', kind: 'stage', stage: 'parsing' },
    { id: 1, tool: 'csv', kind: 'stage', stage: 'hashing' },
    { id: 1, tool: 'file-inspector', kind: 'result', result: preview() },
    { id: 1, tool: 'csv', kind: 'error', message: '' },
    { id: 1, tool: 'csv', kind: 'error', message: 'x'.repeat(513) },
  ])('rejects invalid envelopes or stages %j', (value) => {
    expect(isCsvWorkerResponse(value)).toBe(false)
  })

  it('rejects inconsistent counts, oversized previews, ambiguous headers and incorrect Blob metadata', () => {
    const invalid = [
      { ...preview(), counts: { sourceRows: 1, matchedRows: 2, duplicatesRemoved: 0, outputRows: 2 } },
      { ...preview(), counts: { sourceRows: 1, matchedRows: 1, duplicatesRemoved: 1, outputRows: 1 } },
      { ...preview(), preview: { headers: ['a', 'a'], rows: [['v', 'v']], renderedCells: 4, truncatedCells: 0 } },
      { ...preview(), preview: { headers: ['a'], rows: [['v'.repeat(257)]], renderedCells: 2, truncatedCells: 1 } },
      { ...preview(), preview: { headers: ['a'], rows: [['v'], ['extra']], renderedCells: 3, truncatedCells: 0 } },
      { ...preview(), kind: 'export', format: 'csv', filename: '../file.csv', blob: new Blob(['x'], { type: 'text/csv;charset=utf-8' }) },
      { ...preview(), kind: 'export', format: 'json', filename: 'jellybox-csv.json', blob: new Blob(['[]'], { type: 'text/plain' }) },
      { ...preview(), kind: 'export', format: 'csv', filename: 'jellybox-csv.csv', blob: new Blob([], { type: 'text/csv;charset=utf-8' }) },
    ]
    const huge = new Blob(['x'], { type: 'application/json;charset=utf-8' })
    Object.defineProperty(huge, 'size', { value: MAX_EXPORT_BYTES + 1 })
    invalid.push({ ...preview(), kind: 'export', format: 'json', filename: 'jellybox-csv.json', blob: huge })
    for (const value of invalid) expect(isCsvWorkerResponse(response(value))).toBe(false)
  })
})
