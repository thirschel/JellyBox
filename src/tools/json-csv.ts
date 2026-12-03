import { exportCsv } from '../csv/core'
import { readFlatJsonTable, TABULAR_OUTPUT_LIMIT } from './flat-json-table'

export async function convertJsonToCsv(input: string, escapeFormulas: boolean): Promise<{ text: string; rowCount: number; columnCount: number }> {
  if (typeof escapeFormulas !== 'boolean') throw new Error('Choose whether to prefix formula-like CSV fields.')
  const { headers, rows } = readFlatJsonTable(input)
  if (!headers.length) throw new Error('Add at least one object key to define CSV columns. [] and arrays of empty objects have no columns to export.')
  const data = rows.map((row) => headers.map((header) => {
    const value = row.get(header)
    if (value === undefined || value === null) return ''
    return typeof value === 'object' ? value.literal : String(value)
  }))
  const text = await exportCsv({ headers, rows: data }, escapeFormulas).text()
  if (text.length > TABULAR_OUTPUT_LIMIT) {
    throw new Error('The complete CSV exceeds 100,000 UTF-16 code units. Use fewer rows or columns; no partial CSV was kept.')
  }
  return { text, rowCount: rows.length, columnCount: headers.length }
}
