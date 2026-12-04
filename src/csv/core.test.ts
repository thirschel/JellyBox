import { afterEach, describe, expect, it, vi } from 'vitest'
import { MAX_FILE_BYTES } from '../files/core'
import {
  exportCsv, exportCsvDuplicates, exportJson, findCsvDuplicates, parseCsv, previewCsv,
  previewCsvDuplicates, processCsv, profileCsv, transformCsv,
} from './core'
import {
  DEFAULT_CSV_SETTINGS, MAX_CSV_CELLS, MAX_CSV_CELL_UNITS, MAX_CSV_COLUMNS, MAX_CSV_HEADER_UNITS,
  MAX_CSV_ROWS, MAX_DUPLICATE_PREVIEW_RECORDS, MAX_EXPORT_BYTES, MAX_PREVIEW_CELLS, MAX_PREVIEW_ROWS, MAX_PREVIEW_UNITS,
  validateCsvOperation, validateCsvSettings,
} from './model'
import type { CsvData, CsvDelimiter, CsvSettings, CsvStage } from './model'

const encode = (text: string) => new TextEncoder().encode(text)
const parse = (text: string, delimiter: CsvDelimiter = ',') => parseCsv(encode(text), delimiter)
const settings = (overrides: Partial<CsvSettings> = {}): CsvSettings => ({ ...DEFAULT_CSV_SETTINGS, ...overrides })

afterEach(() => vi.unstubAllGlobals())

describe('strict, string-preserving CSV and TSV parsing', () => {
  it('preserves quotes, embedded separators/newlines, whitespace, Unicode, leading zeros and large IDs', () => {
    const text = '\uFEFF id ,name,note\r\n00001,"Zo\u00eb, \u6771\u4eac","line 1\r\nline 2 ""quoted"""\r\n900719925474099312345, TRUE , \t \r\n'
    expect(parse(text)).toEqual({
      headers: [' id ', 'name', 'note'],
      rows: [
        ['00001', 'Zo\u00eb, \u6771\u4eac', 'line 1\r\nline 2 "quoted"'],
        ['900719925474099312345', ' TRUE ', ' \t '],
      ],
    })
    expect(parse('a\tb\r"one\ttwo"\t"line\rbreak"\r', '\t')).toEqual({
      headers: ['a', 'b'], rows: [['one\ttwo', 'line\rbreak']],
    })
  })

  it('removes exactly one leading BOM and preserves BOM characters elsewhere', () => {
    expect(parse('\uFEFF\uFEFFid,value\n\uFEFF001,a\uFEFFb')).toEqual({
      headers: ['\uFEFFid', 'value'], rows: [['\uFEFF001', 'a\uFEFFb']],
    })
  })

  it.each([
    [0xff], [0xc0, 0x80], [0xe2, 0x82], [0xed, 0xa0, 0x80], [0xff, 0xfe, 0x61, 0],
  ])('rejects invalid UTF-8 bytes %j instead of replacing them', (...bytes) => {
    expect(() => parseCsv(Uint8Array.from(bytes), ',')).toThrow('not valid UTF-8')
  })

  it.each(['', '\uFEFF', '\n', '\r\n'])('rejects empty or BOM-only input %j with header guidance', (input) => {
    expect(() => parse(input)).toThrow('first row')
  })

  it('supports header-only files without manufacturing an empty data row', async () => {
    const data = parse('id,value\r\n')
    expect(data).toEqual({ headers: ['id', 'value'], rows: [] })
    expect(await exportCsv(data, false).text()).toBe('"id","value"\r\n')
    expect(await exportCsv(data, false, '\t').text()).toBe('"id"\t"value"\r\n')
    expect(await exportJson(data).text()).toBe('[]')
  })

  it('does not skip blank or whitespace-only records; a final terminator adds no row', () => {
    expect(parse('value\n""\n \n\n').rows).toEqual([[''], [' '], ['']])
    expect(() => parse('a,b\n\n')).toThrow(/Row 2, column 2.*Blank rows are not skipped/)
    expect(parse('a,b\n,\n').rows).toEqual([['', '']])
  })

  it.each(['\r\n', '\n', '\r'])('detects %j record endings while ignoring quoted header newlines and escaped quotes', (newline) => {
    expect(parse(`"head\n""quoted""",other${newline}"value\r\nwith\nlines",ok${newline}`)).toEqual({
      headers: ['head\n"quoted"', 'other'], rows: [['value\r\nwith\nlines', 'ok']],
    })
  })

  it('preserves CRLF files with quoted fields across the 1 MiB line-ending sample boundary', () => {
    const pad = 'x'.repeat(15_000)
    const rows = Array.from({ length: 69 }, () => `"${pad}",ok`).join('\r\n')
    const last = `${'y'.repeat(13_000)}${'\r'.repeat(80)}${'tail'.repeat(100)}`
    const result = parse(`a,b\r\n${rows}\r\n"${last}",ok`)
    expect(result.headers).toEqual(['a', 'b'])
    expect(result.rows).toHaveLength(70)
    expect(result.rows.at(-1)).toEqual([last, 'ok'])
    expect(result.rows[0]).toEqual([pad, 'ok'])
  })

  it.each(['id\r\n1\n2\r\n', 'id\n1\r2\n', 'id\r1\n2\r', 'id\n1\r\n2\n'])(
    'rejects mixed record endings in one-column input %j instead of exporting merged values',
    async (input) => {
      await expect(processCsv({
        tool: 'csv', file: new File([input], 'mixed.csv'), action: 'export-json', settings: settings(),
      }, vi.fn())).rejects.toThrow(/Row \d+, column 1.*mixed record endings.*consistent CRLF, LF, or CR/)
    },
  )

  it.each([
    ['header', `"id,value\n${'a,b\n'.repeat(70)}`, /Row 1, column 1.*malformed quoted/],
    ['cell', `a,b\r\nx,"${'v'.repeat(MAX_CSV_CELL_UNITS + 1)}\r\r\r`, /Row 2, column 2.*malformed quoted/],
  ])('reports %s quote syntax errors before misleading field-length errors', (_kind, input, message) => {
    expect(() => parse(input)).toThrow(message)
  })

  it('reports ragged width errors without counting previous rows as if they had the extra columns', () => {
    const input = `a,b\n${'1,2\n'.repeat(10_000)}${Array(100).fill('x').join(',')}`
    expect(() => parse(input)).toThrow(/Row 10002, column 3.*found 100 fields.*header has 2/)
  })

  it.each([
    ['a,\nx,y', /Row 1, column 2.*empty/],
    ['a," \t "\nx,y', /Row 1, column 2.*whitespace-only/],
    ['a,a\nx,y', /Row 1, column 2.*duplicate.*column 1/],
    ['a,b\nx', /Row 2, column 2.*found 1 fields.*header has 2/],
    ['a,b\nx,y,z', /Row 2, column 3.*found 3 fields.*header has 2/],
    ['a,b\nx,"unterminated', /Row 2, column 2.*malformed quoted/],
    ['a,b,c\nx,"bad"tail,z', /Row 2, column 2.*malformed quoted/],
    ['a,b,c\nx,b"ad,z', /Row 2, column 2.*quote this entire/],
    ['a,b\n"x" ,y', /Row 2, column 1.*closing quote/],
    ['a,b\nx,"y" ', /Row 2, column 2.*malformed quoted/],
    ['a,b\nok,row\n"bad', /Row 3, column 1.*malformed quoted/],
  ])('rejects malformed or ambiguous input %j with row/column guidance', (input, message) => {
    expect(() => parse(input)).toThrow(message)
  })

  it('keeps distinct header strings, including case/whitespace and prototype-looking keys', async () => {
    const data = parse('__proto__,constructor,toString,A,a, a \nx,y,z,1,2,3')
    const json: unknown = JSON.parse(await exportJson(data).text())
    expect(json).toEqual([JSON.parse('{"__proto__":"x","constructor":"y","toString":"z","A":"1","a":"2"," a ":"3"}')])
    if (!Array.isArray(json)) throw new Error('Expected JSON records')
    expect(Object.hasOwn(json[0], '__proto__')).toBe(true)
    expect(Object.getPrototypeOf(json[0])).toBe(Object.prototype)
    expect(Object.getPrototypeOf({})).toBe(Object.prototype)
  })
})

describe('parse-time bounds', () => {
  it('rejects oversized byte input before decoding', () => {
    expect(() => parseCsv(new Uint8Array(MAX_FILE_BYTES + 1), ',')).toThrow('16 MiB')
  })

  it('accepts 100,000 rows and aborts on the next row before inspecting the remaining malformed input', () => {
    const input = `id\n${'001\n'.repeat(MAX_CSV_ROWS)}`
    expect(parse(input).rows).toHaveLength(MAX_CSV_ROWS)
    expect(() => parse(`${input}overflow\n"unterminated`)).toThrow(/Row 100002.*100,000 data rows/)
  })

  it('accepts 200 columns and rejects an extra header before retaining data', () => {
    const headers = Array.from({ length: MAX_CSV_COLUMNS }, (_, i) => `c${i}`).join(',')
    expect(parse(`${headers}\n${Array(MAX_CSV_COLUMNS).fill('v').join(',')}`).rows[0]).toHaveLength(MAX_CSV_COLUMNS)
    expect(() => parse(`${headers},extra\nbad`)).toThrow(/Row 1, column 201.*200 columns/)
  })

  it('accepts 1,000,000 data cells and aborts before storing an additional row', () => {
    const columns = 100
    const header = Array.from({ length: columns }, (_, i) => `c${i}`).join(',')
    const row = Array(columns).fill('v').join(',')
    const input = `${header}\n${`${row}\n`.repeat(MAX_CSV_CELLS / columns)}`
    expect(parse(input).rows).toHaveLength(10_000)
    expect(() => parse(`${input}${row}\n"unterminated`)).toThrow(/Row 10002.*1,000,000 data cells/)
  })

  it('bounds headers and cells by UTF-16 code units, inclusively', () => {
    const header = '\u{1f34a}'.repeat(MAX_CSV_HEADER_UNITS / 2)
    const cell = '\u{1f34a}'.repeat(MAX_CSV_CELL_UNITS / 2)
    expect(parse(`${header}\n${cell}`)).toEqual({ headers: [header], rows: [[cell]] })
    expect(() => parse(`${header}x\nvalue`)).toThrow(/Row 1, column 1.*256 UTF-16/)
    expect(() => parse(`id\n${cell}x`)).toThrow(/Row 2, column 1.*16,384 UTF-16/)
  })

  it('accepts a maximum-width header record with maximum-length heavily escaped names', () => {
    const headers = Array.from({ length: MAX_CSV_COLUMNS }, (_, index) => `${'"'.repeat(253)}${String(index).padStart(3, '0')}`)
    const source = headers.map((header) => `"${header.replaceAll('"', '""')}"`).join(',')
    expect(parse(`${source}\r\n`)).toEqual({ headers, rows: [] })
  })
})

describe('read-only full-source column profiling', () => {
  it.each([',', '\t'] as const)('distinguishes empty from whitespace-only %j fields without changing raw strings', (delimiter) => {
    const headers = [' id ', 'value', 'note']
    const rows = [
      ['001', '', ' '],
      ['900719925474099312345', ' \t ', '\r\n'],
      ['0', '\u00a0', '\u200b'],
      ['=1', '\uFEFF', 'false'],
      ['"quoted"', 'null', '000'],
    ]
    const source = [headers, ...rows].map((row) => row.map((value) => `"${value.replaceAll('"', '""')}"`).join(delimiter)).join('\r\n')
    const data = parse(source, delimiter)
    expect(profileCsv(data)).toEqual([
      { empty: 0, nonempty: 5, whitespaceOnly: 0 },
      { empty: 1, nonempty: 4, whitespaceOnly: 3 },
      { empty: 0, nonempty: 5, whitespaceOnly: 2 },
    ])
    expect(data).toEqual({ headers, rows })
  })

  it.each([',', '\t'] as const)('returns zero counts for every header-only %j column', async (delimiter) => {
    const result = await processCsv({
      tool: 'csv', file: new File([`id${delimiter}value\r\n`], 'headers.csv'),
      action: 'preview', settings: settings({ delimiter }),
    }, vi.fn())
    expect(result.sourceProfile).toEqual([
      { empty: 0, nonempty: 0, whitespaceOnly: 0 },
      { empty: 0, nonempty: 0, whitespaceOnly: 0 },
    ])
    expect(result.counts.sourceRows).toBe(0)
    expect(result.preview.rows).toEqual([])
  })

  it('counts rows beyond the wide-table preview and classifies full values before clipping', async () => {
    const headers = Array.from({ length: 20 }, (_, index) => `c${index}`)
    const rows = Array.from({ length: 150 }, (_, index) => [
      index < 100 ? (index === 0 ? ' '.repeat(400) : '001') : '',
      index === 149 ? '\u200b' : '',
      ...Array<string>(18).fill('value'),
    ])
    const result = await processCsv({
      tool: 'csv', file: new File([[headers, ...rows].map((row) => row.join(',')).join('\n')], 'wide.csv'),
      action: 'preview', settings: settings(),
    }, vi.fn())
    expect(result.counts.sourceRows).toBe(150)
    expect(result.sourceProfile).toHaveLength(20)
    expect(result.sourceProfile.slice(0, 2)).toEqual([
      { empty: 50, nonempty: 100, whitespaceOnly: 1 },
      { empty: 149, nonempty: 1, whitespaceOnly: 0 },
    ])
    expect(result.preview.rows).toHaveLength(99)
    expect(result.preview.renderedCells).toBe(MAX_PREVIEW_CELLS)
    expect(result.preview.truncatedCells).toBe(1)
  })

  it.each(['001', 'absent'])('profiles source rows before filter %j, deduplication and sorting for previews and unchanged exports', async (query) => {
    const file = new File(['id,value\n002,\n001, \n001, \n003,keep\n004,'], 'source.csv')
    for (const action of ['preview', 'export-csv', 'export-tsv', 'export-json'] as const) {
      const result = await processCsv({
        tool: 'csv', file, action, settings: settings({
          filter: { column: 0, query, caseSensitive: true },
          deduplicate: true, sort: { column: 0, direction: 'desc' },
        }),
      }, vi.fn())
      expect(result.sourceProfile).toEqual([
        { empty: 0, nonempty: 5, whitespaceOnly: 0 },
        { empty: 2, nonempty: 3, whitespaceOnly: 2 },
      ])
      expect(result.counts).toEqual({
        sourceRows: 5, matchedRows: query === '001' ? 2 : 0,
        duplicatesRemoved: query === '001' ? 1 : 0, outputRows: query === '001' ? 1 : 0,
      })
      expect(result.preview.rows).toEqual(query === '001' ? [['001', ' ']] : [])
      if (result.kind === 'export') {
        const delimiter = result.format === 'tsv' ? '\t' : ','
        expect(await result.blob.text()).toBe(result.format === 'json'
          ? query === '001' ? '[{"id":"001","value":" "}]' : '[]'
          : `"id"${delimiter}"value"\r\n${query === '001' ? `"001"${delimiter}" "\r\n` : ''}`)
      }
    }
  })
})

describe('deterministic text transformations', () => {
  const data = parse('id,value\n01,Beta\n02,alpha\n03,ALPHA\n04,alpha\n02,alpha\n05,  alpha  ')

  it('filters globally or by explicit column, with labelled case-sensitive/insensitive semantics', () => {
    expect(transformCsv(data, settings({ filter: { column: null, query: '02', caseSensitive: true } })).data.rows)
      .toEqual([['02', 'alpha'], ['02', 'alpha']])
    expect(transformCsv(data, settings({ filter: { column: 1, query: 'ALPHA', caseSensitive: true } })).data.rows)
      .toEqual([['03', 'ALPHA']])
    expect(transformCsv(data, settings({ filter: { column: 1, query: 'ALPHA', caseSensitive: false } })).counts.matchedRows).toBe(5)
    expect(transformCsv(data, settings({ filter: { column: null, query: '  ', caseSensitive: false } })).data.rows)
      .toEqual([['05', '  alpha  ']])
  })

  it('applies filter, exact-row deduplication (keep first), then stable lexical sort without coercion', () => {
    const transformed = transformCsv(data, settings({
      filter: { column: 1, query: 'alpha', caseSensitive: false },
      deduplicate: true,
      sort: { column: 1, direction: 'asc' },
    }))
    expect(transformed).toEqual({
      data: { headers: ['id', 'value'], rows: [['05', '  alpha  '], ['03', 'ALPHA'], ['02', 'alpha'], ['04', 'alpha']] },
      counts: { sourceRows: 6, matchedRows: 5, duplicatesRemoved: 1, outputRows: 4 },
    })
    expect(transformCsv(parse('key,order\n2,first\n10,second\n2,third'), settings({ sort: { column: 0, direction: 'asc' } })).data.rows)
      .toEqual([['10', 'second'], ['2', 'first'], ['2', 'third']])
    expect(transformCsv(parse('key,order\n2,first\n10,second\n2,third'), settings({ sort: { column: 0, direction: 'desc' } })).data.rows)
      .toEqual([['2', 'first'], ['2', 'third'], ['10', 'second']])
    expect(data.rows[0]).toEqual(['01', 'Beta'])
  })

  it('uses collision-free exact row keys and never deduplicates merely by the sort/filter column', () => {
    const input = parse('a,b\n"a,b",c\na,"b,c"\n"a,b",c')
    expect(transformCsv(input, settings({ deduplicate: true })).data.rows).toEqual([['a,b', 'c'], ['a', 'b,c']])
  })

  it('supports no matches while retaining the header and exact counts', () => {
    const result = transformCsv(data, settings({ filter: { column: null, query: 'missing', caseSensitive: true }, deduplicate: true }))
    expect(result.counts).toEqual({ sourceRows: 6, matchedRows: 0, duplicatesRemoved: 0, outputRows: 0 })
    expect(result.data).toEqual({ headers: data.headers, rows: [] })
  })

  it('rejects stale columns rather than quietly filtering/sorting on missing data', () => {
    expect(() => transformCsv(data, settings({ filter: { column: 2, query: '', caseSensitive: false } }))).toThrow('selected column is not in this file')
    expect(() => transformCsv(data, settings({ sort: { column: 2, direction: 'asc' } }))).toThrow('selected column is not in this file')
  })
})

describe('read-only exact source duplicate reports', () => {
  it('uses the deduplicator comparison, excludes the header, and orders groups by first occurrence rather than first repeat', () => {
    const data = parse('a,b\n"a,b",c\na,"b,c"\na,b\na,"b,c"\n"a,b",c\na,b')
    const original = structuredClone(data)
    expect(findCsvDuplicates(data)).toEqual([
      { values: ['a,b', 'c'], count: 2, records: [2, 6] },
      { values: ['a', 'b,c'], count: 2, records: [3, 5] },
      { values: ['a', 'b'], count: 2, records: [4, 7] },
    ])
    expect(transformCsv(data, settings({ deduplicate: true })).data.rows)
      .toEqual(findCsvDuplicates(data).map((group) => group.values))
    expect(data).toEqual(original)
  })

  it.each([',', '\t'] as const)('compares parsed %j values without trimming, coercion, normalization, or counting embedded newlines as records', async (delimiter) => {
    const rows = [
      ['001', 'left,right\tvalue', 'line 1\r\nline 2\n"quoted"'],
      ['1', 'left,right\tvalue', 'line 1\r\nline 2\n"quoted"'],
      ['001', 'left,right\tvalue', 'line 1\r\nline 2\n"quoted"'],
      [' 001', '', ''],
      ['001 ', '', ''],
      ['\u00e9', '', ''],
      ['e\u0301', '', ''],
      ['\u00e9', '', ''],
      [' ', '', ''],
      ['\u00a0', '', ''],
      ['\u200b', '', ''],
      ['001', 'Left,right\tvalue', 'line 1\r\nline 2\n"quoted"'],
      ['', '', ''],
      ['', '', ''],
    ]
    const line = (row: string[]) => row.map((value) => `"${value.replaceAll('"', '""')}"`).join(delimiter)
    const lines = rows.map(line)
    lines[0] = lines[0]!.replace('"001"', '001')
    lines[12] = [delimiter, delimiter].join('')
    const source = `id${delimiter}value${delimiter}note\r\n${lines.join('\r\n')}\r\n`
    const result = await processCsv({
      tool: 'csv', file: new File([source], 'source.csv'), action: 'export-duplicates', settings: settings({ delimiter }),
    }, vi.fn())
    if (result.kind !== 'duplicate-export') throw new Error('Expected the complete duplicate report')
    const groups = [
      { values: rows[0], count: 2, records: [2, 4] },
      { values: rows[5], count: 2, records: [7, 9] },
      { values: rows[12], count: 2, records: [14, 15] },
    ]
    expect(result.duplicates).toMatchObject({ groupCount: 3, repeatedRows: 6, extraOccurrences: 3, groups })
    expect(JSON.parse(await result.blob.text())).toEqual({
      headers: ['id', 'value', 'note'], sourceRows: rows.length,
      recordNumbering: '1-based logical CSV records; header is record 1; embedded newlines do not increment record numbers',
      groupCount: 3, repeatedRows: 6, extraOccurrences: 3, groups,
    })
    expect(result.filename).toBe('jellybox-csv-duplicates.json')
    expect(result.blob.type).toBe('application/json;charset=utf-8')
  })

  it('reports all groups beyond both previews and all original values despite filters, removal, sort, and formula prefixing', async () => {
    const headers = ['id', 'note', ...Array.from({ length: 18 }, (_, index) => `c${index}`)]
    const rows = Array.from({ length: 140 }, (_, index) => [
      String(index).padStart(3, '0'),
      index === 0 || index === 139 ? `${'x'.repeat(254)}\u{1f34a}\t"quoted"\r\n${'z'.repeat(400)}` : `=value-${index}`,
      ...Array<string>(18).fill(''),
    ])
    const sourceRows = [...rows, ...rows.toReversed()]
    const source = [headers, ...sourceRows].map((row) => row.map((value) => `"${value.replaceAll('"', '""')}"`).join(',')).join('\r\n')
    const file = new File([source], 'wide.csv')
    const changed = settings({
      filter: { column: 0, query: 'missing', caseSensitive: true },
      deduplicate: true, sort: { column: 0, direction: 'desc' }, escapeFormulas: true,
    })
    for (const action of ['find-duplicates', 'export-duplicates'] as const) {
      const stages: CsvStage[] = []
      const result = await processCsv({ tool: 'csv', file, action, settings: changed }, (stage) => stages.push(stage))
      if (result.kind !== 'duplicates' && result.kind !== 'duplicate-export') throw new Error('Expected duplicate metadata')
      expect(stages).toEqual(['reading', 'parsing', 'finding', 'transforming', ...(action === 'export-duplicates' ? ['exporting'] : [])])
      expect(result.counts).toEqual({ sourceRows: 280, matchedRows: 0, duplicatesRemoved: 0, outputRows: 0 })
      expect(result.sourceProfile).toEqual(profileCsv({ headers, rows: sourceRows }))
      expect(result.preview.rows).toEqual([])
      expect(result.duplicates).toMatchObject({ groupCount: 140, repeatedRows: 280, extraOccurrences: 140, truncatedCells: 1 })
      expect(result.duplicates.groups).toHaveLength(89)
      expect(result.duplicates.renderedCells).toBe(1980)
      expect(result.duplicates.groups[0]).toEqual({
        values: ['000', `${'x'.repeat(254)}\u2026`, ...Array<string>(18).fill('')], count: 2, records: [2, 281],
      })
      if (result.kind === 'duplicates') expect('blob' in result).toBe(false)
      else {
        const report = JSON.parse(await result.blob.text())
        expect(report.groups).toEqual(rows.map((values, index) => ({ values, count: 2, records: [index + 2, 281 - index] })))
        expect(report.groups.at(-1)).toEqual({ values: rows[139], count: 2, records: [141, 142] })
      }
    }
    const before = await processCsv({ tool: 'csv', file, action: 'export-tsv', settings: changed }, vi.fn())
    await processCsv({ tool: 'csv', file, action: 'find-duplicates', settings: changed }, vi.fn())
    const after = await processCsv({ tool: 'csv', file, action: 'export-tsv', settings: changed }, vi.fn())
    if (before.kind !== 'export' || after.kind !== 'export') throw new Error('Expected unchanged data exports')
    expect(await before.blob.text()).toBe('"id"\t"note"\t' + headers.slice(2).map((value) => `"${value}"`).join('\t') + '\r\n')
    expect(await after.blob.arrayBuffer()).toEqual(await before.blob.arrayBuffer())
  })

  it.each(['id,value\r\n', 'id,value\n001,a\n1,a'])('returns a complete empty report for header-only or unique input %j', async (source) => {
    const result = await processCsv({
      tool: 'csv', file: new File([source], 'unique.csv'), action: 'export-duplicates', settings: settings(),
    }, vi.fn())
    if (result.kind !== 'duplicate-export') throw new Error('Expected an empty duplicate report')
    expect(result.duplicates).toEqual({ groupCount: 0, repeatedRows: 0, extraOccurrences: 0, groups: [], renderedCells: 4, truncatedCells: 0 })
    expect(JSON.parse(await result.blob.text()).groups).toEqual([])
  })

  it('bounds displayed occurrence lists while exporting all 100,000 records at the inclusive row/cell limits', async () => {
    const row = Array<string>(10).fill('001').join(',')
    const source = `${Array.from({ length: 10 }, (_, index) => `c${index}`).join(',')}\n${`${row}\n`.repeat(MAX_CSV_ROWS)}`
    const file = new File([source], 'maximum.csv')
    const result = await processCsv({ tool: 'csv', file, action: 'export-duplicates', settings: settings() }, vi.fn())
    if (result.kind !== 'duplicate-export') throw new Error('Expected all source occurrences')
    expect(result.duplicates).toMatchObject({ groupCount: 1, repeatedRows: MAX_CSV_ROWS, extraOccurrences: MAX_CSV_ROWS - 1 })
    expect(result.duplicates.groups[0]!.records).toEqual(Array.from({ length: MAX_DUPLICATE_PREVIEW_RECORDS }, (_, index) => index + 2))
    expect(JSON.parse(await result.blob.text()).groups[0].records).toEqual(Array.from({ length: MAX_CSV_ROWS }, (_, index) => index + 2))
    await expect(processCsv({
      tool: 'csv', file: new File([source, row, '\n"unterminated'], 'overflow.csv'), action: 'find-duplicates', settings: settings(),
    }, vi.fn())).rejects.toThrow(/Row 100002.*100,000 data rows/)
  }, 15_000)

  it.each(['find-duplicates', 'export-duplicates'] as const)('rejects invalid input for %s rather than returning an empty report', async (action) => {
    for (const source of [new Uint8Array([0xff]), encode('a,b\nx,"bad'), encode(`id\n${'x'.repeat(MAX_CSV_CELL_UNITS + 1)}`)]) {
      await expect(processCsv({ tool: 'csv', file: new File([source], 'invalid.csv'), action, settings: settings() }, vi.fn())).rejects.toThrow()
    }
    const file = new File(['id\n001'], 'oversized.csv')
    Object.defineProperty(file, 'size', { value: MAX_FILE_BYTES + 1 })
    await expect(processCsv({ tool: 'csv', file, action, settings: settings() }, vi.fn())).rejects.toThrow('16 MiB')
  })

  it('counts exact UTF-8 report bytes, accepting 32 MiB and rejecting the next byte without a partial report', () => {
    const rows = Array.from({ length: 342 }, (_, index) => [
      index === 341 ? 'tail' : `${String(index).padStart(4, '0')}${'\u0000'.repeat(MAX_CSV_CELL_UNITS - 4)}`,
    ])
    const data = { headers: ['value'], rows: [...rows, ...rows] }
    const groups = findCsvDuplicates(data)
    const padding = MAX_EXPORT_BYTES - exportCsvDuplicates(data, groups).size
    expect(padding).toBeGreaterThan(0)
    rows.at(-1)![0] += `${'\u0000'.repeat(Math.floor(padding / 6))}${'x'.repeat(padding % 6)}`
    expect(rows.at(-1)![0]!.length).toBeLessThanOrEqual(MAX_CSV_CELL_UNITS)
    expect(encode(`value\n${data.rows.map((row) => row[0]).join('\n')}`).byteLength).toBeLessThan(MAX_FILE_BYTES)
    expect(exportCsvDuplicates(data, groups).size).toBe(MAX_EXPORT_BYTES)
    rows.at(-1)![0] += 'x'
    expect(() => exportCsvDuplicates(data, groups)).toThrow('complete duplicate report exceeds 32 MiB')
    expect(previewCsvDuplicates(groups, 1).groups).toHaveLength(MAX_PREVIEW_ROWS)
  }, 15_000)
})

describe('bounded previews and complete local exports', () => {
  it('limits rows and all rendered cells including headers, clipping only preview values without splitting surrogate pairs', () => {
    const data: CsvData = {
      headers: Array.from({ length: 20 }, (_, i) => `h${i}`),
      rows: Array.from({ length: 150 }, () => Array<string>(20).fill('value')),
    }
    data.rows[0]![0] = `${'a'.repeat(254)}\u{1f34a}${'z'.repeat(100)}`
    const preview = previewCsv(data)
    expect(preview.rows).toHaveLength(99)
    expect(preview.renderedCells).toBe(MAX_PREVIEW_CELLS)
    expect(preview.rows[0]![0]).toBe(`${'a'.repeat(254)}\u2026`)
    expect(preview.rows[0]![0]!.length).toBeLessThanOrEqual(MAX_PREVIEW_UNITS)
    expect(preview.truncatedCells).toBe(1)
    expect(data.rows).toHaveLength(150)
    expect(data.rows[0]![0]).toContain('\u{1f34a}')
    expect(previewCsv({ headers: ['a'], rows: Array.from({ length: 200 }, () => ['x']) }).rows).toHaveLength(MAX_PREVIEW_ROWS)
    expect(previewCsv({ headers: Array<string>(200).fill('h'), rows: Array.from({ length: 15 }, () => Array<string>(200).fill('x')) }).rows).toHaveLength(9)
  })

  it('exports every transformed row, including values after preview row 100 and full-length clipped cells', async () => {
    const records = Array.from({ length: 150 }, (_, i) => ({ id: String(i).padStart(5, '0'), value: i === 149 ? 'z'.repeat(500) : `value-${i}` }))
    const file = new File([`id,value\n${records.map(({ id, value }) => `${id},${value}`).join('\n')}`], 'synthetic.csv')
    const operation = { tool: 'csv', file, settings: settings() } as const
    const csv = await processCsv({ ...operation, action: 'export-csv' }, vi.fn())
    const tsv = await processCsv({ ...operation, action: 'export-tsv' }, vi.fn())
    const json = await processCsv({ ...operation, action: 'export-json' }, vi.fn())
    if (csv.kind !== 'export' || tsv.kind !== 'export' || json.kind !== 'export') throw new Error('Expected full export Blobs')
    expect(csv.preview.rows).toHaveLength(100)
    expect(csv.counts.outputRows).toBe(150)
    expect(csv.filename).toBe('jellybox-csv.csv')
    expect(csv.blob.type).toBe('text/csv;charset=utf-8')
    expect(await csv.blob.text()).toBe(`"id","value"\r\n${records.map(({ id, value }) => `"${id}","${value}"\r\n`).join('')}`)
    expect(tsv.filename).toBe('jellybox-csv.tsv')
    expect(tsv.blob.type).toBe('text/tab-separated-values;charset=utf-8')
    expect(await tsv.blob.text()).toBe(`"id"\t"value"\r\n${records.map(({ id, value }) => `"${id}"\t"${value}"\r\n`).join('')}`)
    expect(json.filename).toBe('jellybox-csv.json')
    expect(json.blob.type).toBe('application/json;charset=utf-8')
    expect(JSON.parse(await json.blob.text())).toEqual(records)
  })

  it('quotes CSV headers/values correctly, uses CRLF, and preserves empty cells and embedded newlines', async () => {
    const data = parse('"a""b",value\n"line\nbreak","comma, and ""quote"""\n,')
    expect(await exportCsv(data, false).text()).toBe('"a""b","value"\r\n"line\nbreak","comma, and ""quote"""\r\n"",""\r\n')
    expect(JSON.parse(await exportJson(data).text())).toEqual([{ 'a"b': 'line\nbreak', value: 'comma, and "quote"' }, { 'a"b': '', value: '' }])
    expect(parse(await exportCsv(data, false).text())).toEqual(data)
  })

  it.each([',', '\t'] as const)('exports explicit TSV independently of input %j, preserving quoted tabs, quotes, CRLF, BOM data and strings', async (delimiter) => {
    const data = {
      headers: ['\uFEFFid', 'tab\theader', 'quote"header', 'line\r\nheader', 'empty', 'kind'],
      rows: [
        ['00001', 'left\tright', '"quoted"', 'line1\r\nline2', '', 'null'],
        ['900719925474099312345', '\uFEFF', 'false', ' \t ', '', '001'],
      ],
    }
    const source = `\uFEFF${[data.headers, ...data.rows].map((row) => row.map((value) => `"${value.replaceAll('"', '""')}"`).join(delimiter)).join('\r\n')}\r\n`
    const result = await processCsv({
      tool: 'csv', file: new File([source], 'misleading.json', { type: 'application/json' }),
      action: 'export-tsv', settings: settings({ delimiter }),
    }, vi.fn())
    if (result.kind !== 'export') throw new Error('Expected a TSV export')
    const expected = '"\uFEFFid"\t"tab\theader"\t"quote""header"\t"line\r\nheader"\t"empty"\t"kind"\r\n'
      + '"00001"\t"left\tright"\t"""quoted"""\t"line1\r\nline2"\t""\t"null"\r\n'
      + '"900719925474099312345"\t"\uFEFF"\t"false"\t" \t "\t""\t"001"\r\n'
    expect(result.format).toBe('tsv')
    expect(result.filename).toBe('jellybox-csv.tsv')
    expect(result.blob.type).toBe('text/tab-separated-values;charset=utf-8')
    expect(new Uint8Array(await result.blob.arrayBuffer())).toEqual(encode(expected))
    expect(parse(await result.blob.text(), '\t')).toEqual(data)
  })

  it('exports the complete filtered, deduplicated and sorted TSV beyond both preview budgets without clipping values or the source profile', async () => {
    const headers = ['id', 'group', 'note', ...Array.from({ length: 17 }, (_, index) => `c${index}`)]
    const rows = Array.from({ length: 150 }, (_, index) => [
      String(index).padStart(5, '0'), index < 10 ? 'drop' : 'keep',
      index === 149 ? `\t"quoted"\r\n${'z'.repeat(500)}` : `value-${index}`, ...Array<string>(17).fill(''),
    ])
    const sourceRows = [...rows, rows[42]!]
    const line = (row: string[], delimiter: string) => `${row.map((value) => `"${value.replaceAll('"', '""')}"`).join(delimiter)}\r\n`
    const file = new File([[headers, ...sourceRows].map((row) => line(row, ',')).join('')], 'filtered.csv')
    const result = await processCsv({
      tool: 'csv', file, action: 'export-tsv', settings: settings({
        filter: { column: 1, query: 'keep', caseSensitive: true },
        deduplicate: true, sort: { column: 0, direction: 'desc' },
      }),
    }, vi.fn())
    if (result.kind !== 'export') throw new Error('Expected a TSV export')
    expect(result.counts).toEqual({ sourceRows: 151, matchedRows: 141, duplicatesRemoved: 1, outputRows: 140 })
    expect(result.sourceProfile[19]).toEqual({ empty: 151, nonempty: 0, whitespaceOnly: 0 })
    expect(result.preview.rows).toHaveLength(99)
    expect(result.preview.renderedCells).toBe(MAX_PREVIEW_CELLS)
    expect(result.preview.truncatedCells).toBe(1)
    expect(result.preview.rows[0]![2]).not.toBe(rows[149]![2])
    expect(await result.blob.text()).toBe([headers, ...rows.slice(10).reverse()].map((row) => line(row, '\t')).join(''))
  })

  it.each([',', '\t'] as const)('keeps formula-like headers and cells raw and changes only explicitly escaped %j exports', async (delimiter) => {
    const data = parse('"=header",value\n=1+1,+2\n-3,@name\n"\tformula","\rformula"\n  =spaced,plain')
    const raw = await exportCsv(data, false, delimiter).text()
    const escaped = await exportCsv(data, true, delimiter).text()
    expect(raw).toBe('"=header","value"\r\n"=1+1","+2"\r\n"-3","@name"\r\n"\tformula","\rformula"\r\n"  =spaced","plain"\r\n'.replaceAll(',', delimiter))
    expect(escaped).toBe('"\'=header","value"\r\n"\'=1+1","\'+2"\r\n"\'-3","\'@name"\r\n"\'\tformula","\'\rformula"\r\n"  =spaced","plain"\r\n'.replaceAll(',', delimiter))
    expect(JSON.parse(await exportJson(data).text())[0]).toEqual({ '=header': '=1+1', value: '+2' })
    expect(data.headers[0]).toBe('=header')
  })

  it('accounts UTF-8 bytes incrementally, allowing exactly 32 MiB and rejecting one more without a partial Blob', () => {
    const headers = Array.from({ length: 10 }, (_, i) => `${'h'.repeat(253)}${String(i).padStart(3, '0')}`)
    const emptyRow = Array<string>(headers.length).fill('')
    const rowBytes = encode(JSON.stringify(Object.fromEntries(headers.map((header) => [header, ''])))).byteLength
    const rowCount = Math.floor((MAX_EXPORT_BYTES - 1) / (rowBytes + 1))
    const rows = Array.from({ length: rowCount }, () => [...emptyRow])
    const padding = MAX_EXPORT_BYTES - (1 + rowCount * (rowBytes + 1))
    rows[0]![0] = `${'\u00e9'.repeat(Math.floor(padding / 2))}${'a'.repeat(padding % 2)}`
    expect(exportJson({ headers, rows }).size).toBe(MAX_EXPORT_BYTES)
    rows[0]![0] += 'x'
    expect(() => exportJson({ headers, rows })).toThrow('full export exceeds 32 MiB')
  }, 15_000)

  it('allows exactly 32 MiB of UTF-8 TSV bytes and rejects the first excess byte without a partial Blob', () => {
    const headers = ['id', 'value']
    const value = '\u00e9'.repeat(8192)
    const headerBytes = encode('"id"\t"value"\r\n').byteLength
    const rowBytes = encode(`"${value}"\t""\r\n`).byteLength
    const rowCount = Math.floor((MAX_EXPORT_BYTES - headerBytes) / rowBytes)
    const rows = Array.from({ length: rowCount }, () => [value, ''])
    const padding = MAX_EXPORT_BYTES - headerBytes - rowCount * rowBytes
    rows[0]![0] += `${'\u00e9'.repeat(Math.floor(padding / 2))}${'a'.repeat(padding % 2)}`
    expect(exportCsv({ headers, rows }, false, '\t').size).toBe(MAX_EXPORT_BYTES)
    rows.at(-1)![1] = 'x'
    expect(() => exportCsv({ headers, rows }, false, '\t')).toThrow('full export exceeds 32 MiB')
  }, 15_000)

  it.each([',', '\t'] as const)('rejects opt-in formula prefixing that would make distinct %j headers ambiguous', async (delimiter) => {
    const data = parse('"=id",\'=id\n001,002')
    expect(await exportCsv(data, false, delimiter).text()).toBe('"=id","\'=id"\r\n"001","002"\r\n'.replaceAll(',', delimiter))
    expect(() => exportCsv(data, true, delimiter)).toThrow(`${delimiter === '\t' ? 'TSV' : 'CSV'} formula prefixing would create duplicate headers`)
    expect(JSON.parse(await exportJson(data).text())).toEqual([{ '=id': '001', "'=id": '002' }])
  })
})

describe('CSV operation boundaries and stages', () => {
  it('reports real read/parse/transform/export stages and returns only bounded metadata for preview', async () => {
    const stages: CsvStage[] = []
    const result = await processCsv({ tool: 'csv', file: new File(['id\n001'], 'local.csv'), action: 'preview', settings: settings() }, (stage) => stages.push(stage))
    expect(stages).toEqual(['reading', 'parsing', 'transforming'])
    expect(result).toEqual({
      kind: 'preview', counts: { sourceRows: 1, matchedRows: 1, duplicatesRemoved: 0, outputRows: 1 },
      sourceProfile: [{ empty: 0, nonempty: 1, whitespaceOnly: 0 }],
      preview: { headers: ['id'], rows: [['001']], renderedCells: 2, truncatedCells: 0 },
    })
    stages.length = 0
    await processCsv({ tool: 'csv', file: new File(['id\n001'], 'local.csv'), action: 'export-json', settings: settings({ escapeFormulas: true }) }, (stage) => stages.push(stage))
    expect(stages).toEqual(['reading', 'parsing', 'transforming', 'exporting'])
  })

  it.each([
    null, {}, { delimiter: ';' },
    settings({ filter: { column: -1, query: '', caseSensitive: false } }),
    settings({ filter: { column: 0, query: 'x'.repeat(MAX_CSV_CELL_UNITS + 1), caseSensitive: false } }),
    settings({ sort: { column: 200, direction: 'asc' } }),
    { ...settings(), deduplicate: 'true' },
  ])('rejects malformed settings %j instead of filling silent defaults', (value) => {
    expect(() => validateCsvSettings(value)).toThrow()
  })

  it('revalidates the file and action before reading and sanitizes file read failures', async () => {
    expect(() => validateCsvOperation({ tool: 'csv', file: {}, action: 'preview', settings: settings() })).toThrow('actual local file')
    expect(() => validateCsvOperation({ tool: 'csv', file: new File([], 'empty'), action: 'other', settings: settings() })).toThrow('Choose Preview')
    const file = new File([], 'local.csv')
    vi.spyOn(file, 'arrayBuffer').mockRejectedValue(new Error('private-path'))
    await expect(processCsv({ tool: 'csv', file, action: 'preview', settings: settings() }, vi.fn())).rejects.toThrow('Unable to read this file')
    const changed = new File(['id'], 'local.csv')
    vi.spyOn(changed, 'arrayBuffer').mockResolvedValue(new ArrayBuffer(0))
    await expect(processCsv({ tool: 'csv', file: changed, action: 'preview', settings: settings() }, vi.fn())).rejects.toThrow('byte count changed')
  })
})
