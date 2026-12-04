import { McpServer } from '@modelcontextprotocol/server'
import * as z from 'zod/v4'
import { compareLines } from '../src/text-lab/diff'
import { asciiReference } from '../src/tools/ascii'
import { decodeBase32, encodeBase32 } from '../src/tools/base32'
import { decodeBinary, encodeBinary } from '../src/tools/binary'
import { calculateChmod } from '../src/tools/chmod'
import { inspectCodePoints } from '../src/tools/code-points'
import { decodeDecimal, encodeDecimal } from '../src/tools/decimal'
import { generateUuids, hashText, SHA_ALGORITHMS } from '../src/tools/generate'
import { decodeHex, encodeHex } from '../src/tools/hex'
import { transformHtmlEntities } from '../src/tools/html-entities'
import { inspectIdn } from '../src/tools/idn'
import { calculateIpv4Cidr } from '../src/tools/ipv4-cidr'
import { convertJsonToCsv } from '../src/tools/json-csv'
import { diffJson } from '../src/tools/json-diff'
import { transformJsonFlatten } from '../src/tools/json-flatten'
import { sortJsonKeys } from '../src/tools/json-sort'
import { transformJsonString } from '../src/tools/json-string'
import { mimeHttpReference } from '../src/tools/mime-http'
import { decodeMorse, encodeMorse } from '../src/tools/morse'
import { convertNumberBase } from '../src/tools/number-base'
import { decodeOctal, encodeOctal } from '../src/tools/octal'
import { convertQueryString } from '../src/tools/query-string'
import { escapeRegexLiteral } from '../src/tools/regex-escape'
import { rot13 } from '../src/tools/rot13'
import { calculateSemver } from '../src/tools/semver'
import { generateSqlIn } from '../src/tools/sql-in'
import { generateSqlInsert } from '../src/tools/sql-insert'
import {
  cleanupText, convertCase, countText, decodeBase64, decodeBase64Url, encodeBase64, encodeBase64Url, transformJson, transformUrl,
} from '../src/tools/text'
import { convertTimestamp } from '../src/tools/timestamp'
import { transformUnicodeEscapes } from '../src/tools/unicode-escapes'
import { normalizeUnicode } from '../src/tools/unicode-normalization'
import { convertUnits, getUnits, UNIT_CATEGORIES, UNIT_CONVERSION_NOTE } from '../src/tools/units'
import { parseUrl } from '../src/tools/url-parser'
import { cleanUrlTracking } from '../src/tools/url-tracking'
import { generateUuidsV7 } from '../src/tools/uuid-v7'
import { convertYaml } from '../src/tools/yaml'

const INPUT_LIMIT = 65_536
const OUTPUT_LIMIT = 131_072
const inputText = z.string().max(INPUT_LIMIT)
const rawJson = inputText.describe('Raw JSON text, not an already-parsed value.')
const direction = z.enum(['encode', 'decode'])
const indent = z.enum(['2', '4', 'tab']).default('2').describe('Two spaces, four spaces, or one tab.')
const readOnly = { readOnlyHint: true, idempotentHint: true, openWorldHint: false }
const unitGroups = UNIT_CATEGORIES.map(({ value: category }) => ({
  category,
  codes: getUnits(category).map(({ value }) => value),
}))
const unit = z.enum(unitGroups.flatMap(({ codes }) => codes))
const unitsByCategory = unitGroups.map(({ category, codes }) => (
  `${category}: ${codes.join(', ')}`
)).join('; ')

function textResult(text: string) {
  if (text.length > OUTPUT_LIMIT) {
    throw new Error(`MCP output exceeds ${OUTPUT_LIMIT} UTF-16 code units. Use a smaller input.`)
  }
  return { content: [{ type: 'text' as const, text }] }
}

export function createMcpServer(): McpServer {
  const server = new McpServer({ name: 'jellybox', version: '0.1.0' })

  function register<Shape extends z.ZodRawShape>(
    name: string,
    description: string,
    shape: Shape,
    run: (input: z.output<ReturnType<typeof z.strictObject<Shape>>>) => string | Promise<string>,
    annotations = readOnly,
  ) {
    server.registerTool(name, { description, annotations, inputSchema: z.strictObject(shape) },
      async (args) => textResult(await run(args)))
  }

  function transform(name: string, description: string, run: (text: string) => string) {
    register(name, description, { text: inputText }, ({ text }) => run(text))
  }

  function codec(name: string, description: string, encode: (text: string) => string, decode: (text: string) => string) {
    register(name, description, { direction, text: inputText }, ({ direction, text }) => (
      direction === 'encode' ? encode(text) : decode(text)
    ))
  }

  register('json_format', 'Format raw JSON while preserving duplicate keys, numeric spelling, and string escapes.',
    { text: rawJson, indent }, ({ text, indent }) => transformJson(text, 'format', indent))
  register('json_minify', 'Remove insignificant JSON whitespace without changing any tokens.',
    { text: rawJson }, ({ text }) => transformJson(text, 'minify'))
  register('json_validate', 'Validate JSON syntax. Returns the original text if valid and an error otherwise.',
    { text: rawJson }, ({ text }) => transformJson(text, 'validate'))
  register('json_sort', 'Recursively sort decoded JSON object keys without changing array order or primitive tokens. Rejects duplicate keys.',
    { text: rawJson }, ({ text }) => sortJsonKeys(text))
  register('json_flatten', 'Convert raw JSON to typed JSON Pointer node records, or rebuild JSON from the records.',
    { text: rawJson, mode: z.enum(['flatten', 'unflatten']) }, ({ text, mode }) => transformJsonFlatten(text, mode))
  register('json_diff', 'Compare JSON values semantically, preserving exact numbers and ignoring object key order.',
    { text: rawJson.describe('A raw JSON object with exactly two properties: "left" and "right".') },
    ({ text }) => diffJson(text))
  register('json_string', 'Encode text as a JSON string literal including quotes, or decode a complete string literal.',
    { text: inputText, direction }, ({ text, direction }) => transformJsonString(text, direction))
  register('json_to_csv', 'Convert a JSON array of flat objects to CSV. Formula prefixing is on by default, but is not complete spreadsheet protection.',
    { text: rawJson, escapeFormulas: z.boolean().default(true) },
    async ({ text, escapeFormulas }) => (await convertJsonToCsv(text, escapeFormulas)).text)
  register('yaml_json', 'Convert JSON-compatible YAML 1.2 to JSON, or JSON to YAML. Rejects aliases, tags, and lossy numbers.',
    { text: inputText, direction: z.enum(['yaml-to-json', 'json-to-yaml']) },
    ({ text, direction }) => convertYaml(text, direction))

  register('base32', 'Encode or decode UTF-8 text with standard padded RFC 4648 Base32. Not for binary files.',
    { direction, text: inputText.describe('Plain UTF-8 text to encode, or padded Base32 text to decode.') },
    ({ direction, text }) => direction === 'encode' ? encodeBase32(text) : decodeBase32(text))
  register('base64', 'Encode or decode UTF-8 text with standard padded Base64 or unpadded Base64URL. Not for binary files.',
    { text: inputText, direction, variant: z.enum(['standard', 'url']).default('standard').describe('"url" selects Base64URL.') },
    ({ text, direction, variant }) => variant === 'url'
      ? (direction === 'encode' ? encodeBase64Url(text) : decodeBase64Url(text))
      : (direction === 'encode' ? encodeBase64(text) : decodeBase64(text)))
  transform('rot13', 'Apply ROT13 to ASCII letters. This is reversible obfuscation, not encryption.', rot13)
  codec('morse', 'Encode or decode an International Morse subset. Decoding uses uppercase letters and normalizes whitespace.', encodeMorse, decodeMorse)
  codec('utf8_hex', 'Convert between UTF-8 text and hexadecimal byte pairs.', encodeHex, decodeHex)
  codec('utf8_binary', 'Convert between UTF-8 text and eight binary digits per byte.', encodeBinary, decodeBinary)
  codec('utf8_decimal', 'Convert between UTF-8 text and space-separated decimal byte values.', encodeDecimal, decodeDecimal)
  codec('utf8_octal', 'Convert between UTF-8 text and three octal digits per byte.', encodeOctal, decodeOctal)
  register('html_entities', 'Escape markup characters or decode HTML5 text-context entities without rendering HTML.',
    { text: inputText, direction }, ({ text, direction }) => transformHtmlEntities(text, direction))
  register('unicode_escapes', 'Encode text as UTF-16 backslash-u escapes, or decode a sequence of those escapes.',
    { text: inputText, direction }, ({ text, direction }) => transformUnicodeEscapes(text, direction))

  register('url_component', 'Encode or decode one URL component. Decoding does not turn plus signs into spaces.',
    { text: inputText, direction }, ({ text, direction }) => transformUrl(text, direction))
  transform('url_parse', 'Inspect an absolute HTTP(S) URL and its query fields without fetching it. Do not send URLs with credentials or sensitive parameters.', parseUrl)
  transform('idn_inspect', 'Inspect a hostname as ASCII and verified Unicode A-label decoding. No DNS or hostname safety check.', inspectIdn)
  transform('url_tracking_clean', 'Strip known tracking parameters from an HTTP(S) URL without fetching it. Removing parameters can invalidate signatures.', cleanUrlTracking)
  register('query_string', 'Parse a URL form query to ordered JSON string pairs or build it from pairs. Keeps duplicate keys.',
    { text: inputText.describe('Query text in parse mode, or a JSON array of two-string pairs in build mode.'), mode: z.enum(['parse', 'build']) },
    ({ text, mode }) => convertQueryString(text, mode))

  transform('unicode_code_points', 'Inspect Unicode code points and their indices and UTF-8 bytes as JSON.', (text) => inspectCodePoints(text).text)
  register('unicode_normalize', 'Normalize Unicode text. Compatibility forms can change meaning.',
    { text: inputText, form: z.enum(['NFC', 'NFD', 'NFKC', 'NFKD']) },
    ({ text, form }) => normalizeUnicode(text, form).text)
  transform('regex_escape', 'Escape text as an ECMAScript regex literal fragment. Does not compile or run a pattern.', escapeRegexLiteral)
  transform('text_counts', 'Return word, Unicode code point, UTF-8 byte, and line counts as JSON.', (text) => JSON.stringify(countText(text)))
  register('text_case', 'Convert letter case or produce camelCase, snake_case, kebab-case, CONSTANT_CASE, dot.case, PascalCase, or path/case text. Path case is slash-delimited text, not a filesystem-safe path.',
    { text: inputText, mode: z.enum(['lower', 'upper', 'title', 'camel', 'snake', 'kebab', 'constant', 'dot', 'pascal', 'path']) },
    ({ text, mode }) => convertCase(text, mode))
  register('text_cleanup', 'Apply the selected line cleanup steps and normalize line endings to LF.', {
    text: inputText,
    trimLines: z.boolean().default(true),
    collapseSpaces: z.boolean().default(false),
    removeBlankLines: z.boolean().default(false),
    deduplicate: z.boolean().default(false),
    sort: z.enum(['none', 'ascending', 'descending']).default('none'),
  }, ({ text, ...options }) => cleanupText(text, options))
  register('line_diff', 'Return a unified line patch with three lines of context. Returns empty text if there are no changes.',
    { before: inputText, after: inputText }, ({ before, after }) => compareLines({ tool: 'diff', before, after }).text)

  register('sql_in', 'Generate a SQLite IN (...) fragment from one literal per line. No SQL execution.',
    { text: inputText, mode: z.enum(['text', 'numeric']).default('text') }, ({ text, mode }) => generateSqlIn(text, mode))
  register('sql_insert', 'Generate a SQLite INSERT statement from CSV, TSV, or flat JSON objects. No database access.',
    { text: inputText, format: z.enum(['csv', 'tsv', 'json']), tableName: inputText.describe('Destination table identifier, not SQL syntax.') },
    ({ text, format, tableName }) => generateSqlInsert(text, { format, tableName }).text)
  register('text_hash', 'Return a lowercase hexadecimal SHA digest of UTF-8 text (not password hashing).',
    { text: inputText, algorithm: z.enum(SHA_ALGORITHMS).default('SHA-256') }, ({ text, algorithm }) => hashText(text, algorithm))
  register('uuid_generate', 'Generate UUIDv4 or UUIDv7 values, one per line. Not authentication tokens.',
    { count: z.number().int().min(1).max(1_000).default(1), version: z.enum(['v4', 'v7']).default('v4') },
    ({ count, version }) => (version === 'v4' ? generateUuids(count) : generateUuidsV7(count)).join('\n'),
    { ...readOnly, idempotentHint: false })

  register('timestamp_convert', 'Convert Unix seconds, milliseconds, or timezone-qualified ISO text. Returns all three formats as JSON.',
    { text: inputText, source: z.enum(['seconds', 'milliseconds', 'iso']) },
    ({ text, source }) => JSON.stringify(convertTimestamp(text, source)))
  register('unit_convert', `Convert between two units in one category. ${UNIT_CONVERSION_NOTE} Unit codes by category: ${unitsByCategory}.`, {
    value: inputText.describe('A decimal number as text, optionally in scientific notation.'),
    category: z.enum(unitGroups.map(({ category }) => category)),
    from: unit.describe('Case-sensitive source unit code from the selected category.'),
    to: unit.describe('Case-sensitive target unit code from the selected category.'),
  }, ({ value, category, from, to }) => convertUnits(value, category, from, to))
  const radix = z.number().int().min(2).max(36)
  register('number_base', 'Convert a signed integer exactly between bases 2 through 36.',
    { text: inputText, from: radix, to: radix }, ({ text, from, to }) => convertNumberBase(text, from, to))
  transform('ascii_reference', 'Look up decimal ASCII code 0 through 127. Use empty text for the full table.', asciiReference)
  register('mime_http_reference', 'Look up common MIME types, extensions, HTTP statuses, or methods offline. Use empty text for the selected table.',
    { text: inputText, mode: z.enum(['mime', 'extension', 'status', 'method']) }, ({ text, mode }) => mimeHttpReference(text, mode))
  register('semver_calculate', 'Parse, compare, or increment strict SemVer 2.0.0 versions. No package version ranges.',
    { text: inputText.describe('A version string, or two newline-separated version strings to compare.'), operation: z.enum(['parse', 'compare', 'major', 'minor', 'patch']) },
    ({ text, operation }) => calculateSemver(text, operation))
  transform('chmod_calculate', 'Convert octal and symbolic Unix permission bits without touching the filesystem.', calculateChmod)
  transform('ipv4_cidr', 'Calculate IPv4 subnet boundaries and address ranges. No network access.', calculateIpv4Cidr)

  return server
}
