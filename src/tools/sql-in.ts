import { assertWellFormed } from './text'

export type SqlInMode = 'text' | 'numeric'
export const SQL_IN_INPUT_LIMIT = 100_000
export const SQL_IN_OUTPUT_LIMIT = 200_000
export const SQL_IN_ROW_LIMIT = 1_000
export const SQL_IN_NUMERIC_DIGIT_LIMIT = 100

const DECIMAL = /^[+-]?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)$/

export function generateSqlIn(input: string, mode: SqlInMode): string {
  if (mode !== 'text' && mode !== 'numeric') {
    throw new Error('Choose text or numeric mode for the SQLite IN fragment.')
  }
  if (input.length > SQL_IN_INPUT_LIMIT) {
    throw new Error('SQL IN generation accepts at most 100,000 UTF-16 input code units. Use a smaller list.')
  }
  if (!input.length) {
    throw new Error('Enter at least one value. In text mode, a single line break represents one empty string.')
  }
  assertWellFormed(input)
  if (mode === 'text' && input.includes('\u0000')) {
    throw new Error('SQLite string literals cannot contain NUL (U+0000). Remove it or use another representation outside this tool.')
  }

  const rows = input.split(/\r\n|\r|\n/)
  if (rows[rows.length - 1] === '') rows.pop()
  if (rows.length > SQL_IN_ROW_LIMIT) {
    throw new Error('SQL IN generation accepts at most 1,000 rows. Use a smaller list.')
  }
  const values = rows.map((row, index) => {
    if (mode === 'text') return `'${row.replaceAll("'", "''")}'`
    if (DECIMAL.exec(row)?.[0] !== row) {
      throw new Error(`Row ${index + 1} must be a plain decimal, such as -12.5 or .5. Numeric mode rejects spaces, empty rows, exponents, and SQL syntax.`)
    }
    if (row.replace(/[+.-]/g, '').length > SQL_IN_NUMERIC_DIGIT_LIMIT) {
      throw new Error(`Row ${index + 1} exceeds 100 decimal digits, including leading and fractional zeros. Use text mode for large IDs.`)
    }
    return row
  })
  const output = `IN (${values.join(', ')})`
  if (output.length > SQL_IN_OUTPUT_LIMIT) {
    throw new Error('SQL IN output would exceed 200,000 UTF-16 code units. Use a smaller list.')
  }
  return output
}
