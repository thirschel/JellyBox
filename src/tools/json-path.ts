import { appendJsonPointer, createJsonOutput, parseJsonAst, serializeJsonAst } from './json-ast'
import type { JsonNode } from './json-ast'
import { assertWellFormed } from './text'

const QUERY_LIMIT = 4_096
const SEGMENT_LIMIT = 64
const MATCH_LIMIT = 1_000

type Segment =
  | { kind: 'property'; key: string }
  | { kind: 'index'; index: number }
  | { kind: 'wildcard' }

export interface JsonPathMatch {
  path: string
  kind: JsonNode['kind']
  json: string
}

export interface JsonPathReport {
  query: string
  matchCount: number
  matches: JsonPathMatch[]
}

function parseQuery(query: string): Segment[] {
  if (query.length > QUERY_LIMIT) throw new Error('JSONPath accepts at most 4,096 UTF-16 code units, including whitespace.')
  assertWellFormed(query)
  let index = 0
  const segments: Segment[] = []

  function invalid(detail: string): never {
    throw new Error(`Unsupported or malformed JSONPath at code unit ${index + 1}. ${detail}`)
  }
  function whitespace() {
    while (index < query.length && /[ \t\r\n]/.test(query[index]!)) index += 1
  }
  function quotedKey(): string {
    const quote = query[index++]
    let key = ''
    while (index < query.length) {
      const character = query[index++]
      if (character === quote) return key
      if (character === '\\') {
        const escape = query[index++]
        if (escape === quote || escape === '"' || escape === '\\' || escape === '/') key += escape
        else if (escape === 'b') key += '\b'
        else if (escape === 'f') key += '\f'
        else if (escape === 'n') key += '\n'
        else if (escape === 'r') key += '\r'
        else if (escape === 't') key += '\t'
        else if (escape === 'u') {
          const hex = query.slice(index, index + 4)
          if (!/^[\da-fA-F]{4}$/.test(hex)) invalid('Use four hex digits after \\u in a quoted property.')
          key += String.fromCharCode(Number.parseInt(hex, 16))
          index += 4
        } else invalid('Use JSON string escapes, or \\\' inside a single-quoted property.')
      } else {
        if (character === undefined || character.charCodeAt(0) < 0x20) invalid('Escape control characters inside quoted properties.')
        key += character
      }
    }
    return invalid('Close the quoted property and its bracket.')
  }

  whitespace()
  if (query[index++] !== '$') invalid('Start with $ for the document root.')
  while (index < query.length) {
    if (/[ \t\r\n]/.test(query[index]!)) {
      whitespace()
      if (index !== query.length) invalid('Whitespace is allowed only around the query or inside brackets.')
      break
    }
    if (segments.length === SEGMENT_LIMIT) throw new Error('JSONPath accepts at most 64 child segments after the root.')
    const character = query[index++]
    if (character === '.') {
      if (query[index] === '.') invalid('Recursive descent (..) is not supported. Use child segments only.')
      if (query[index] === '*') {
        index += 1
        segments.push({ kind: 'wildcard' })
      } else {
        const name = /^[A-Za-z_][A-Za-z0-9_]*/.exec(query.slice(index))
        if (!name) invalid('After a dot, use an ASCII name [A-Za-z_][A-Za-z0-9_]* or *. Use bracket quotes for other keys.')
        index += name[0].length
        segments.push({ kind: 'property', key: name[0] })
      }
    } else if (character === '[') {
      whitespace()
      if (query[index] === '"' || query[index] === "'") {
        segments.push({ kind: 'property', key: quotedKey() })
      } else if (query[index] === '*') {
        index += 1
        segments.push({ kind: 'wildcard' })
      } else {
        const integer = /^(?:0|[1-9][0-9]*)/.exec(query.slice(index))
        if (!integer) invalid('Brackets accept one quoted property, a non-negative array index, or *. No filters, scripts, slices, or unions.')
        index += integer[0].length
        const value = Number(integer[0])
        if (!Number.isSafeInteger(value)) invalid('Array indices must be integers from 0 through 9007199254740991, without leading zeros.')
        segments.push({ kind: 'index', index: value })
      }
      whitespace()
      if (query[index++] !== ']') invalid('Close the bracket after one selector. Leading zeros, slices, unions, filters, and scripts are not supported.')
    } else invalid('Use .name, ["quoted key"], [0], .*, or [*] after $. Other JSONPath features are not supported.')
  }
  return segments
}

export function queryJsonPath(input: string, query: string): { text: string; report: JsonPathReport } {
  const segments = parseQuery(query)
  const root = parseJsonAst(input)
  // Keep path segments by reference: a long ancestor key must not expand into
  // thousands of full pointer strings before the output budget can reject it.
  let selected: { node: JsonNode; keys: string[] }[] = [{ node: root, keys: [] }]
  for (const segment of segments) {
    const next: typeof selected = []
    for (const { node, keys } of selected) {
      function add(child: JsonNode, key: string) {
        if (next.length === MATCH_LIMIT) {
          throw new Error('JSONPath exceeds 1,000 matches at a selection step, including intermediate steps. Narrow the query; no partial report is returned.')
        }
        next.push({ node: child, keys: [...keys, key] })
      }
      if (segment.kind === 'property' && node.kind === 'object') {
        const entry = node.entries.find((property) => property.key === segment.key)
        if (entry) add(entry.value, entry.key)
      } else if (segment.kind === 'index' && node.kind === 'array') {
        const child = node.items[segment.index]
        if (child) add(child, segment.index.toString())
      } else if (segment.kind === 'wildcard') {
        if (node.kind === 'object') {
          for (const entry of node.entries) add(entry.value, entry.key)
        } else if (node.kind === 'array') {
          node.items.forEach((child, index) => add(child, index.toString()))
        }
      }
    }
    selected = next
  }

  const report: JsonPathReport = { query, matchCount: selected.length, matches: [] }
  const { append, finish } = createJsonOutput('Complete JSONPath report would exceed 500,000 UTF-16 code units. Narrow the query or use a smaller document; no partial report is returned.')
  append(`{\n  "query": ${JSON.stringify(query)},\n  "matchCount": ${report.matchCount},\n  "matches": [`)
  for (const { node, keys } of selected) {
    const match: JsonPathMatch = {
      path: keys.reduce(appendJsonPointer, ''),
      kind: node.kind,
      json: serializeJsonAst(node),
    }
    append(report.matches.length ? ',\n' : '\n')
    append('    ' + JSON.stringify(match, null, 2).replaceAll('\n', '\n    '))
    report.matches.push(match)
  }
  append(report.matches.length ? '\n  ]\n}' : ']\n}')
  return { text: finish(), report }
}
