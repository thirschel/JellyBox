import { isAlias, isMap, isNode, isScalar, isSeq, parseDocument, stringify } from 'yaml'
import { assertWellFormed } from './text'

export type YamlDirection = 'yaml-to-json' | 'json-to-yaml'
export const YAML_INPUT_LIMIT = 100_000
export const YAML_OUTPUT_LIMIT = 500_000
const MAX_NODES = 10_000
const MAX_DEPTH = 40
const JSON_NUMBER = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/
type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue }

function decimalValue(source: string): string {
  const [mantissa = '', exponent = '0'] = source.toLowerCase().split('e')
  const negative = mantissa.startsWith('-')
  const unsigned = negative ? mantissa.slice(1) : mantissa
  const [whole = '', fraction = ''] = unsigned.split('.')
  const digits = (whole + fraction).replace(/^0+/, '')
  if (!digits) return negative ? '-0' : '0'
  const significant = digits.replace(/0+$/, '')
  return `${negative ? '-' : ''}${significant}e${Number(exponent) - fraction.length + digits.length - significant.length}`
}

function jsonNumber(value: number | bigint, source: string | undefined): number {
  if (!source || !JSON_NUMBER.test(source)) {
    throw new Error('Only JSON-style decimal numbers are supported. Rewrite hexadecimal, octal, leading-plus, or special YAML numbers explicitly.')
  }
  const number = Number(value)
  if (!Number.isFinite(number)) throw new Error('Nonfinite numbers cannot be converted to JSON/YAML.')
  if (Number.isInteger(number) && !Number.isSafeInteger(number)) {
    throw new Error('Integers must be within +/-9,007,199,254,740,991. Quote large identifiers to keep them as strings.')
  }
  if (decimalValue(source) === '-0') {
    throw new Error('Negative zero is not supported by this converter because serialization can lose its sign.')
  }
  if (decimalValue(source) !== decimalValue(number.toString())) {
    throw new Error('A number would lose decimal precision. Quote it as a string, or reduce its precision explicitly.')
  }
  return number
}

export function convertYaml(input: string, direction: YamlDirection): string {
  if (input.length > YAML_INPUT_LIMIT) throw new Error('YAML/JSON conversion accepts at most 100,000 UTF-16 code units.')
  assertWellFormed(input)
  if (direction === 'json-to-yaml') {
    try {
      JSON.parse(input)
    } catch {
      throw new Error('Invalid JSON. Enter one JSON value with quoted keys and no trailing commas or comments.')
    }
  }

  const document = parseDocument(direction === 'json-to-yaml' ? input.trim() : input, {
    version: '1.2',
    schema: 'core',
    intAsBigInt: true,
    uniqueKeys: true,
    strict: true,
    prettyErrors: false,
    resolveKnownTags: false,
    // "silent" would suppress parseDocument's multiple-document error.
    logLevel: 'error',
  })
  const issue = document.errors[0] ?? document.warnings[0]
  if (issue) {
    if (issue.code === 'MULTIPLE_DOCS') throw new Error('Multiple YAML documents are not supported. Convert one document at a time.')
    throw new Error(`Invalid or unsupported YAML/JSON: ${issue.message}`)
  }
  if (document.directives?.yaml.version !== '1.2') throw new Error('Only YAML 1.2 is supported; YAML 1.1 directives are not supported.')

  let nodeCount = 0
  function convert(node: unknown, depth: number): JsonValue {
    nodeCount += 1
    if (nodeCount > MAX_NODES) throw new Error('The document exceeds 10,000 values and keys. Use a smaller document.')
    if (depth > MAX_DEPTH) throw new Error('The document exceeds 40 levels of nesting. Use a shallower document.')
    if (node === null) return null
    if (!isNode(node)) throw new Error('This YAML structure is not supported by the JSON-compatible converter.')
    if (isAlias(node) || ('anchor' in node && node.anchor)) {
      throw new Error('YAML anchors and aliases are not supported, including cycles. Expand them explicitly within the input limit.')
    }
    if (node.tag) throw new Error('Explicit YAML tags are not supported. Use ordinary JSON-compatible values.')
    if (isScalar(node)) {
      if (node.value === null || typeof node.value === 'boolean') return node.value
      if (typeof node.value === 'string') {
        assertWellFormed(node.value)
        return node.value
      }
      if (typeof node.value === 'number' || typeof node.value === 'bigint') return jsonNumber(node.value, node.source)
      throw new Error('This scalar is not representable as a JSON value.')
    }
    if (isSeq(node)) return node.items.map((item) => convert(item, depth + 1))
    if (isMap(node)) {
      const object: { [key: string]: JsonValue } = Object.create(null)
      for (const pair of node.items) {
        if (!isScalar(pair.key) || typeof pair.key.value !== 'string') {
          throw new Error('Mapping keys must be strings. Quote numeric/boolean keys; complex keys are not supported.')
        }
        const key = convert(pair.key, depth + 1)
        if (typeof key !== 'string') throw new Error('Mapping keys must be strings.')
        if (Object.hasOwn(object, key)) throw new Error('Duplicate mapping keys are not supported by this converter.')
        object[key] = convert(pair.value, depth + 1)
      }
      return object
    }
    throw new Error('This YAML structure is not supported by the JSON-compatible converter.')
  }

  const value = convert(document.contents, 0)
  const output = direction === 'yaml-to-json'
    ? JSON.stringify(value, null, 2)
    : stringify(value, { version: '1.2', schema: 'core', aliasDuplicateObjects: false, lineWidth: 0 })
  if (output.length > YAML_OUTPUT_LIMIT) throw new Error('Converted output would exceed 500,000 code units. Use a smaller document.')
  return output
}
