import { describe, expect, it } from 'vitest'
import { processCsv } from './core'
import { DEFAULT_CSV_SETTINGS, MAX_EXPORT_BYTES } from './model'
import type { CsvResult } from './model'
import { isCsvWorkerResponse } from './protocol'

const preview = (): CsvResult => ({
  kind: 'preview',
  counts: { sourceRows: 1, matchedRows: 1, duplicatesRemoved: 0, outputRows: 1 },
  sourceProfile: [{ empty: 0, nonempty: 1, whitespaceOnly: 0 }],
  preview: { headers: ['id'], rows: [['001']], renderedCells: 2, truncatedCells: 0 },
})
const response = (result: unknown) => ({ id: 1, tool: 'csv', kind: 'result', result })

describe('bounded CSV worker messages', () => {
  it('accepts actual preview and full Blob outputs from the core', async () => {
    for (const action of ['preview', 'export-csv', 'export-tsv', 'export-json'] as const) {
      for (const source of ['__proto__,constructor\n001,900719925474099312345', 'id,value\r\n', 'id,value\n001,\n002, \n003,keep']) {
        const result = await processCsv({
          tool: 'csv', file: new File([source], 'synthetic.csv'),
          settings: { ...DEFAULT_CSV_SETTINGS, filter: { column: null, query: 'keep', caseSensitive: true } }, action,
        }, () => {})
        expect(isCsvWorkerResponse(response(result))).toBe(true)
      }
    }
  })

  it.each([
    undefined, null, {}, [], [null], new Array<unknown>(1),
    [{ empty: 0, nonempty: 1, whitespaceOnly: 0 }, { empty: 0, nonempty: 1, whitespaceOnly: 0 }],
    [{ empty: -1, nonempty: 1, whitespaceOnly: 0 }],
    [{ empty: 0.5, nonempty: 0.5, whitespaceOnly: 0 }],
    [{ empty: 0, nonempty: Number.NaN, whitespaceOnly: 0 }],
    [{ empty: 0, nonempty: 100_001, whitespaceOnly: 0 }],
    [{ empty: 1, nonempty: 1, whitespaceOnly: 0 }],
    [{ empty: 0, nonempty: 0, whitespaceOnly: 0 }],
    [{ empty: 1, nonempty: 0, whitespaceOnly: 1 }],
    [{ empty: 0, nonempty: 1, whitespaceOnly: -1 }],
    [{ empty: 0, nonempty: 1 }],
  ])('rejects missing, misaligned or inconsistent source column counts %j', (sourceProfile) => {
    expect(isCsvWorkerResponse(response({ ...preview(), sourceProfile }))).toBe(false)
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
      { ...preview(), kind: 'export', format: 'tsv', filename: 'jellybox-csv.csv', blob: new Blob(['x'], { type: 'text/tab-separated-values;charset=utf-8' }) },
      { ...preview(), kind: 'export', format: 'tsv', filename: 'jellybox-csv.tsv', blob: new Blob(['x'], { type: 'text/csv;charset=utf-8' }) },
      { ...preview(), kind: 'export', format: 'csv', filename: 'jellybox-csv.tsv', blob: new Blob(['x'], { type: 'text/tab-separated-values;charset=utf-8' }) },
      { ...preview(), kind: 'export', format: 'json', filename: 'jellybox-csv.json', blob: new Blob(['[]'], { type: 'text/plain' }) },
      { ...preview(), kind: 'export', format: 'csv', filename: 'jellybox-csv.csv', blob: new Blob([], { type: 'text/csv;charset=utf-8' }) },
    ]
    const huge = new Blob(['x'], { type: 'application/json;charset=utf-8' })
    Object.defineProperty(huge, 'size', { value: MAX_EXPORT_BYTES + 1 })
    invalid.push({ ...preview(), kind: 'export', format: 'json', filename: 'jellybox-csv.json', blob: huge })
    for (const value of invalid) expect(isCsvWorkerResponse(response(value))).toBe(false)
  })
})
