import { describe, expect, it } from 'vitest'
import {
  readFlatJsonTable, TABULAR_CELL_LIMIT, TABULAR_COLUMN_LIMIT, TABULAR_HEADER_LIMIT,
  TABULAR_INPUT_LIMIT, TABULAR_ROW_LIMIT, TABULAR_VALUE_LIMIT,
} from './flat-json-table'

describe('bounded flat JSON table admission', () => {
  it('keeps lexical key order, decoded keys, prototype names, duplicate rows and exact integer lexemes', () => {
    const input = '[{"2":-0,"1":9007199254740991,"__proto__":"safe","constructor":false},{"\\u0031":-9007199254740991,"new":null},{}]'
    const table = readFlatJsonTable(input)
    expect(table.headers).toEqual(['2', '1', '__proto__', 'constructor', 'new'])
    expect([...table.rows[0]!]).toEqual([
      ['2', { kind: 'integer', literal: '-0' }],
      ['1', { kind: 'integer', literal: '9007199254740991' }],
      ['__proto__', 'safe'], ['constructor', false],
    ])
    expect(table.rows[1]?.get('1')).toEqual({ kind: 'integer', literal: '-9007199254740991' })
    expect(table.rows[2]?.size).toBe(0)
    expect(Object.getPrototypeOf({})).toBe(Object.prototype)
    expect(readFlatJsonTable('[{"x":true},{"x":true}]').rows).toHaveLength(2)
    expect(readFlatJsonTable('[]')).toEqual({ headers: [], rows: [] })
  })

  it.each([
    '', '{}', 'null', '[1]', '[[{}]]', '[{"x":[]}]', '[{"x":{}}]',
    '[{"x":0},]', '[{"x":0,}]', '[{"x":}]', '[{"x":01}]', '[{"x":+1}]',
    '[{"x":truefalse}]', '[{"x":NaN}]', '[{"x":"\\x20"}]', '[{"x":"raw\nline"}]',
    '[{"x":"unterminated}]', '[{"x":0}] trailing', '\ufeff[{"x":0}]', '[/*comment*/{}]',
  ])('rejects invalid JSON or a non-flat table without echoing input: %j', (input) => {
    expect(() => readFlatJsonTable(input)).toThrow()
  })

  it.each(['1.0', '0.1', '1e0', '1E+0', '1e9999', '9007199254740992', '-9007199254740992', '99999999999999999999'])(
    'rejects unsupported numeric lexemes %s without rounding', (value) => {
      expect(() => readFlatJsonTable(`[{"x":${value}}]`)).toThrow('safe integer literals')
      expect(readFlatJsonTable(`[{"x":"${value}"}]`).rows[0]?.get('x')).toBe(value)
    },
  )

  it.each(['[{"x":1,"\\u0078":2}]', '[{"__proto__":1,"\\u005f_proto__":2}]'])('rejects duplicate decoded names: %s', (input) => {
    expect(() => readFlatJsonTable(input)).toThrow('duplicate decoded key')
  })

  it.each(['\ud800', '\udfff', '\udc00\ud800'])('rejects raw/escaped malformed Unicode in keys and values', (value) => {
    expect(() => readFlatJsonTable(`[{"x":"${value}"}]`)).toThrow('unpaired Unicode surrogate')
    expect(() => readFlatJsonTable(JSON.stringify([{ x: value }]))).toThrow('unpaired Unicode surrogate')
    expect(() => readFlatJsonTable(JSON.stringify([{ [value]: 'text' }]))).toThrow('unpaired Unicode surrogate')
  })

  it('accepts inclusive input, header and cell budgets and rejects each next code unit', () => {
    const small = '[{"x":0}]'
    expect(readFlatJsonTable(small.padEnd(TABULAR_INPUT_LIMIT, ' ')).rows).toHaveLength(1)
    expect(() => readFlatJsonTable(small.padEnd(TABULAR_INPUT_LIMIT + 1, ' '))).toThrow('100,000 input')
    const key = 'k'.repeat(TABULAR_HEADER_LIMIT)
    const value = '\u{1f34a}'.repeat(TABULAR_VALUE_LIMIT / 2)
    expect(readFlatJsonTable(JSON.stringify([{ [key]: value }])).rows[0]?.get(key)).toBe(value)
    expect(() => readFlatJsonTable(JSON.stringify([{ [key + 'k']: value }]))).toThrow('256')
    expect(() => readFlatJsonTable(JSON.stringify([{ [key]: value + 'x' }]))).toThrow('16,384')
  })

  it('accepts row, union-column and aligned-cell ceilings and rejects their first excess', () => {
    const rows = [{ x: '' }, ...Array.from({ length: TABULAR_ROW_LIMIT - 1 }, () => ({}))]
    expect(readFlatJsonTable(JSON.stringify(rows)).rows).toHaveLength(TABULAR_ROW_LIMIT)
    expect(() => readFlatJsonTable(JSON.stringify([...rows, {}]))).toThrow('1,000 data rows')
    const header = Object.fromEntries(Array.from({ length: TABULAR_COLUMN_LIMIT }, (_, index) => [`k${index}`, null]))
    expect(readFlatJsonTable(JSON.stringify([header])).headers).toHaveLength(TABULAR_COLUMN_LIMIT)
    expect(() => readFlatJsonTable(JSON.stringify([header, { extra: '' }]))).toThrow('100 columns')
    const sparse = [header, ...Array.from({ length: TABULAR_CELL_LIMIT / TABULAR_COLUMN_LIMIT - 1 }, () => ({}))]
    expect(readFlatJsonTable(JSON.stringify(sparse)).rows).toHaveLength(200)
    expect(() => readFlatJsonTable(JSON.stringify([...sparse, {}]))).toThrow('20,000 aligned data cells')
    expect(() => readFlatJsonTable(JSON.stringify([...Array.from({ length: 200 }, () => ({})), header]))).toThrow('20,000 aligned data cells')
  })

  it('checks the exact 20,000-node budget before retaining the next key', () => {
    const full = Object.fromEntries(Array.from({ length: 100 }, (_, index) => [`k${index}`, 0]))
    const partial = Object.fromEntries(Array.from({ length: 49 }, (_, index) => [`k${index}`, 0]))
    // 1 array + 101 objects + 2 * 9,949 keys/values = 20,000 nodes.
    const rows = [...Array.from({ length: 99 }, () => full), partial, {}]
    expect(readFlatJsonTable(JSON.stringify(rows)).rows).toHaveLength(101)
    rows[100] = { k0: 0 }
    expect(() => readFlatJsonTable(JSON.stringify(rows))).toThrow('20,000 nodes')
  })
})
