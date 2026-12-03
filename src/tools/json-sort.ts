import { parseJsonAst, serializeJsonAst } from './json-ast'

export function sortJsonKeys(input: string): string {
  return serializeJsonAst(parseJsonAst(input), true)
}
