import { validateFile } from '../files/core'

export const MAX_CSV_ROWS = 100_000
export const MAX_CSV_COLUMNS = 200
export const MAX_CSV_CELLS = 1_000_000
export const MAX_CSV_HEADER_UNITS = 256
export const MAX_CSV_CELL_UNITS = 16_384
export const MAX_PREVIEW_ROWS = 100
export const MAX_PREVIEW_CELLS = 2_000
export const MAX_PREVIEW_UNITS = 256
export const MAX_DUPLICATE_PREVIEW_RECORDS = 10
export const MAX_EXPORT_BYTES = 32 * 1024 * 1024

export type CsvDelimiter = ',' | '\t'
export type CsvAction = 'preview' | 'find-duplicates' | 'export-csv' | 'export-tsv' | 'export-json' | 'export-duplicates'
export type CsvStage = 'reading' | 'parsing' | 'finding' | 'transforming' | 'exporting'

export interface CsvSettings {
  delimiter: CsvDelimiter
  filter: { column: number | null; query: string; caseSensitive: boolean }
  sort: { column: number | null; direction: 'asc' | 'desc' }
  deduplicate: boolean
  escapeFormulas: boolean
}

export const DEFAULT_CSV_SETTINGS: CsvSettings = {
  delimiter: ',',
  filter: { column: null, query: '', caseSensitive: false },
  sort: { column: null, direction: 'asc' },
  deduplicate: false,
  escapeFormulas: false,
}

export interface CsvOperation {
  tool: 'csv'
  file: File
  action: CsvAction
  settings: CsvSettings
}

export interface CsvData {
  headers: string[]
  rows: string[][]
}

export interface CsvCounts {
  sourceRows: number
  matchedRows: number
  duplicatesRemoved: number
  outputRows: number
}

export interface CsvColumnProfile {
  empty: number
  nonempty: number
  whitespaceOnly: number
}

export interface CsvPreview {
  headers: string[]
  rows: string[][]
  renderedCells: number
  truncatedCells: number
}

export interface CsvDuplicateGroup {
  values: string[]
  count: number
  records: number[]
}

export interface CsvDuplicatePreview {
  groupCount: number
  repeatedRows: number
  extraOccurrences: number
  groups: CsvDuplicateGroup[]
  renderedCells: number
  truncatedCells: number
}

export type CsvResult = {
  counts: CsvCounts
  sourceProfile: CsvColumnProfile[]
  preview: CsvPreview
} & (
  | { kind: 'preview' }
  | { kind: 'export'; format: 'csv' | 'tsv' | 'json'; blob: Blob; filename: 'jellybox-csv.csv' | 'jellybox-csv.tsv' | 'jellybox-csv.json' }
  | { kind: 'duplicates'; duplicates: CsvDuplicatePreview }
  | { kind: 'duplicate-export'; duplicates: CsvDuplicatePreview; format: 'json'; blob: Blob; filename: 'jellybox-csv-duplicates.json' }
)

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function validColumn(value: unknown): boolean {
  return value === null || (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < MAX_CSV_COLUMNS)
}

export function validateCsvSettings(value: unknown): asserts value is CsvSettings {
  if (!isRecord(value) || (value.delimiter !== ',' && value.delimiter !== '\t')) {
    throw new Error('Choose Comma (CSV) or Tab (TSV) as the input separator.')
  }
  if (!isRecord(value.filter) || !validColumn(value.filter.column)
    || typeof value.filter.query !== 'string' || value.filter.query.length > MAX_CSV_CELL_UNITS
    || typeof value.filter.caseSensitive !== 'boolean') {
    throw new Error('Choose a filter column and a substring of at most 16,384 UTF-16 code units.')
  }
  if (!isRecord(value.sort) || !validColumn(value.sort.column)
    || (value.sort.direction !== 'asc' && value.sort.direction !== 'desc')) {
    throw new Error('Choose a sort column and ascending or descending text order.')
  }
  if (typeof value.deduplicate !== 'boolean' || typeof value.escapeFormulas !== 'boolean') {
    throw new Error('Choose whether to remove exact duplicate rows and escape formula-like CSV/TSV fields.')
  }
}

export function validateCsvOperation(value: unknown): asserts value is CsvOperation {
  if (!isRecord(value) || value.tool !== 'csv'
    || (value.action !== 'preview' && value.action !== 'find-duplicates' && value.action !== 'export-csv'
      && value.action !== 'export-tsv' && value.action !== 'export-json' && value.action !== 'export-duplicates')) {
    throw new Error('Choose Preview, Find duplicate rows, or a download action in the CSV workspace.')
  }
  validateFile(value.file)
  validateCsvSettings(value.settings)
}
