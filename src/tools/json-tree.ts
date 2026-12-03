import { JSON_AST_INPUT_LIMIT, parseJsonAst } from './json-ast'
import type { JsonNode } from './json-ast'

export function inspectJsonTree(input: string) {
  const root = parseJsonAst(input, { input: JSON_AST_INPUT_LIMIT, depth: 20, nodes: 2_000 })
  let nodes = 0
  let containerDepth = 0
  function visit(node: JsonNode, depth: number) {
    nodes += 1
    if (node.kind === 'object' || node.kind === 'array') {
      containerDepth = Math.max(containerDepth, depth + 1)
      if (node.kind === 'object') node.entries.forEach((entry) => visit(entry.value, depth + 1))
      else node.items.forEach((item) => visit(item, depth + 1))
    }
  }
  visit(root, 0)
  return { root, nodes, containerDepth }
}
