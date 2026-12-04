import type { LocalWorkerRequest, LocalWorkerResponse } from '../workers/useLocalWorker'
import {
  MAX_CSV_CELLS, MAX_CSV_COLUMNS, MAX_CSV_HEADER_UNITS, MAX_CSV_ROWS,
  MAX_DUPLICATE_PREVIEW_RECORDS, MAX_EXPORT_BYTES, MAX_PREVIEW_CELLS, MAX_PREVIEW_ROWS, MAX_PREVIEW_UNITS,
} from './model'
import type { CsvOperation, CsvResult, CsvStage } from './model'

export type CsvWorkerRequest = LocalWorkerRequest<CsvOperation>
export type CsvWorkerResponse = LocalWorkerResponse<CsvResult, CsvStage> & { tool: 'csv' }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function count(value: unknown, maximum: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= maximum
}

function isDuplicatePreview(value: unknown, sourceRows: number, columns: number): boolean {
  if (!isRecord(value) || !count(value.groupCount, Math.floor(sourceRows / 2))
    || !count(value.repeatedRows, sourceRows) || value.repeatedRows < value.groupCount * 2
    || (value.groupCount === 0 && value.repeatedRows !== 0)
    || value.extraOccurrences !== value.repeatedRows - value.groupCount) return false
  const width = columns + 2
  const rows = Math.min(value.groupCount, MAX_PREVIEW_ROWS, Math.floor(MAX_PREVIEW_CELLS / width) - 1)
  if (!Array.isArray(value.groups) || value.groups.length !== rows
    || value.renderedCells !== (rows + 1) * width
    || !count(value.truncatedCells, rows * columns)) return false
  let previousFirst = 1
  let previewOccurrences = 0
  const seen = new Set<number>()
  for (const group of value.groups) {
    if (!isRecord(group) || !count(group.count, value.repeatedRows) || group.count < 2
      || !Array.isArray(group.values) || group.values.length !== columns
      || !group.values.every((cell: unknown) => typeof cell === 'string' && cell.length <= MAX_PREVIEW_UNITS)
      || !Array.isArray(group.records) || group.records.length !== Math.min(group.count, MAX_DUPLICATE_PREVIEW_RECORDS)) return false
    let previous = 1
    for (const record of group.records) {
      if (!count(record, sourceRows + 1) || record <= previous || seen.has(record)) return false
      previous = record
      seen.add(record)
    }
    if (group.records[0] <= previousFirst) return false
    previousFirst = group.records[0]
    previewOccurrences += group.count
  }
  return rows === value.groupCount ? previewOccurrences === value.repeatedRows
    : previewOccurrences + (value.groupCount - rows) * 2 <= value.repeatedRows
}

function isCsvResult(value: unknown): value is CsvResult {
  if (!isRecord(value) || !isRecord(value.counts) || !isRecord(value.preview)) return false
  const { counts, preview } = value
  if (!count(counts.sourceRows, MAX_CSV_ROWS) || !count(counts.matchedRows, counts.sourceRows)
    || !count(counts.duplicatesRemoved, counts.matchedRows) || !count(counts.outputRows, counts.matchedRows)
    || counts.outputRows !== counts.matchedRows - counts.duplicatesRemoved) return false
  if (!Array.isArray(preview.headers) || preview.headers.length < 1 || preview.headers.length > MAX_CSV_COLUMNS
    || !preview.headers.every((header: unknown) => typeof header === 'string'
      && header.length <= MAX_CSV_HEADER_UNITS && header.trim().length > 0)
    || new Set(preview.headers).size !== preview.headers.length
    || counts.sourceRows * preview.headers.length > MAX_CSV_CELLS) return false
  const columns = preview.headers.length
  if (!Array.isArray(value.sourceProfile) || value.sourceProfile.length !== columns) return false
  for (const column of value.sourceProfile) {
    if (!isRecord(column) || !count(column.empty, counts.sourceRows) || !count(column.nonempty, counts.sourceRows)
      || column.empty + column.nonempty !== counts.sourceRows
      || !count(column.whitespaceOnly, column.nonempty)) return false
  }
  const rows = Math.min(counts.outputRows, MAX_PREVIEW_ROWS, Math.floor(MAX_PREVIEW_CELLS / columns) - 1)
  if (!Array.isArray(preview.rows) || preview.rows.length !== rows
    || !preview.rows.every((row: unknown) => Array.isArray(row) && row.length === columns
      && row.every((cell: unknown) => typeof cell === 'string' && cell.length <= MAX_PREVIEW_UNITS))
    || preview.renderedCells !== (rows + 1) * columns
    || !count(preview.truncatedCells, rows * columns)) return false
  if (value.kind === 'preview') return !('blob' in value)
  if (value.kind === 'duplicates' || value.kind === 'duplicate-export') {
    if (!isDuplicatePreview(value.duplicates, counts.sourceRows, columns)) return false
    if (value.kind === 'duplicates') return !('blob' in value)
  }
  if ((value.kind !== 'export' && value.kind !== 'duplicate-export') || typeof Blob !== 'function' || !(value.blob instanceof Blob)
    || value.blob.size === 0 || value.blob.size > MAX_EXPORT_BYTES) return false
  if (value.kind === 'duplicate-export') {
    return value.format === 'json' && value.filename === 'jellybox-csv-duplicates.json' && value.blob.type === 'application/json;charset=utf-8'
  }
  switch (value.format) {
    case 'csv':
      return value.filename === 'jellybox-csv.csv' && value.blob.type === 'text/csv;charset=utf-8'
    case 'tsv':
      return value.filename === 'jellybox-csv.tsv' && value.blob.type === 'text/tab-separated-values;charset=utf-8'
    case 'json':
      return value.filename === 'jellybox-csv.json' && value.blob.type === 'application/json;charset=utf-8'
    default:
      return false
  }
}

export function isCsvWorkerResponse(value: unknown): value is CsvWorkerResponse {
  if (!isRecord(value) || !count(value.id, Number.MAX_SAFE_INTEGER) || value.id === 0 || value.tool !== 'csv') return false
  switch (value.kind) {
    case 'stage':
      return value.stage === 'reading' || value.stage === 'parsing' || value.stage === 'finding' || value.stage === 'transforming' || value.stage === 'exporting'
    case 'result':
      return isCsvResult(value.result)
    case 'error':
      return typeof value.message === 'string' && value.message.length > 0 && value.message.length <= 512
    default:
      return false
  }
}
