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
    for (const action of ['preview', 'find-duplicates', 'export-csv', 'export-tsv', 'export-json', 'export-duplicates'] as const) {
      for (const source of ['__proto__,constructor\n001,900719925474099312345', 'id,value\r\n', 'id,value\n001,\n002, \n003,keep\n001,']) {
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

  it('rejects inconsistent or unbounded duplicate groups and record numbers, and enforces the distinct report Blob contract', async () => {
    const result = await processCsv({
      tool: 'csv', file: new File(['id\nb\na\na\nb\nb\nunique'], 'groups.csv'),
      action: 'export-duplicates', settings: DEFAULT_CSV_SETTINGS,
    }, () => {})
    if (result.kind !== 'duplicate-export') throw new Error('Expected duplicate report metadata')
    expect(isCsvWorkerResponse({ id: 1, tool: 'csv', kind: 'stage', stage: 'finding' })).toBe(true)
    const { duplicates } = result
    const [first, second] = duplicates.groups
    if (!first || !second) throw new Error('Expected two duplicate groups')
    const invalid = [
      null, {}, { ...duplicates, groupCount: 4 }, { ...duplicates, repeatedRows: 7 },
      { ...duplicates, extraOccurrences: 1 }, { ...duplicates, renderedCells: 1 },
      { ...duplicates, truncatedCells: 3 }, { ...duplicates, groups: [] },
      { ...duplicates, groups: [...duplicates.groups, first] },
      { ...duplicates, groups: [null, second] },
      { ...duplicates, groups: [{ ...first, count: 1 }, second] },
      { ...duplicates, groups: [{ ...first, count: 3.5 }, second] },
      { ...duplicates, groups: [{ ...first, values: ['x'.repeat(257)] }, second] },
      { ...duplicates, groups: [{ ...first, values: ['x', 'extra'] }, second] },
      { ...duplicates, groups: [{ ...first, records: [2, 5] }, second] },
      { ...duplicates, groups: [{ ...first, records: [2, 5, 6, 7] }, second] },
      { ...duplicates, groups: [{ ...first, records: [1, 5, 6] }, second] },
      { ...duplicates, groups: [{ ...first, records: [2, 6, 5] }, second] },
      { ...duplicates, groups: [{ ...first, records: [2, 2, 6] }, second] },
      { ...duplicates, groups: [{ ...first, records: [2, 5, 8] }, second] },
      { ...duplicates, groups: [{ ...first, records: [2, 5, '6'] }, second] },
      { ...duplicates, groups: [first, { ...second, records: [3, 5] }] },
      { ...duplicates, groups: [second, first] },
      { ...duplicates, groups: [{ ...first, count: 2, records: [2, 5] }, second] },
    ]
    for (const value of invalid) expect(isCsvWorkerResponse(response({ ...result, duplicates: value }))).toBe(false)
    const huge = new Blob(['x'], { type: 'application/json;charset=utf-8' })
    Object.defineProperty(huge, 'size', { value: MAX_EXPORT_BYTES + 1 })
    for (const value of [
      { ...result, kind: 'duplicates' },
      { ...result, duplicates: undefined },
      { ...result, filename: 'jellybox-csv.json' },
      { ...result, filename: '../report.json' },
      { ...result, format: 'tsv' },
      { ...result, blob: new Blob(['{}'], { type: 'text/plain' }) },
      { ...result, blob: new Blob([], { type: 'application/json;charset=utf-8' }) },
      { ...result, blob: huge },
    ]) expect(isCsvWorkerResponse(response(value))).toBe(false)
  })
})
