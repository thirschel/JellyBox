import { appendJsonPointer, createJsonOutput, parseJsonAst, serializeJsonAst } from './json-ast'
import type { JsonNode, JsonPrimitive } from './json-ast'

type JsonChange =
  | { kind: 'added'; path: string; afterJson: string }
  | { kind: 'removed'; path: string; beforeJson: string }
  | { kind: 'changed'; path: string; beforeJson: string; afterJson: string }

const CHANGE_LIMIT = 1_000

function decimalValue(raw: string) {
  const [mantissa = '', exponent = '0'] = raw.split(/[eE]/)
  const negative = mantissa.startsWith('-')
  const [whole = '', fraction = ''] = (negative ? mantissa.slice(1) : mantissa).split('.')
  const digits = (whole + fraction).replace(/^0+/, '')
  if (!digits) return { negative: false, digits: '0', exponent: 0n }
  const significant = digits.replace(/0+$/, '')
  return {
    negative,
    digits: significant,
    // Store the decimal exponent itself, never a zero-padded expansion of the value.
    exponent: BigInt(exponent) - BigInt(fraction.length) + BigInt(digits.length - significant.length),
  }
}

function samePrimitive(left: JsonPrimitive, right: JsonPrimitive): boolean {
  if (left.kind === 'string' && right.kind === 'string') return left.value === right.value
  if (left.kind === 'number' && right.kind === 'number') {
    if (left.raw === right.raw) return true
    const a = decimalValue(left.raw)
    const b = decimalValue(right.raw)
    return a.negative === b.negative && a.digits === b.digits && a.exponent === b.exponent
  }
  return left.kind === right.kind && left.raw === right.raw
}

export function diffJson(input: string): string {
  const envelope = parseJsonAst(input)
  if (envelope.kind !== 'object') throw new Error('Enter exactly {"left": <JSON>, "right": <JSON>} in one input envelope.')
  const fields = new Map(envelope.entries.map((entry) => [entry.key, entry.value]))
  const left = fields.get('left')
  const right = fields.get('right')
  if (fields.size !== 2 || !left || !right) {
    throw new Error('The input envelope must contain exactly left and right, with no other fields.')
  }
  const { append, finish } = createJsonOutput('Complete semantic diff report would exceed 500,000 UTF-16 code units. Use smaller values or fewer changes.')
  let count = 0
  function record(change: JsonChange) {
    if (count === CHANGE_LIMIT) throw new Error('Complete semantic diff report exceeds 1,000 changes. Compare smaller documents; no partial report is returned.')
    append(count ? ',\n' : '{\n  "equal": false,\n  "changes": [\n')
    append('    ' + JSON.stringify(change, null, 2).replaceAll('\n', '\n    '))
    count += 1
  }
  function compare(a: JsonNode, b: JsonNode, path: string) {
    if (a.kind === 'object' && b.kind === 'object') {
      const before = new Map(a.entries.map((entry) => [entry.key, entry.value]))
      const after = new Map(b.entries.map((entry) => [entry.key, entry.value]))
      for (const entry of a.entries) {
        const nextPath = appendJsonPointer(path, entry.key)
        const next = after.get(entry.key)
        if (next) compare(entry.value, next, nextPath)
        else record({ kind: 'removed', path: nextPath, beforeJson: serializeJsonAst(entry.value) })
      }
      for (const entry of b.entries) {
        if (!before.has(entry.key)) record({ kind: 'added', path: appendJsonPointer(path, entry.key), afterJson: serializeJsonAst(entry.value) })
      }
      return
    }
    if (a.kind === 'array' && b.kind === 'array') {
      for (let index = 0; index < Math.max(a.items.length, b.items.length); index += 1) {
        const nextPath = appendJsonPointer(path, index.toString())
        const before = a.items[index]
        const after = b.items[index]
        if (before && after) compare(before, after, nextPath)
        else if (before) record({ kind: 'removed', path: nextPath, beforeJson: serializeJsonAst(before) })
        else if (after) record({ kind: 'added', path: nextPath, afterJson: serializeJsonAst(after) })
      }
      return
    }
    if (a.kind !== 'object' && a.kind !== 'array' && b.kind !== 'object' && b.kind !== 'array' && samePrimitive(a, b)) return
    record({ kind: 'changed', path, beforeJson: serializeJsonAst(a), afterJson: serializeJsonAst(b) })
  }
  compare(left, right, '')
  if (!count) return '{\n  "equal": true,\n  "changes": []\n}'
  append('\n  ]\n}')
  return finish()
}
