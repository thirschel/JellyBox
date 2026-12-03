import { appendJsonPointer, JSON_AST_DEPTH_LIMIT, JSON_AST_NODE_LIMIT, JSON_AST_OUTPUT_LIMIT, parseJsonAst, serializeJsonAst } from './json-ast'
import type { JsonNode } from './json-ast'

export type JsonFlattenMode = 'flatten' | 'unflatten'

type NodeRecord =
  | { path: string; kind: 'object' | 'array' }
  | { path: string; kind: 'primitive'; json: string }

const RECORD_INPUT_LIMIT = 500_000

function flatten(input: string): string {
  const root = parseJsonAst(input)
  const parts: string[] = []
  let length = 4
  function visit(node: JsonNode, path: string) {
    const record: NodeRecord = node.kind === 'object' || node.kind === 'array'
      ? { path, kind: node.kind }
      : { path, kind: 'primitive', json: node.raw }
    const part = (parts.length ? ',\n' : '') + '  ' + JSON.stringify(record, null, 2).replaceAll('\n', '\n  ')
    if (length + part.length > JSON_AST_OUTPUT_LIMIT) {
      throw new Error('Complete node-record output would exceed 500,000 UTF-16 code units. Use a smaller document.')
    }
    length += part.length
    parts.push(part)
    if (node.kind === 'object') {
      for (const entry of node.entries) visit(entry.value, appendJsonPointer(path, entry.key))
    } else if (node.kind === 'array') {
      node.items.forEach((item, index) => visit(item, appendJsonPointer(path, index.toString())))
    }
  }
  visit(root, '')
  return '[\n' + parts.join('') + '\n]'
}

function readRecord(node: JsonNode): NodeRecord {
  if (node.kind !== 'object') throw new Error('Each node record must be an object with path and kind fields.')
  const fields = new Map(node.entries.map((entry) => [entry.key, entry.value]))
  const path = fields.get('path')
  const kind = fields.get('kind')
  if (path?.kind !== 'string' || kind?.kind !== 'string') {
    throw new Error('Each node record needs string path and kind fields.')
  }
  if (kind.value === 'object' || kind.value === 'array') {
    if (fields.size !== 2) throw new Error('Container records allow only path and kind fields.')
    return { path: path.value, kind: kind.value }
  }
  const json = fields.get('json')
  if (kind.value !== 'primitive' || json?.kind !== 'string' || fields.size !== 3) {
    throw new Error('Primitive records require exactly path, kind: "primitive", and json as a raw JSON token string.')
  }
  return { path: path.value, kind: 'primitive', json: json.value }
}

function pointerSegments(path: string): string[] {
  if (path === '') return []
  if (!path.startsWith('/') || /~(?:[^01]|$)/.test(path)) {
    throw new Error('Use RFC 6901 JSON Pointer paths: "" for the root, "/" between keys, ~0 for "~", and ~1 for "/".')
  }
  return path.slice(1).split('/').map((part) => part.replace(/~[01]/g, (escape) => escape === '~0' ? '~' : '/'))
}

function unflatten(input: string): string {
  const records = parseJsonAst(input, { input: RECORD_INPUT_LIMIT, depth: 2, nodes: JSON_AST_NODE_LIMIT * 4 + 1 })
  if (records.kind !== 'array' || records.items.length === 0) {
    throw new Error('Enter a nonempty JSON array of typed node records, starting with the root at path "".')
  }
  if (records.items.length > JSON_AST_NODE_LIMIT) throw new Error('Accepts at most 10,000 node records, including the root.')
  const nodes = new Map<string, JsonNode>()
  const ancestors: string[] = []
  let root: JsonNode | undefined
  for (const item of records.items) {
    const record = readRecord(item)
    const segments = pointerSegments(record.path)
    if (nodes.has(record.path)) throw new Error('Duplicate JSON Pointer paths are not allowed.')
    if (segments.length + (record.kind === 'primitive' ? 0 : 1) > JSON_AST_DEPTH_LIMIT) {
      throw new Error('Reconstructed JSON accepts at most 40 nested containers. The root container counts as level 1.')
    }
    let node: JsonNode
    if (record.kind === 'primitive') {
      node = parseJsonAst(record.json)
      if (node.kind === 'object' || node.kind === 'array' || node.raw !== record.json) {
        throw new Error('The json field must contain exactly one raw JSON primitive token, without surrounding whitespace or containers.')
      }
    } else {
      node = record.kind === 'object' ? { kind: 'object', entries: [] } : { kind: 'array', items: [] }
    }
    if (!root) {
      if (record.path !== '') throw new Error('The first node record must be the root at path "".')
      root = node
    } else {
      const parentPath = record.path.slice(0, record.path.lastIndexOf('/'))
      const parent = nodes.get(parentPath)
      if (!parent) throw new Error('Each node record must follow its existing parent. Missing parents are not inferred.')
      if (parent.kind !== 'object' && parent.kind !== 'array') throw new Error('A primitive node cannot contain children. Check colliding paths.')
      while (ancestors.length && ancestors.at(-1) !== parentPath) ancestors.pop()
      if (!ancestors.length) throw new Error('Records must follow depth-first parent-before-child order; do not reopen an earlier subtree.')
      const key = segments.at(-1)
      if (key === undefined) throw new Error('Only the first record may use the root path.')
      if (parent.kind === 'array') {
        if (!/^(?:0|[1-9]\d*)$/.test(key) || key !== parent.items.length.toString()) {
          throw new Error('Array indices must be canonical, contiguous decimal indices starting at 0. Sparse arrays and "-" are not supported.')
        }
        parent.items.push(node)
      } else {
        parent.entries.push({ key, keyJson: JSON.stringify(key), value: node })
      }
    }
    nodes.set(record.path, node)
    if (node.kind === 'object' || node.kind === 'array') ancestors.push(record.path)
  }
  if (!root) throw new Error('Include a root node record.')
  return serializeJsonAst(root)
}

export function transformJsonFlatten(input: string, mode: JsonFlattenMode): string {
  return mode === 'flatten' ? flatten(input) : unflatten(input)
}
