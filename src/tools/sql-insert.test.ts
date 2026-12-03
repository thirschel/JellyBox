import { describe, expect, it } from 'vitest'
import { generateSqlInsert } from './sql-insert'
import type { SqlInsertFormat, SqlInsertSettings } from './sql-insert'
import {
  TABULAR_CELL_LIMIT, TABULAR_COLUMN_LIMIT, TABULAR_HEADER_LIMIT, TABULAR_INPUT_LIMIT,
  TABULAR_OUTPUT_LIMIT, TABULAR_ROW_LIMIT, TABULAR_VALUE_LIMIT,
} from './flat-json-table'

const settings = (format: SqlInsertFormat = 'json', tableName = 'data'): SqlInsertSettings => ({ format, tableName })

describe('SQLite INSERT text generation', () => {
  it('quotes identifiers and text independently while retaining lexical columns, Unicode, prototype keys and duplicate rows', () => {
    const input = '[{"2":"O\'Reilly","1":"\ufeff\u96ea \ud83c\udf4a","__proto__":"x\'); DROP TABLE accounts;--","a\\"b":"line1\\r\\nline2","constructor":"C:\\\\tools"},{"2":"O\'Reilly","1":"\ufeff\u96ea \ud83c\udf4a","__proto__":"x\'); DROP TABLE accounts;--","a\\"b":"line1\\r\\nline2","constructor":"C:\\\\tools"}]'
    const row = "  ('O''Reilly', '\ufeff\u96ea \u{1f34a}', 'x''); DROP TABLE accounts;--', 'line1\r\nline2', 'C:\\tools')"
    expect(generateSqlInsert(input, settings('json', 'main.users";--'))).toEqual({
      text: `INSERT INTO "main.users"";--" ("2", "1", "__proto__", "a""b", "constructor")\nVALUES\n${row},\n${row};\n`,
      rowCount: 2, columnCount: 5,
    })
    expect(Object.getPrototypeOf({})).toBe(Object.prototype)
  })

  it('distinguishes JSON null/missing/empty strings and preserves exact safe integer spelling', () => {
    const input = '[{"text":"","a":null,"b":true,"c":false,"lo":-9007199254740991,"hi":9007199254740991,"zero":-0,"digits":"001","large":"900719925474099312345","word":"NULL"},{}]'
    expect(generateSqlInsert(input, settings()).text).toBe(
      'INSERT INTO "data" ("text", "a", "b", "c", "lo", "hi", "zero", "digits", "large", "word")\nVALUES\n'
      + "  ('', NULL, 1, 0, -9007199254740991, 9007199254740991, -0, '001', '900719925474099312345', 'NULL'),\n"
      + '  (NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL);\n',
    )
  })

  it.each(['csv', 'tsv'] as const)('keeps all %s values text, without formula protection or numeric/boolean/null guessing', (format) => {
    const separator = format === 'csv' ? ',' : '\t'
    const header = ['id', 'bool', 'nil', 'empty', '=formula', 'negative', 'tab']
    const values = ['001', 'true', 'NULL', '', '=1+1', '-42', '\tcmd']
    const record = (cells: string[]) => cells.map((value) => `"${value.replaceAll('"', '""')}"`).join(separator)
    const input = `\ufeff${record(header)}\r\n${record(values)}\r\n${record(values)}\r\n`
    const row = "  ('001', 'true', 'NULL', '', '=1+1', '-42', '\tcmd')"
    expect(generateSqlInsert(input, settings(format)).text).toBe(
      `INSERT INTO "data" ("id", "bool", "nil", "empty", "=formula", "negative", "tab")\nVALUES\n${row},\n${row};\n`,
    )
  })

  it('preserves CSV quoted commas, quotes, spaces and multiline cells', () => {
    const input = ' name ,"a""b"\n" O\'Reilly, Jr. ","line 1\nline 2 ""quoted"""\n'
    expect(generateSqlInsert(input, settings('csv', 'select')).text).toBe(
      'INSERT INTO "select" (" name ", "a""b")\nVALUES\n  (\' O\'\'Reilly, Jr. \', \'line 1\nline 2 "quoted"\');\n',
    )
    expect(generateSqlInsert('x\n\n', settings('csv')).text).toContain("  ('');")
  })

  it.each([
    ['json', '[]', /at least one data row/],
    ['json', '[{},{}]', /at least one named column/],
    ['json', '[{"":1}]', /Column 1 name.*empty/],
    ['json', '[{" ":1}]', /Column 1 name.*whitespace-only/],
    ['json', '[{"x":0,"\\u0078":1}]', /duplicate decoded key/],
    ['json', '[{"x":{}}]', /scalar cells only/],
    ['csv', '', /first row/],
    ['csv', 'x\r\n', /at least one data row/],
    ['csv', 'a,\nx,y', /headers cannot be empty/],
    ['csv', 'a,a\nx,y', /duplicate header/],
    ['csv', 'a,b\nx', /found 1 fields/],
    ['csv', 'a,b\nx,y,z', /found 3 fields/],
    ['csv', 'a,b\nx,"bad"tail', /malformed quoted field/],
    ['csv', 'a,b\nx,b"ad', /quote this entire/],
    ['tsv', 'a\tb\nx', /found 1 fields/],
  ] as const)('rejects invalid %s structure instead of generating partial SQL', (format, input, message) => {
    expect(() => generateSqlInsert(input, settings(format))).toThrow(message)
  })

  it('rejects ASCII-equivalent column identifiers in both formats without folding non-ASCII letters', () => {
    for (const [format, input] of [['csv', 'Name,name\nx,y'], ['json', '[{"Name":"x","name":"y"}]']] as const) {
      expect(() => generateSqlInsert(input, settings(format))).toThrow('duplicate SQLite identifiers')
    }
    expect(generateSqlInsert('[{"\u00c4":1,"\u00e4":2}]', settings()).text).toContain('("\u00c4", "\u00e4")')
  })

  it.each(['1.0', '1e0', '1E+0', '9007199254740992', '-9007199254740992'])('rejects %s JSON number lexemes without losing their text form', (value) => {
    expect(() => generateSqlInsert(`[{"x":${value}}]`, settings())).toThrow('safe integer literals')
    expect(generateSqlInsert(`[{"x":"${value}"}]`, settings()).text).toContain(`('${value}')`)
  })

  it.each(['', ' \t ', '\0bad', '\ud800'])('rejects invalid table identifiers without echoing their contents', (table) => {
    expect(() => generateSqlInsert('[{"x":1}]', settings('json', table))).toThrow(/Table name|unpaired Unicode surrogate/)
  })

  it.each([
    ['csv', 'x\nprivate-marker\0'],
    ['csv', 'x\0\nprivate-marker'],
    ['json', '[{"x":"private-marker\\u0000"}]'],
    ['json', '[{"private-marker\\u0000":"x"}]'],
    ['json', '[{"x":"private-marker\\ud800"}]'],
    ['csv', 'x\nprivate-marker\ud800'],
  ] as const)('rejects NUL or malformed Unicode in %s without echoing private data', (format, input) => {
    expect(() => generateSqlInsert(input, settings(format))).toThrow(/NUL|unpaired Unicode surrogate/)
    try {
      generateSqlInsert(input, settings(format))
    } catch (error) {
      expect(String(error)).not.toContain('private-marker')
    }
  })

  it('requires an explicit supported input format', () => {
    // @ts-expect-error Check malformed runtime settings rather than treating them as CSV.
    expect(() => generateSqlInsert('x\n1', { format: 'auto', tableName: 'data' })).toThrow('Choose Comma')
  })
})

describe('complete INSERT bounds', () => {
  it('accepts inclusive input/name/cell limits and rejects the next code unit', () => {
    const small = '[{"x":0}]'
    expect(generateSqlInsert(small.padEnd(TABULAR_INPUT_LIMIT, ' '), settings()).rowCount).toBe(1)
    expect(() => generateSqlInsert(small.padEnd(TABULAR_INPUT_LIMIT + 1, ' '), settings())).toThrow('100,000 input')
    const name = 'x'.repeat(TABULAR_HEADER_LIMIT)
    const value = 'v'.repeat(TABULAR_VALUE_LIMIT)
    expect(generateSqlInsert(JSON.stringify([{ [name]: value }]), settings('json', name)).columnCount).toBe(1)
    expect(() => generateSqlInsert('[{"x":0}]', settings('json', name + 'x'))).toThrow('256')
    expect(() => generateSqlInsert(JSON.stringify([{ [name + 'x']: value }]), settings())).toThrow('256')
    expect(() => generateSqlInsert(JSON.stringify([{ x: value + 'x' }]), settings())).toThrow('16,384')
    expect(generateSqlInsert(`x\n${value}`, settings('csv')).rowCount).toBe(1)
    expect(() => generateSqlInsert(`x\n${value}x`, settings('csv'))).toThrow('16,384')
  })

  it('stops CSV parsing at the smaller 1,000-row/100-column/20,000-cell ceilings', () => {
    const rowInput = `x\n${'v\n'.repeat(TABULAR_ROW_LIMIT)}`
    expect(generateSqlInsert(rowInput, settings('csv')).rowCount).toBe(TABULAR_ROW_LIMIT)
    expect(() => generateSqlInsert(`${rowInput}overflow\n"unterminated`, settings('csv'))).toThrow('1,000 data rows')
    const names = Array.from({ length: TABULAR_COLUMN_LIMIT }, (_, index) => `k${index}`)
    const header = names.join(',')
    const row = Array.from({ length: TABULAR_COLUMN_LIMIT }, () => '').join(',') + '\n'
    expect(generateSqlInsert(`${header}\n${row}`, settings('csv')).columnCount).toBe(TABULAR_COLUMN_LIMIT)
    expect(() => generateSqlInsert(`${header},extra\nbad`, settings('csv'))).toThrow('100 columns')
    const cells = `${header}\n${row.repeat(TABULAR_CELL_LIMIT / TABULAR_COLUMN_LIMIT)}`
    expect(generateSqlInsert(cells, settings('csv')).rowCount).toBe(200)
    expect(() => generateSqlInsert(cells + row, settings('csv'))).toThrow('20,000 data cells')
  })

  it('honors the shared JSON row/column/cell/node budgets', () => {
    const names = Object.fromEntries(Array.from({ length: 100 }, (_, index) => [`k${index}`, '']))
    expect(() => generateSqlInsert(JSON.stringify([...Array.from({ length: 1_000 }, () => ({})), { x: 0 }]), settings())).toThrow('1,000 data rows')
    expect(() => generateSqlInsert(JSON.stringify([names, { extra: '' }]), settings())).toThrow('100 columns')
    expect(() => generateSqlInsert(JSON.stringify([names, ...Array.from({ length: 200 }, () => ({}))]), settings())).toThrow('20,000 aligned data cells')
    expect(() => generateSqlInsert(JSON.stringify(Array.from({ length: 100 }, () => names)), settings())).toThrow('20,000 nodes')
  })

  it('accepts exactly 100,000 output units and fails above that without a partial statement', () => {
    const values = Array.from({ length: 1_000 }, () => '')
    const csv = () => `x\n${values.map((value) => `"${value}"`).join('\n')}`
    let remaining = TABULAR_OUTPUT_LIMIT - generateSqlInsert(csv(), settings('csv')).text.length
    for (let index = 0; remaining > 0; index += 1) {
      const length = Math.min(TABULAR_VALUE_LIMIT, remaining)
      values[index] = 'x'.repeat(length)
      remaining -= length
    }
    expect(csv().length).toBeLessThan(TABULAR_INPUT_LIMIT)
    const result = generateSqlInsert(csv(), settings('csv'))
    expect(result.text.length).toBe(TABULAR_OUTPUT_LIMIT)
    expect(result.text.endsWith(';\n')).toBe(true)
    values[999] = 'x'
    expect(() => generateSqlInsert(csv(), settings('csv'))).toThrow('complete SQL exceeds 100,000')
  })
})
