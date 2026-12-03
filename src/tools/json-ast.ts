import { assertWellFormed } from './text'

export const JSON_AST_INPUT_LIMIT = 100_000
export const JSON_AST_OUTPUT_LIMIT = 500_000
export const JSON_AST_DEPTH_LIMIT = 40
export const JSON_AST_NODE_LIMIT = 10_000

interface JsonParseLimits {
  input: number
  depth: number
  nodes: number
}

const DEFAULT_PARSE_LIMITS: JsonParseLimits = {
  input: JSON_AST_INPUT_LIMIT,
  depth: JSON_AST_DEPTH_LIMIT,
  nodes: JSON_AST_NODE_LIMIT,
}

export type JsonPrimitive =
  | { kind: 'string'; raw: string; value: string }
  | { kind: 'number'; raw: string }
  | { kind: 'boolean'; raw: 'true' | 'false' }
  | { kind: 'null'; raw: 'null' }

export interface JsonProperty {
  key: string
  keyJson: string
  value: JsonNode
}

export type JsonNode =
  | JsonPrimitive
  | { kind: 'object'; entries: JsonProperty[] }
  | { kind: 'array'; items: JsonNode[] }

export function parseJsonAst(text: string, limits: JsonParseLimits = DEFAULT_PARSE_LIMITS): JsonNode {
  if (text.length > limits.input) {
    throw new Error(`JSON input accepts at most ${limits.input.toLocaleString('en-US')} UTF-16 code units, including whitespace.`)
  }
  assertWellFormed(text)
  let index = 0
  let nodes = 0
  const number = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y

  function invalid(detail: string): never {
    throw new Error(`Invalid JSON at code unit ${index + 1}. ${detail}`)
  }

  function whitespace() {
    while (index < text.length && /[ \t\r\n]/.test(text[index]!)) index += 1
  }

  function string(): Extract<JsonPrimitive, { kind: 'string' }> {
    const start = index++
    while (index < text.length) {
      const character = text[index++]
      if (character === '"') {
        const raw = text.slice(start, index)
        const value: unknown = JSON.parse(raw)
        if (typeof value !== 'string') invalid('Expected a JSON string.')
        return { kind: 'string', raw, value }
      }
      if (character === '\\') {
        const escape = text[index++]
        if (escape === 'u') {
          if (!/^[\da-fA-F]{4}$/.test(text.slice(index, index + 4))) invalid('Use four hex digits after \\u.')
          index += 4
        } else if (escape === undefined || !'"\\/bfnrt'.includes(escape)) {
          invalid('Use a valid JSON string escape.')
        }
      } else if (character !== undefined && character.charCodeAt(0) < 0x20) {
        invalid('Escape control characters inside strings.')
      }
    }
    return invalid('Close the JSON string with a double quote.')
  }

  function value(depth: number): JsonNode {
    whitespace()
    nodes += 1
    if (nodes > limits.nodes) {
      throw new Error(`JSON accepts at most ${limits.nodes.toLocaleString('en-US')} value nodes, including the root. Object keys are not separate nodes.`)
    }
    const character = text[index]
    if (character === '{' || character === '[') {
      if (depth === limits.depth) throw new Error(`JSON accepts at most ${limits.depth} nested containers. The root container counts as level 1.`)
      index += 1
      whitespace()
      if (character === '{') {
        const entries: JsonProperty[] = []
        const keys = new Set<string>()
        if (text[index] === '}') {
          index += 1
          return { kind: 'object', entries }
        }
        while (true) {
          if (text[index] !== '"') invalid('Object keys must be double-quoted strings.')
          const key = string()
          if (keys.has(key.value)) throw new Error('JSON contains duplicate decoded object keys. Each key must be unique within its object.')
          keys.add(key.value)
          whitespace()
          if (text[index++] !== ':') invalid('Separate each object key and value with a colon.')
          entries.push({ key: key.value, keyJson: key.raw, value: value(depth + 1) })
          whitespace()
          const separator = text[index++]
          if (separator === '}') return { kind: 'object', entries }
          if (separator !== ',') invalid('Separate object entries with commas and close the object.')
          whitespace()
        }
      }
      const items: JsonNode[] = []
      if (text[index] === ']') {
        index += 1
        return { kind: 'array', items }
      }
      while (true) {
        items.push(value(depth + 1))
        whitespace()
        const separator = text[index++]
        if (separator === ']') return { kind: 'array', items }
        if (separator !== ',') invalid('Separate array values with commas and close the array.')
      }
    }
    if (character === '"') return string()
    for (const literal of ['true', 'false', 'null'] as const) {
      if (text.startsWith(literal, index)) {
        index += literal.length
        return literal === 'null' ? { kind: 'null', raw: literal } : { kind: 'boolean', raw: literal }
      }
    }
    number.lastIndex = index
    const match = number.exec(text)
    if (!match) return invalid('Enter one JSON value, object, or array.')
    index = number.lastIndex
    return { kind: 'number', raw: match[0] }
  }

  const root = value(0)
  whitespace()
  if (index !== text.length) invalid('Remove trailing content after the JSON value.')
  return root
}

export function appendJsonPointer(path: string, key: string): string {
  return `${path}/${key.replaceAll('~', '~0').replaceAll('/', '~1')}`
}

export function createJsonOutput(error: string) {
  const parts: string[] = []
  let length = 0
  function append(text: string) {
    if (length + text.length > JSON_AST_OUTPUT_LIMIT) throw new Error(error)
    length += text.length
    parts.push(text)
  }
  return { append, finish: () => parts.join('') }
}

export function serializeJsonAst(root: JsonNode, sortKeys = false): string {
  const { append, finish } = createJsonOutput('Complete JSON output would exceed 500,000 UTF-16 code units. Use a smaller document.')
  function newline(depth: number) {
    append('\n' + '  '.repeat(depth))
  }
  function visit(node: JsonNode, depth: number) {
    if (node.kind !== 'object' && node.kind !== 'array') {
      append(node.raw)
      return
    }
    const object = node.kind === 'object'
    append(object ? '{' : '[')
    if (node.kind === 'object') {
      const entries = sortKeys
        ? [...node.entries].sort((left, right) => left.key < right.key ? -1 : left.key > right.key ? 1 : 0)
        : node.entries
      entries.forEach((entry, index) => {
        if (index) append(',')
        newline(depth + 1)
        append(entry.keyJson)
        append(': ')
        visit(entry.value, depth + 1)
      })
      if (entries.length) newline(depth)
    } else {
      node.items.forEach((item, index) => {
        if (index) append(',')
        newline(depth + 1)
        visit(item, depth + 1)
      })
      if (node.items.length) newline(depth)
    }
    append(object ? '}' : ']')
  }
  visit(root, 0)
  return finish()
}
