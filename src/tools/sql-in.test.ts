import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, runTool, toolExample } from './catalog'
import type { ToolSettings } from './catalog'
import { generateSqlIn, SQL_IN_INPUT_LIMIT, SQL_IN_NUMERIC_DIGIT_LIMIT, SQL_IN_OUTPUT_LIMIT, SQL_IN_ROW_LIMIT } from './sql-in'

describe('SQLite IN fragment generation', () => {
  it('preserves text rows, spaces, Unicode and duplicates across LF/CRLF/CR while escaping single quotes', () => {
    expect(generateSqlIn(" O'Reilly \r\n\r\n\u96ea\t\u{1f34a}\rO'Reilly\r\n", 'text')).toBe(
      "IN (' O''Reilly ', '', '\u96ea\t\u{1f34a}', 'O''Reilly')",
    )
    expect(generateSqlIn("x'); DROP TABLE accounts;--", 'text')).toBe("IN ('x''); DROP TABLE accounts;--')")
    expect(generateSqlIn('\ufeff value ', 'text')).toBe("IN ('\ufeff value ')")
  })

  it.each([
    ['\n', "IN ('')"], ['\r\n', "IN ('')"], ['\r', "IN ('')"],
    ['a\n', "IN ('a')"], ['a\r\n\r\n', "IN ('a', '')"],
    ['\n\n', "IN ('', '')"], ['\nitem\n', "IN ('', 'item')"],
    [' ', "IN (' ')"], ['a\n\u2028', "IN ('a', '\u2028')"],
  ])('ignores only one terminal line break without dropping deliberate empty rows: %j', (input, output) => {
    expect(generateSqlIn(input, 'text')).toBe(output)
  })

  it('rejects empty input rather than generating an empty list in either mode', () => {
    expect(() => generateSqlIn('', 'text')).toThrow('Enter at least one value')
    expect(() => generateSqlIn('', 'numeric')).toThrow('Enter at least one value')
  })

  it.each(['private-marker\u0000', '\ud800', '\udc00'])('rejects text that cannot be exported as a SQLite UTF-8 string literal: %j', (input) => {
    expect(() => generateSqlIn(input, 'text')).toThrow(/NUL|unpaired Unicode surrogate/)
  })

  it('preserves exact numeric spelling and large IDs without Number coercion', () => {
    expect(generateSqlIn('9007199254740993\r\n+00042\n-.50\r-0.00\n123.4500\n', 'numeric')).toBe(
      'IN (9007199254740993, +00042, -.50, -0.00, 123.4500)',
    )
  })

  it.each([
    ' ', ' 1', '1 ', '1\t', '1\n\n2', '1\n\n', '\n',
    'NaN', 'Infinity', '-Infinity', '1e3', '1e9999999999', '0xFF', '1_000',
    '1.', '+', '--1', '1,2', "1); DROP TABLE accounts;--", '1/*comment*/',
    '1\u2028', '1\u2029', '\u0661', '1\u0000',
  ])('rejects unsupported numeric syntax without trimming, coercion or blank-row removal: %j', (input) => {
    expect(() => generateSqlIn(input, 'numeric')).toThrow(/plain decimal/)
  })

  it('accepts 100 decimal digits and rejects the 101st, counting zeros but excluding signs and dots', () => {
    const digits = '9'.repeat(SQL_IN_NUMERIC_DIGIT_LIMIT)
    expect(generateSqlIn(digits, 'numeric')).toBe(`IN (${digits})`)
    const fraction = `-.${'0'.repeat(SQL_IN_NUMERIC_DIGIT_LIMIT - 1)}1`
    expect(generateSqlIn(fraction, 'numeric')).toBe(`IN (${fraction})`)
    expect(() => generateSqlIn(digits + '9', 'numeric')).toThrow('exceeds 100 decimal digits')
    expect(() => generateSqlIn(fraction + '0', 'numeric')).toThrow('exceeds 100 decimal digits')
  })

  it('accepts inclusive input/row boundaries with one terminal line break, and rejects one additional unit/row', () => {
    const input = 'a'.repeat(SQL_IN_INPUT_LIMIT)
    expect(generateSqlIn(input, 'text')).toBe(`IN ('${input}')`)
    expect(() => generateSqlIn(input + 'a', 'text')).toThrow('100,000')
    const rows = Array<string>(SQL_IN_ROW_LIMIT).fill('1')
    expect(generateSqlIn(rows.join('\n') + '\n', 'numeric')).toBe(`IN (${rows.join(', ')})`)
    expect(() => generateSqlIn(rows.join('\n') + '\n1\n', 'numeric')).toThrow('1,000 rows')
  })

  it('accepts exactly 200,000 output code units and rejects a 200,001-unit quote-expanded result', () => {
    const budget = SQL_IN_OUTPUT_LIMIT - generateSqlIn('\n', 'text').length
    const input = "'".repeat(Math.floor(budget / 2)) + 'a'.repeat(budget % 2)
    expect(generateSqlIn(input, 'text')).toHaveLength(SQL_IN_OUTPUT_LIMIT)
    expect(() => generateSqlIn(input + 'a', 'text')).toThrow('would exceed 200,000')
  })
})

describe('SQL IN catalog contract', () => {
  it('runs both inline examples with explicit modes and plain-text result metadata', async () => {
    const text = await runTool('sql-in', toolExample('sql-in', DEFAULT_SETTINGS), DEFAULT_SETTINGS)
    expect(text.text).toBe("IN ('O''Reilly', ' tea & coffee ', '', '9007199254740993')")
    expect(text.download).toBeUndefined()
    expect(text.message).toMatch(/SQLite.*Not parameterized SQL.*not safe for column or table identifiers/)
    const settings: ToolSettings = { ...DEFAULT_SETTINGS, 'sql-in': { mode: 'numeric' } }
    const numeric = await runTool('sql-in', toolExample('sql-in', settings), settings)
    expect(numeric.text).toBe('IN (9007199254740993, -42, +.50, 0.125)')
    expect(numeric.message).toMatch(/REAL and lose precision.*text mode for IDs.*No SQL execution/)
  })
})
