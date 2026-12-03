import { parseCsv } from '../csv/core'
import {
  assertTabularInput, readFlatJsonTable, TABULAR_CELL_LIMIT, TABULAR_COLUMN_LIMIT,
  TABULAR_HEADER_LIMIT, TABULAR_OUTPUT_LIMIT, TABULAR_ROW_LIMIT,
} from './flat-json-table'
import type { FlatJsonValue } from './flat-json-table'
import { assertWellFormed } from './text'

export type SqlInsertFormat = 'csv' | 'tsv' | 'json'
export interface SqlInsertSettings {
  format: SqlInsertFormat
  tableName: string
}

function identifier(value: string, label: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) throw new Error(`${label} must not be empty or whitespace-only.`)
  if (value.length > TABULAR_HEADER_LIMIT) throw new Error(`${label} must be at most 256 UTF-16 code units.`)
  assertWellFormed(value)
  if (value.includes('\0')) throw new Error(`${label} cannot contain NUL (U+0000).`)
  return `"${value.replaceAll('"', '""')}"`
}

function literal(value: FlatJsonValue | undefined): string {
  if (value === undefined || value === null) return 'NULL'
  if (typeof value === 'boolean') return value ? '1' : '0'
  if (typeof value === 'object') return value.literal
  if (value.includes('\0')) throw new Error('SQLite text literals cannot contain NUL (U+0000). Remove it before generating SQL.')
  return `'${value.replaceAll("'", "''")}'`
}

export function generateSqlInsert(input: string, settings: SqlInsertSettings): { text: string; rowCount: number; columnCount: number } {
  if (settings.format !== 'csv' && settings.format !== 'tsv' && settings.format !== 'json') {
    throw new Error('Choose Comma (CSV), Tab (TSV), or a JSON array of flat objects.')
  }
  const table = identifier(settings.tableName, 'Table name')
  assertTabularInput(input)
  let headers: string[]
  let rows: (FlatJsonValue | undefined)[][]
  if (settings.format === 'json') {
    const data = readFlatJsonTable(input)
    headers = data.headers
    rows = data.rows.map((row) => headers.map((header) => row.get(header)))
  } else {
    const data = parseCsv(new TextEncoder().encode(input), settings.format === 'csv' ? ',' : '\t', {
      rows: TABULAR_ROW_LIMIT, columns: TABULAR_COLUMN_LIMIT, cells: TABULAR_CELL_LIMIT,
    })
    headers = data.headers
    rows = data.rows
  }
  if (!rows.length) throw new Error('Add at least one data row. Header-only CSV/TSV and [] cannot produce an INSERT statement.')
  if (!headers.length) throw new Error('Add at least one named column. Arrays of empty objects cannot produce an INSERT statement.')
  const names = new Map<string, number>()
  const columns = headers.map((header, index) => {
    const quoted = identifier(header, `Column ${index + 1} name`)
    // SQLite folds ASCII identifier case even inside double quotes.
    const key = header.replace(/[A-Z]/g, (character) => character.toLowerCase())
    const previous = names.get(key)
    if (previous !== undefined) throw new Error(`Columns ${previous + 1} and ${index + 1} are duplicate SQLite identifiers (ASCII case-insensitive). Use distinct names.`)
    names.set(key, index)
    return quoted
  })

  const parts: string[] = []
  let units = 0
  function append(text: string) {
    if (units + text.length > TABULAR_OUTPUT_LIMIT) {
      throw new Error('The complete SQL exceeds 100,000 UTF-16 code units. Use fewer rows or columns; no partial SQL was kept.')
    }
    units += text.length
    parts.push(text)
  }
  append(`INSERT INTO ${table} (${columns.join(', ')})\nVALUES\n`)
  rows.forEach((row, rowIndex) => {
    if (rowIndex) append(',\n')
    append('  (')
    row.forEach((value, column) => {
      if (column) append(', ')
      append(literal(value))
    })
    append(')')
  })
  append(';\n')
  return { text: parts.join(''), rowCount: rows.length, columnCount: headers.length }
}
