import { assertWellFormed } from './text'

export const TABULAR_INPUT_LIMIT = 100_000
export const TABULAR_OUTPUT_LIMIT = 100_000
export const TABULAR_ROW_LIMIT = 1_000
export const TABULAR_COLUMN_LIMIT = 100
export const TABULAR_CELL_LIMIT = 20_000
export const TABULAR_NODE_LIMIT = 20_000
export const TABULAR_HEADER_LIMIT = 256
export const TABULAR_VALUE_LIMIT = 16_384

export type FlatJsonValue = string | boolean | null | { kind: 'integer'; literal: string }
export interface FlatJsonTable {
  headers: string[]
  rows: Map<string, FlatJsonValue>[]
}

export function assertTabularInput(input: string): void {
  if (input.length > TABULAR_INPUT_LIMIT) throw new Error('Tabular conversion accepts at most 100,000 input UTF-16 code units.')
  assertWellFormed(input)
}

// This reader admits only an array of flat records, not arbitrary JSON trees.
// Maps retain source key order (including integer-like keys) and prototype names.
export function readFlatJsonTable(input: string): FlatJsonTable {
  assertTabularInput(input)
  let offset = 0
  let nodes = 0
  const headers: string[] = []
  const names = new Set<string>()
  const rows: Map<string, FlatJsonValue>[] = []

  function invalid(): never {
    throw new Error(`Invalid JSON at UTF-16 code unit ${offset + 1}. Use an array of objects with quoted keys, no comments, and no trailing commas.`)
  }
  function countNode() {
    nodes += 1
    if (nodes > TABULAR_NODE_LIMIT) throw new Error('Tabular JSON accepts at most 20,000 nodes, counting the array, objects, keys, and scalar values.')
  }
  function whitespace() {
    while (offset < input.length && /[ \t\r\n]/.test(input[offset]!)) offset += 1
  }
  function take(character: string): boolean {
    whitespace()
    if (input[offset] !== character) return false
    offset += 1
    return true
  }
  function require(character: string) {
    if (!take(character)) invalid()
  }
  function string(limit: number, header: boolean): string {
    whitespace()
    const start = offset
    if (input[offset] !== '"') invalid()
    offset += 1
    while (offset < input.length) {
      if (input[offset] === '"') {
        offset += 1
        let value: unknown
        try {
          value = JSON.parse(input.slice(start, offset))
        } catch {
          invalid()
        }
        if (typeof value !== 'string') invalid()
        assertWellFormed(value)
        if (value.length > limit) {
          throw new Error(header
            ? 'Column names must be at most 256 UTF-16 code units.'
            : 'Text cells must be at most 16,384 UTF-16 code units.')
        }
        return value
      }
      offset += input[offset] === '\\' ? 2 : 1
    }
    return invalid()
  }
  function scalar(): FlatJsonValue {
    whitespace()
    const character = input[offset]
    if (character === '"') return string(TABULAR_VALUE_LIMIT, false)
    if (character === '{' || character === '[') {
      throw new Error('Nested cells are not supported. Use scalar cells only, within two JSON container levels: the array and its row objects.')
    }
    for (const [token, value] of [['true', true], ['false', false], ['null', null]] as const) {
      if (input.startsWith(token, offset)) {
        offset += token.length
        return value
      }
    }
    const start = offset
    while (offset < input.length && !/[ \t\r\n,}\]]/.test(input[offset]!)) offset += 1
    const literal = input.slice(start, offset)
    if (!/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(literal)) invalid()
    if (/[.eE]/.test(literal) || !Number.isSafeInteger(Number(literal))) {
      throw new Error('JSON numbers must use safe integer literals within +/-9,007,199,254,740,991, without fractions or exponents. Quote decimals and large IDs as strings.')
    }
    return { kind: 'integer', literal }
  }

  if (!take('[')) throw new Error('Enter a JSON array of flat objects. Scalar roots and single objects are not supported.')
  countNode()
  whitespace()
  if (input[offset] !== ']') {
    do {
      if (rows.length >= TABULAR_ROW_LIMIT) throw new Error('Tabular conversion accepts at most 1,000 data rows.')
      if (!take('{')) throw new Error('Each JSON array item must be a flat object, within two JSON container levels.')
      countNode()
      const row = new Map<string, FlatJsonValue>()
      whitespace()
      if (input[offset] !== '}') {
        do {
          countNode()
          const key = string(TABULAR_HEADER_LIMIT, true)
          if (row.has(key)) throw new Error(`Row ${rows.length + 1} contains a duplicate decoded key. Use unique keys in each object.`)
          if (!names.has(key)) {
            if (headers.length >= TABULAR_COLUMN_LIMIT) throw new Error('Tabular conversion accepts at most 100 columns.')
            names.add(key)
            headers.push(key)
          }
          require(':')
          countNode()
          row.set(key, scalar())
        } while (take(','))
      }
      require('}')
      rows.push(row)
      if (rows.length * headers.length > TABULAR_CELL_LIMIT) {
        throw new Error('Tabular conversion accepts at most 20,000 aligned data cells, including missing cells.')
      }
    } while (take(','))
  }
  require(']')
  whitespace()
  if (offset !== input.length) invalid()
  return { headers, rows }
}
