import Papa from 'papaparse'
import { MAX_FILE_BYTES } from '../files/core'
import {
  MAX_CSV_CELLS, MAX_CSV_CELL_UNITS, MAX_CSV_COLUMNS, MAX_CSV_HEADER_UNITS, MAX_CSV_ROWS,
  MAX_DUPLICATE_PREVIEW_RECORDS, MAX_EXPORT_BYTES, MAX_PREVIEW_CELLS, MAX_PREVIEW_ROWS, MAX_PREVIEW_UNITS,
  validateCsvOperation, validateCsvSettings,
} from './model'
import type {
  CsvColumnProfile, CsvCounts, CsvData, CsvDelimiter, CsvDuplicateGroup, CsvDuplicatePreview,
  CsvOperation, CsvPreview, CsvResult, CsvSettings, CsvStage,
} from './model'

function rowError(row: number, column: number, message: string): Error {
  return new Error(`Row ${row}, column ${column}: ${message}`)
}

function quoted(value: string): string {
  return `"${value.replaceAll('"', '""')}"`
}

function recordLinebreak(source: string): '\r\n' | '\n' | '\r' {
  const maximum = MAX_CSV_COLUMNS * (MAX_CSV_HEADER_UNITS * 2 + 3) + 2
  let insideQuotes = false
  // Detect only the bounded header terminator. PapaParse's 1 MiB heuristic can
  // otherwise choose a newline from a quoted data field cut by its sample.
  for (let index = 0; index < Math.min(source.length, maximum); index += 1) {
    const character = source[index]
    if (character === '"') {
      if (insideQuotes && source[index + 1] === '"') index += 1
      else insideQuotes = !insideQuotes
    } else if (!insideQuotes) {
      if (character === '\r') return source[index + 1] === '\n' ? '\r\n' : '\r'
      if (character === '\n') return '\n'
    }
  }
  if (source.length > maximum) {
    throw rowError(1, 1, 'header record is too long or has an unclosed quote. Use at most 200 names of up to 256 UTF-16 code units.')
  }
  return '\n'
}

// PapaParse accepts bare quotes and discards spaces after closing quotes. Check its
// parsed fields against their lossless source spelling rather than accepting either.
function validateRecordSpelling(fields: string[], raw: string, delimiter: CsvDelimiter, row: number) {
  let offset = 0
  for (let column = 0; column < fields.length; column += 1) {
    const value = fields[column]!
    const isQuoted = raw[offset] === '"'
    if (!isQuoted && (value.includes('\r') || value.includes('\n'))) {
      throw rowError(row, column + 1, 'mixed record endings are not supported. Use consistent CRLF, LF, or CR row endings; quote embedded newlines.')
    }
    if (!isQuoted && (value.includes('"') || value.includes(delimiter))) {
      throw rowError(row, column + 1, 'quote this entire field and double any quotes inside it.')
    }
    const spelling = isQuoted ? quoted(value) : value
    if (!raw.startsWith(spelling, offset)) {
      throw rowError(row, column + 1, 'malformed quoted field. Close the field with a double quote; double quotes inside the value.')
    }
    offset += spelling.length
    if (column < fields.length - 1) {
      if (raw[offset] !== delimiter) {
        throw rowError(row, column + 1, 'a closing quote must be followed immediately by the separator or the end of the row.')
      }
      offset += delimiter.length
    }
  }
  if (offset !== raw.length) {
    throw rowError(row, fields.length, 'unexpected text after the field. Check quotes and the selected separator.')
  }
}

export function parseCsv(bytes: Uint8Array, delimiter: CsvDelimiter, limits = {
  rows: MAX_CSV_ROWS, columns: MAX_CSV_COLUMNS, cells: MAX_CSV_CELLS,
}): CsvData {
  if (bytes.byteLength > MAX_FILE_BYTES) throw new Error('CSV input must be at most 16 MiB (16777216 bytes). Choose a smaller file.')
  if (delimiter !== ',' && delimiter !== '\t') throw new Error('Choose Comma (CSV) or Tab (TSV) as the input separator.')
  if (!Number.isInteger(limits.rows) || limits.rows < 1 || limits.rows > MAX_CSV_ROWS
    || !Number.isInteger(limits.columns) || limits.columns < 1 || limits.columns > MAX_CSV_COLUMNS
    || !Number.isInteger(limits.cells) || limits.cells < 1 || limits.cells > MAX_CSV_CELLS) {
    throw new Error('CSV parser limits must be positive whole numbers within the CSV workspace limits.')
  }
  if (typeof TextDecoder !== 'function') throw new Error('Strict UTF-8 decoding requires TextDecoder in a current browser.')
  let decoded: string
  try {
    decoded = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  } catch {
    throw new Error('The file is not valid UTF-8. Re-save it as UTF-8 CSV or TSV; no replacement characters were inserted.')
  }

  // One final record terminator is not an extra row. PapaParse itself removes
  // exactly one leading BOM; keep the same BOM-free source for spelling checks.
  const input = decoded.replace(/(?:\r\n|\n|\r)$/, '')
  const source = input.startsWith('\uFEFF') ? input.slice(1) : input
  if (source.length === 0) throw new Error('The file is empty. Add a first row of nonempty, unique column headers.')
  const parseOptions = {
    delimiter,
    newline: recordLinebreak(source),
    header: false,
    dynamicTyping: false,
    skipEmptyLines: false,
    fastMode: false,
    worker: false,
    download: false,
  } as const
  const data: CsvData = { headers: [], rows: [] }
  let record = 0
  let start = 0
  let failure: Error | null = null

  Papa.parse<string[]>(input, {
    ...parseOptions,
    step(result, parser) {
      record += 1
      try {
        const fields = result.data
        if (fields.length > limits.columns) {
          throw rowError(record, limits.columns + 1, `at most ${limits.columns.toLocaleString('en-US')} columns are supported. Check the separator or use fewer columns.`)
        }
        if (record > 1 && data.rows.length >= limits.rows) throw rowError(record, 1, `at most ${limits.rows.toLocaleString('en-US')} data rows are supported. Split the input file.`)
        if (result.errors.length) {
          const index = result.errors[0]?.index
          const prefix = index === undefined ? null
            : Papa.parse<string[]>(source.slice(start, index), { ...parseOptions, preview: 1 })
          const column = prefix?.data[0]?.length ?? Math.max(1, fields.length)
          throw rowError(record, column, 'malformed quoted field. Close the field with a double quote; double quotes inside the value.')
        }
        const names = new Map<string, number>()
        fields.forEach((value, column) => {
          if (typeof value !== 'string') throw rowError(record, column + 1, 'every header and cell must be text.')
          const limit = record === 1 ? MAX_CSV_HEADER_UNITS : MAX_CSV_CELL_UNITS
          if (value.length > limit) {
            throw rowError(record, column + 1, `${record === 1 ? 'headers' : 'cells'} must be at most ${limit.toLocaleString('en-US')} UTF-16 code units.`)
          }
          if (record !== 1) return
          if (value.trim().length === 0) throw rowError(1, column + 1, 'headers cannot be empty or whitespace-only. Name every column.')
          const previous = names.get(value)
          if (previous !== undefined) throw rowError(1, column + 1, `duplicate header; it matches column ${previous + 1}. Use unique header strings.`)
          names.set(value, column)
        })
        let raw = source.slice(start, result.meta.cursor)
        if (raw.endsWith(result.meta.linebreak)) raw = raw.slice(0, -result.meta.linebreak.length)
        validateRecordSpelling(fields, raw, delimiter, record)
        if (record > 1 && fields.length !== data.headers.length) {
          throw rowError(record, Math.min(fields.length, data.headers.length) + 1,
            `found ${fields.length} fields; the header has ${data.headers.length}. Check the separator and missing or extra cells. Blank rows are not skipped.`)
        }
        if (record > 1 && (data.rows.length + 1) * data.headers.length > limits.cells) {
          throw rowError(record, 1, `at most ${limits.cells.toLocaleString('en-US')} data cells are supported. Use fewer rows or columns.`)
        }
        start = result.meta.cursor
        if (record === 1) data.headers = fields
        else data.rows.push(fields)
      } catch (error) {
        failure = error instanceof Error ? error : new Error('CSV parsing failed. Check the header, separator, and quoted fields.')
        data.headers = []
        data.rows = []
        parser.abort()
      }
    },
  })
  if (failure) throw failure
  if (!data.headers.length) throw new Error('Add a first row of nonempty, unique column headers.')
  return data
}

export function profileCsv(data: CsvData): CsvColumnProfile[] {
  const columns = data.headers.map(() => ({ empty: 0, nonempty: 0, whitespaceOnly: 0 }))
  for (const row of data.rows) {
    row.forEach((value, index) => {
      const column = columns[index]!
      if (value.length === 0) column.empty += 1
      else {
        column.nonempty += 1
        if (value.trim().length === 0) column.whitespaceOnly += 1
      }
    })
  }
  return columns
}

function exactRowKey(row: string[]): string {
  return JSON.stringify(row)
}

export function findCsvDuplicates(data: CsvData): CsvDuplicateGroup[] {
  const seen = new Map<string, CsvDuplicateGroup>()
  data.rows.forEach((values, index) => {
    const key = exactRowKey(values)
    const group = seen.get(key)
    if (group) {
      group.count += 1
      group.records.push(index + 2)
    } else {
      seen.set(key, { values, count: 1, records: [index + 2] })
    }
  })
  return [...seen.values()].filter((group) => group.count > 1)
}

function duplicateCounts(groups: CsvDuplicateGroup[]) {
  const repeatedRows = groups.reduce((total, group) => total + group.count, 0)
  return { groupCount: groups.length, repeatedRows, extraOccurrences: repeatedRows - groups.length }
}

function previewValue(value: string): string {
  if (value.length <= MAX_PREVIEW_UNITS) return value
  let end = MAX_PREVIEW_UNITS - 1
  const last = value.charCodeAt(end - 1)
  if (last >= 0xd800 && last <= 0xdbff) end -= 1
  return `${value.slice(0, end)}\u2026`
}

export function previewCsvDuplicates(groups: CsvDuplicateGroup[], columns: number): CsvDuplicatePreview {
  const width = columns + 2
  const count = Math.min(MAX_PREVIEW_ROWS, Math.floor(MAX_PREVIEW_CELLS / width) - 1)
  let truncatedCells = 0
  const preview = groups.slice(0, count).map((group) => ({
    count: group.count,
    records: group.records.slice(0, MAX_DUPLICATE_PREVIEW_RECORDS),
    values: group.values.map((value) => {
      const shortened = previewValue(value)
      if (shortened !== value) truncatedCells += 1
      return shortened
    }),
  }))
  return {
    ...duplicateCounts(groups), groups: preview,
    renderedCells: (preview.length + 1) * width, truncatedCells,
  }
}

export function transformCsv(data: CsvData, settings: CsvSettings): { data: CsvData; counts: CsvCounts } {
  validateCsvSettings(settings)
  for (const column of [settings.filter.column, settings.sort.column]) {
    if (column !== null && column >= data.headers.length) {
      throw new Error('A selected column is not in this file. Preview it again and choose a current column.')
    }
  }
  const query = settings.filter.caseSensitive ? settings.filter.query : settings.filter.query.toLowerCase()
  function matches(value: string) {
    return (settings.filter.caseSensitive ? value : value.toLowerCase()).includes(query)
  }
  const matched = data.rows.filter((row) => query.length === 0
    || (settings.filter.column === null ? row.some(matches) : matches(row[settings.filter.column]!)))
  let rows = matched
  if (settings.deduplicate) {
    const seen = new Set<string>()
    rows = matched.filter((row) => {
      const key = exactRowKey(row)
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
  }
  const duplicatesRemoved = matched.length - rows.length
  if (settings.sort.column !== null) {
    const column = settings.sort.column
    const direction = settings.sort.direction === 'asc' ? 1 : -1
    // ES2019+ stable sorting preserves source order for equal text keys.
    rows.sort((a, b) => a[column]! < b[column]! ? -direction : a[column]! > b[column]! ? direction : 0)
  }
  return {
    data: { headers: data.headers, rows },
    counts: { sourceRows: data.rows.length, matchedRows: matched.length, duplicatesRemoved, outputRows: rows.length },
  }
}

export function previewCsv(data: CsvData): CsvPreview {
  const count = Math.min(MAX_PREVIEW_ROWS, Math.floor(MAX_PREVIEW_CELLS / data.headers.length) - 1)
  let truncatedCells = 0
  const rows = data.rows.slice(0, count).map((row) => row.map((value) => {
    const shortened = previewValue(value)
    if (shortened !== value) truncatedCells += 1
    return shortened
  }))
  return { headers: data.headers, rows, renderedCells: (rows.length + 1) * data.headers.length, truncatedCells }
}

class ExportWriter {
  private readonly encoder = new TextEncoder()
  private readonly parts: Uint8Array<ArrayBuffer>[] = []
  private buffer = new Uint8Array(64 * 1024)
  private used = 0
  private total = 0

  constructor(private readonly limitMessage = 'The full export exceeds 32 MiB (33554432 bytes). Filter the rows or use a smaller source; no partial file was kept.') {}

  append(value: string) {
    const bytes = this.encoder.encode(value)
    if (this.total + bytes.byteLength > MAX_EXPORT_BYTES) {
      throw new Error(this.limitMessage)
    }
    this.total += bytes.byteLength
    let offset = 0
    while (offset < bytes.byteLength) {
      const count = Math.min(this.buffer.length - this.used, bytes.byteLength - offset)
      this.buffer.set(bytes.subarray(offset, offset + count), this.used)
      this.used += count
      offset += count
      if (this.used === this.buffer.length) {
        this.parts.push(this.buffer)
        this.buffer = new Uint8Array(64 * 1024)
        this.used = 0
      }
    }
  }

  finish(mime: string): Blob {
    return new Blob([...this.parts, this.buffer.subarray(0, this.used)], { type: mime })
  }
}

export function exportCsv(data: CsvData, escapeFormulas: boolean, delimiter: CsvDelimiter = ','): Blob {
  const writer = new ExportWriter()
  const csvValue = (value: string) => escapeFormulas && /^[=+\-@\t\r]/.test(value) ? `'${value}` : value
  if (new Set(data.headers.map(csvValue)).size !== data.headers.length) {
    throw new Error(`${delimiter === '\t' ? 'TSV' : 'CSV'} formula prefixing would create duplicate headers. Turn off prefixing or download JSON; no headers were renamed.`)
  }
  function writeRow(row: string[]) {
    row.forEach((value, column) => {
      if (column) writer.append(delimiter)
      writer.append(quoted(csvValue(value)))
    })
    writer.append('\r\n')
  }
  writeRow(data.headers)
  data.rows.forEach(writeRow)
  return writer.finish(delimiter === '\t' ? 'text/tab-separated-values;charset=utf-8' : 'text/csv;charset=utf-8')
}

export function exportJson(data: CsvData): Blob {
  const writer = new ExportWriter()
  writer.append('[')
  data.rows.forEach((row, index) => {
    if (index) writer.append(',')
    writer.append('{')
    data.headers.forEach((header, column) => {
      if (column) writer.append(',')
      writer.append(JSON.stringify(header))
      writer.append(':')
      writer.append(JSON.stringify(row[column]!))
    })
    writer.append('}')
  })
  writer.append(']')
  return writer.finish('application/json;charset=utf-8')
}

export function exportCsvDuplicates(data: CsvData, groups: CsvDuplicateGroup[]): Blob {
  const writer = new ExportWriter('The complete duplicate report exceeds 32 MiB (33554432 bytes). Use a smaller source file; filters do not limit this report. No partial report was kept.')
  writer.append(`{"headers":${JSON.stringify(data.headers)},"sourceRows":${data.rows.length},`)
  writer.append('"recordNumbering":"1-based logical CSV records; header is record 1; embedded newlines do not increment record numbers",')
  const counts = duplicateCounts(groups)
  writer.append(`"groupCount":${counts.groupCount},"repeatedRows":${counts.repeatedRows},"extraOccurrences":${counts.extraOccurrences},"groups":[`)
  groups.forEach((group, index) => {
    if (index) writer.append(',')
    writer.append('{"values":[')
    group.values.forEach((value, column) => {
      if (column) writer.append(',')
      writer.append(JSON.stringify(value))
    })
    writer.append(`],"count":${group.count},"records":${JSON.stringify(group.records)}}`)
  })
  writer.append(']}')
  return writer.finish('application/json;charset=utf-8')
}

export async function processCsv(operation: CsvOperation, onStage: (stage: CsvStage) => void): Promise<CsvResult> {
  validateCsvOperation(operation)
  onStage('reading')
  let bytes: ArrayBuffer
  try {
    bytes = await operation.file.arrayBuffer()
  } catch {
    throw new Error('Unable to read this file. Select it again; it may have changed or file access may have been lost.')
  }
  if (bytes.byteLength !== operation.file.size) throw new Error('The file byte count changed while reading. Select the file again.')
  onStage('parsing')
  const parsed = parseCsv(new Uint8Array(bytes), operation.settings.delimiter)
  const finding = operation.action === 'find-duplicates' || operation.action === 'export-duplicates'
  if (finding) onStage('finding')
  const duplicateGroups = finding ? findCsvDuplicates(parsed) : []
  onStage('transforming')
  const sourceProfile = profileCsv(parsed)
  const transformed = transformCsv(parsed, operation.settings)
  const metadata = { counts: transformed.counts, sourceProfile, preview: previewCsv(transformed.data) }
  if (operation.action === 'preview') return { kind: 'preview', ...metadata }
  if (operation.action === 'find-duplicates') {
    return { kind: 'duplicates', duplicates: previewCsvDuplicates(duplicateGroups, parsed.headers.length), ...metadata }
  }
  onStage('exporting')
  switch (operation.action) {
    case 'export-duplicates':
      return {
        kind: 'duplicate-export', format: 'json', filename: 'jellybox-csv-duplicates.json',
        duplicates: previewCsvDuplicates(duplicateGroups, parsed.headers.length),
        blob: exportCsvDuplicates(parsed, duplicateGroups), ...metadata,
      }
    case 'export-csv':
      return { kind: 'export', format: 'csv', blob: exportCsv(transformed.data, operation.settings.escapeFormulas), filename: 'jellybox-csv.csv', ...metadata }
    case 'export-tsv':
      return { kind: 'export', format: 'tsv', blob: exportCsv(transformed.data, operation.settings.escapeFormulas, '\t'), filename: 'jellybox-csv.tsv', ...metadata }
    case 'export-json':
      return { kind: 'export', format: 'json', blob: exportJson(transformed.data), filename: 'jellybox-csv.json', ...metadata }
  }
}
