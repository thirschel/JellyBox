import {
  cleanupText, convertCase, countText, decodeBase64, decodeBase64Url, encodeBase64, encodeBase64Url, transformJson, transformUrl,
} from './text'
import type { Base64Variant, CaseMode, CleanupOptions, Direction, JsonIndent, JsonMode } from './text'
import { boundedInteger, generatePasswords, generateUuids, hashText } from './generate'
import type { ShaAlgorithm } from './generate'
import { convertTimestamp } from './timestamp'
import type { TimestampSource } from './timestamp'
import { FILE_TOOLS } from '../files/catalog'
import { CSV_TOOLS } from '../csv/catalog'
import { IMAGE_TOOLS } from '../images/catalog'
import { TEXT_LAB_TOOLS } from '../text-lab/catalog'
import { ARCHIVE_TOOLS } from '../archives/catalog'
import { generateQr } from './qr'
import type { QrCode, QrDimension } from './qr'
import { convertUnits, defaultUnitPair, UNIT_CONVERSION_NOTE } from './units'
import type { UnitCategory } from './units'
import { decodeJwt } from './jwt'
import { convertYaml } from './yaml'
import type { YamlDirection } from './yaml'
import { transformJsonString } from './json-string'
import { parseUrl } from './url-parser'
import { decodeHex, encodeHex } from './hex'
import { convertQueryString } from './query-string'
import type { QueryStringMode } from './query-string'
import { convertNumberBase } from './number-base'
import { transformHtmlEntities } from './html-entities'
import type { SqlInMode } from './sql-in'
import type { NormalizationForm } from './unicode-normalization'
import type { ReferenceMode } from './mime-http'
import type { SemverOperation } from './semver'
import type { JsonFlattenMode } from './json-flatten'
import type { HmacOptions } from './hmac'
import type { RandomStringPreset } from './random-string'
import type { SqlInsertSettings } from './sql-insert'
import type { JsonNode } from './json-ast'
import type { JsonPathReport } from './json-path'
import type { UuidVersion } from './uuid-v7'
import type { XmlIndent, XmlMode } from './xml'
import type { ContrastReport } from './contrast-checker'
import type { WhitespaceInspection } from './whitespace-visualizer'
import { NATIVE_PDF_TOOLS } from '../native-pdf/catalog'
import type { IconName } from '../components/Icon'

export const CATEGORIES = ['Data', 'Text', 'Generators', 'Converters', 'Time', 'Files', 'Images', 'Native PDF (server)'] as const
export type Category = typeof CATEGORIES[number]

export const CATEGORY_ROUTES: Record<Category, string> = {
  Data: 'category/data',
  Text: 'category/text',
  Generators: 'category/generators',
  Converters: 'category/converters',
  Time: 'category/time',
  Files: 'category/files',
  Images: 'category/images',
  'Native PDF (server)': 'category/native-pdf',
}

export const CATEGORY_META: Record<Category, { label: string; icon: IconName; tone: 'primary' | 'secondary' | 'tertiary'; blurb: string }> = {
  Data: { label: 'Data & formats', icon: 'data_object', tone: 'primary', blurb: 'Format, inspect, and compare structured text, encode values, generate HMACs, and prepare SQL or CSV.' },
  Text: { label: 'Text', icon: 'text_fields', tone: 'primary', blurb: 'Count, transform, clean up, compare, and test patterns against text.' },
  Generators: { label: 'Generators', icon: 'casino', tone: 'secondary', blurb: 'Create UUID v4 or v7 values, random passwords, and QR codes locally.' },
  Converters: { label: 'Converters', icon: 'straighten', tone: 'tertiary', blurb: 'Convert measurements and decimal or binary storage units.' },
  Time: { label: 'Time', icon: 'schedule', tone: 'tertiary', blurb: 'Convert Unix timestamps or compare ISO calendar dates without time zones.' },
  Files: { label: 'Files', icon: 'description', tone: 'secondary', blurb: 'Inspect local files, calculate checksums, and create or extract ZIP archives.' },
  Images: { label: 'Images', icon: 'image', tone: 'primary', blurb: 'Check text color contrast, or resize, convert, crop, rotate, and re-encode static PNG, JPEG, and WebP images.' },
  'Native PDF (server)': { label: 'Native PDF (server)', icon: 'description', tone: 'tertiary', blurb: 'Merge PDFs, extract pages, or reorder pages on this Jellybox server only after fresh consent. Page assembly is not sanitization.' },
}

export const TEXT_TOOLS = [
  { id: 'json', name: 'JSON', glyph: '{}', category: 'Data', description: 'Format, validate, or minify JSON without changing number values or removing duplicate keys.', action: 'Run JSON', hasInput: true },
  { id: 'json-sort', name: 'JSON key sorter', glyph: 'a:z', category: 'Data', description: 'Sort object keys recursively without changing number spelling, string escapes, or array order.', action: 'Sort JSON keys', hasInput: true, inputHint: 'Up to 100,000 input / 500,000 output UTF-16 code units, 40 container levels, and 10,000 value nodes. No truncation.' },
  { id: 'json-flatten', name: 'JSON flatten / unflatten', glyph: '/0', category: 'Data', description: 'Convert JSON to reversible typed JSON Pointer node records, or rebuild JSON from those records.', action: 'Convert JSON records', hasInput: true, inputHint: 'Flatten: 100,000 input code units. Unflatten: 500,000 record-input units. Both: 500,000 output units, 40 data container levels, 10,000 nodes.' },
  { id: 'json-diff', name: 'JSON semantic diff', glyph: '!=', category: 'Data', description: 'Compare two JSON values by meaning, ignoring object order and preserving exact decimal numbers in a complete change report.', action: 'Compare JSON', hasInput: true, inputHint: 'One {"left":...,"right":...} envelope: 100,000 input units, 40 container levels including envelope, 10,000 total value nodes. Report: 1,000 changes / 500,000 units.' },
  { id: 'json-tree', name: 'JSON tree viewer', glyph: '{+}', category: 'Data', description: 'Explore JSON with expandable objects and arrays, raw primitive values, and complete original-JSON exports.', action: 'View JSON tree', hasInput: true, inputHint: 'Up to 100,000 original input/output UTF-16 code units, 20 container levels, and 2,000 rendered value nodes including root. No truncation.' },
  { id: 'json-path', name: 'JSONPath Tester', glyph: '$.*', category: 'Data', description: 'Query JSON with a supported subset: root, child properties, array indices, and child wildcards. Keeps exact number tokens.', action: 'Run JSONPath', hasInput: true, inputHint: 'Document: 100,000 UTF-16 units, 40 container levels, 10,000 value nodes. Query: 4,096 units, 64 child segments. Each selection: 1,000 matches. Complete report: 500,000 units. No truncation.' },
  { id: 'xml', name: 'XML formatter / validator', glyph: '</>', category: 'Data', description: 'Validate XML 1.0 or format structural whitespace while preserving mixed content, source markup, and xml:space subtrees.', action: 'Run XML', hasInput: true, inputHint: 'Inclusive limits: 100,000 input UTF-16 units, 64 element levels, 10,000 input lexical nodes including attributes, 500,000 output units. No truncation.' },
  { id: 'json-string', name: 'JSON string escapes', glyph: '""', category: 'Data', description: 'Escape text as a complete JSON string literal, or unescape a JSON string back to text.', action: 'Convert JSON string', hasInput: true, inputHint: 'Up to 100,000 text / 500,000 JSON UTF-16 code units, including quotes and escapes. No truncation.' },
  { id: 'json-csv', name: 'JSON to CSV', glyph: ',,', category: 'Data', description: 'Convert pasted flat JSON objects to a complete CSV with columns in first-seen key order.', action: 'Convert to CSV', hasInput: true, inputHint: 'Up to 100,000 input/output UTF-16 code units; 1,000 rows, 100 columns, 20,000 aligned cells/nodes, and two JSON container levels. Names: 256; text cells: 16,384 code units.' },
  { id: 'base64', name: 'Base64', glyph: '64', category: 'Data', description: 'Encode Unicode text as standard Base64 or Base64URL, or decode either explicit alphabet back to UTF-8 text.', action: 'Convert text', hasInput: true, inputHint: 'Up to 2,000,000 input code units; encoded output up to 8,000,000 code units. UTF-8 text only.' },
  { id: 'base32', name: 'Base32', glyph: '32', category: 'Data', description: 'Encode UTF-8 text as RFC 4648 Base32, or decode padded Base32 back to text.', action: 'Convert text', hasInput: true, inputHint: 'Encode: up to 1,000,000 UTF-8 bytes. Decode: up to 1,600,000 code units, including whitespace.' },
  { id: 'rot13', name: 'ROT13', glyph: '13', category: 'Data', description: 'Obfuscate ASCII letters with ROT13. Apply the same operation to restore text. This is not encryption.', action: 'Apply ROT13', hasInput: true, inputHint: 'Up to 2,000,000 input and output UTF-16 code units; no expansion or truncation.' },
  { id: 'morse', name: 'Morse code', glyph: '.-', category: 'Data', description: 'Encode or decode a documented International Morse subset with explicit letter and word separators.', action: 'Convert Morse', hasInput: true, inputHint: 'Inclusive limits: encode 100,000 text units to 699,999 Morse units; decode 700,000 input units including whitespace to 100,000 text units. UTF-16; no truncation.' },
  { id: 'hex', name: 'UTF-8 hex', glyph: '16', category: 'Data', description: 'Encode Unicode text as hexadecimal UTF-8 bytes, or decode hex back to strict UTF-8 text.', action: 'Convert text', hasInput: true, inputHint: 'Encode: up to 1,000,000 UTF-8 bytes. Decode: up to 2,000,000 code units, including separators.' },
  { id: 'binary', name: 'UTF-8 binary', glyph: '02', category: 'Data', description: 'Encode Unicode text as eight-bit UTF-8 bytes, or decode binary bytes back to strict UTF-8 text.', action: 'Convert text', hasInput: true, inputHint: 'Inclusive limits: 100,000 text UTF-16 code units / UTF-8 bytes; 1,000,000 binary input code units; 899,999 output digits and spaces. No truncation.' },
  { id: 'decimal', name: 'UTF-8 decimal', glyph: '10', category: 'Data', description: 'Encode Unicode text as decimal UTF-8 byte values, or decode decimal bytes back to strict UTF-8 text.', action: 'Convert text', hasInput: true, inputHint: 'Inclusive limits: 100,000 text UTF-16 code units / UTF-8 bytes; 1,000,000 decimal input code units; 399,999 output digits and spaces. No truncation.' },
  { id: 'octal', name: 'UTF-8 octal', glyph: '08', category: 'Data', description: 'Encode Unicode text as three-digit octal UTF-8 bytes, or decode octal bytes back to strict UTF-8 text.', action: 'Convert text', hasInput: true, inputHint: 'Inclusive limits: 100,000 text UTF-16 code units / UTF-8 bytes; 1,000,000 octal input code units; 399,999 output digits and spaces. No truncation.' },
  { id: 'url', name: 'URL components', glyph: '%', category: 'Data', description: 'Encode or decode one URL component, such as a query value or a path segment.', action: 'Convert component', hasInput: true },
  { id: 'url-parser', name: 'URL parser', glyph: '://', category: 'Data', description: 'Inspect an absolute HTTP(S) URL as JSON without opening or fetching it.', action: 'Parse URL', hasInput: true, inputHint: 'Up to 65,536 code units; complete JSON output up to 500,000 code units.' },
  { id: 'idn', name: 'Punycode / IDN inspector', glyph: 'xn--', category: 'Data', description: 'Inspect a hostname as browser-normalized ASCII and round-trip-verified Unicode, without DNS or a safety verdict.', action: 'Inspect hostname', hasInput: true, inputHint: 'Inclusive limits: 1,024 input UTF-16 units; ASCII labels 1-63 characters, domain 253 excluding one optional trailing dot; complete JSON 50,000 units.' },
  { id: 'url-tracking', name: 'URL tracking cleaner', glyph: '?-', category: 'Data', description: 'Remove known tracking parameters from an HTTP(S) URL and export the cleaned URL with a removal report.', action: 'Clean URL', hasInput: true, inputHint: 'Up to 65,536 input code units, 1,000 nonempty query entries, and 100,000 JSON output code units. No truncation.' },
  { id: 'query-string', name: 'Query string', glyph: '?&', category: 'Data', description: 'Parse query text into ordered JSON pairs, or build a query while keeping repeated keys and empty values.', action: 'Convert query', hasInput: true, inputHint: 'Up to 100,000 code units, 1,000 pairs, and 2 JSON container levels. Query text or JSON pairs only.' },
  { id: 'html-entities', name: 'HTML entities', glyph: '&;', category: 'Data', description: 'Escape HTML characters or decode HTML5 named and numeric references to plain text.', action: 'Convert entities', hasInput: true, inputHint: 'Up to 2,000,000 input and 8,000,000 output UTF-16 code units; no truncation.' },
  { id: 'unicode-escapes', name: 'Unicode escape converter', glyph: '\\u', category: 'Data', description: 'Encode text as UTF-16 \\uXXXX escape sequences, or decode a strict sequence of escapes to text.', action: 'Convert Unicode escapes', hasInput: true, inputHint: 'Up to 100,000 raw/decoded UTF-16 code units and 600,000 escape-sequence code units. No truncation.' },
  { id: 'code-points', name: 'Unicode code-point inspector', glyph: 'U+', category: 'Data', description: 'Inspect each Unicode code point as JSON with UTF-8 bytes and UTF-16 code units.', action: 'Inspect code points', hasInput: true, inputHint: 'Up to 2,048 code points (4,096 UTF-16 code units); complete JSON up to 500,000 code units. No truncation.' },
  { id: 'unicode-normalization', name: 'Unicode normalization', glyph: 'NFC', category: 'Data', description: 'Normalize Unicode text with an explicit NFC, NFD, NFKC, or NFKD form and compare code-point counts.', action: 'Normalize Unicode', hasInput: true, inputHint: 'Inclusive limits: 100,000 input and 400,000 normalized output UTF-16 code units. Expansion beyond the limit fails; no truncation.' },
  { id: 'sql-in', name: 'SQL IN-clause generator', glyph: 'IN', category: 'Data', description: 'Build a SQLite string-literal or numeric IN (...) fragment from one value per line. No database connection.', action: 'Generate IN fragment', hasInput: true, inputHint: 'Up to 100,000 input code units, 1,000 rows, and 200,000 output code units. Numeric mode: at most 100 digits per value.' },
  { id: 'sql-insert', name: 'SQL INSERT generator', glyph: 'SQL', category: 'Data', description: 'Generate a complete SQLite INSERT from pasted CSV, TSV, or flat JSON objects. No database connection.', action: 'Generate INSERT', hasInput: true, inputHint: 'Up to 100,000 input/output UTF-16 code units; 1,000 data rows, 100 columns, 20,000 cells. Names: 256; text cells: 16,384 code units. JSON: 20,000 nodes, two container levels.' },
  { id: 'regex-escape', name: 'Regex literal escape', glyph: '\\.', category: 'Data', description: 'Escape text for an ECMAScript literal pattern with RegExp.escape semantics, without compiling or testing regexes.', action: 'Escape regex literal', hasInput: true, inputHint: 'Up to 100,000 input and 500,000 escaped output UTF-16 code units. No truncation.' },
  { id: 'counts', name: 'Text counts', glyph: '123', category: 'Text', description: 'Count words, Unicode characters, UTF-8 bytes, and lines in your text.', action: 'Count text', hasInput: true },
  { id: 'case', name: 'Case converter', glyph: 'Aa', category: 'Text', description: 'Change letter case or make camelCase, snake_case, kebab-case, CONSTANT_CASE, dot.case, PascalCase, or path/case text.', action: 'Convert case', hasInput: true },
  { id: 'cleanup', name: 'Text cleanup', glyph: '//', category: 'Text', description: 'Tidy a list or a block of text. Choose exactly what to change.', action: 'Clean up text', hasInput: true },
  { id: 'whitespace-visualizer', name: 'Whitespace Visualizer', glyph: 'SP', category: 'Text', description: 'Reveal spaces, tabs, trailing whitespace, and LF line endings in a read-only view without editing source text.', action: 'Visualize whitespace', hasInput: true, inputHint: 'Inclusive limits: 20,000 input/source-output UTF-16 units, 1,000 LF-delimited lines, and 2,000 text/space/tab runs. No truncation.' },
  { id: 'uuid', name: 'UUID generator', glyph: 'ID', category: 'Generators', description: 'Generate random UUIDv4 or timestamp-based UUIDv7 (RFC 9562) with browser cryptography.', action: 'Generate UUIDs', hasInput: false },
  { id: 'password', name: 'Password generator', glyph: '**', category: 'Generators', description: 'Generate random passwords with the length and character groups you choose.', action: 'Generate passwords', hasInput: false },
  { id: 'random-string', name: 'Random string generator', glyph: 'aZ', category: 'Data', description: 'Generate random strings from a URL-safe NanoID-style alphabet or your own Unicode symbols.', action: 'Generate strings', hasInput: false },
  { id: 'hmac', name: 'HMAC generator', glyph: 'MAC', category: 'Data', description: 'Generate an HMAC-SHA-256, SHA-384, or SHA-512 message authentication code with a separate secret key.', action: 'Generate HMAC', hasInput: true, inputHint: 'Message: up to 100,000 UTF-16 code units and 100,000 UTF-8 bytes, inclusive. Empty text is valid.' },
  { id: 'hash', name: 'Text hashing', glyph: '#', category: 'Data', description: 'Calculate a SHA-256, SHA-384, or SHA-512 digest of UTF-8 text in your browser.', action: 'Calculate hash', hasInput: true },
  { id: 'timestamp', name: 'Timestamp converter', glyph: 's', category: 'Time', description: 'Convert Unix seconds, Unix milliseconds, and timezone-qualified ISO timestamps.', action: 'Convert timestamp', hasInput: true },
  { id: 'date-difference', name: 'Date Difference', glyph: 'd', category: 'Time', description: 'Compare two ISO calendar dates as signed end-minus-start days, without time zones or daylight-saving shifts.', action: 'Compare dates', hasInput: true, inputHint: 'Two exact YYYY-MM-DD dates, 10 ASCII characters each. Years 0000-9999, inclusive; no surrounding whitespace, times, or time zones.' },
  { id: 'qr', name: 'QR generator', glyph: 'QR', category: 'Generators', description: 'Encode text or a URL as a QR code, then download a local PNG or SVG.', action: 'Generate QR code', hasInput: true, inputHint: 'Up to 2,000 UTF-8 bytes; no truncation.' },
  { id: 'units', name: 'Unit converter', glyph: '1:1', category: 'Converters', description: 'Convert length, mass, temperature, time, speed, and decimal or binary storage units.', action: 'Convert units', hasInput: true, inputHint: 'Enter one finite decimal or scientific-notation number.' },
  { id: 'jwt', name: 'JWT decoder', glyph: 'JWT', category: 'Data', description: 'Inspect a compact JWS header and claims as unverified JSON. Does not verify signatures.', action: 'Decode JWT', hasInput: true, inputHint: 'Up to 65,536 code units. Compact JWS only; encrypted JWE is unsupported.' },
  { id: 'yaml', name: 'YAML / JSON', glyph: 'YML', category: 'Data', description: 'Convert a JSON-compatible YAML 1.2 document to JSON, or JSON to YAML.', action: 'Convert document', hasInput: true, inputHint: 'Up to 100,000 code units, 40 nesting levels, and 10,000 values and keys.' },
  { id: 'number-base', name: 'Number base converter', glyph: '01', category: 'Data', description: 'Convert signed integers between explicit bases 2-36 without losing precision.', action: 'Convert integer', hasInput: true, inputHint: 'Up to 4,096 digits and 8,192 total input code units. Output is limited to 16,384 code units, including a minus sign.' },
  { id: 'ascii', name: 'ASCII reference', glyph: 'A7', category: 'Data', description: 'Look up ASCII codes 0-127 or copy a complete decimal, hex, octal, and binary reference table.', action: 'Look up ASCII', hasInput: true, inputHint: 'Enter a decimal code from 0 to 127, or leave empty for all 128 codes. Up to 64 input code units.' },
  { id: 'mime-http', name: 'MIME / HTTP reference', glyph: 'M/H', category: 'Data', description: 'Look up common MIME types, extension associations, HTTP status codes, and methods in a curated offline reference.', action: 'Look up reference', hasInput: true, inputHint: 'Up to 256 input UTF-16 code units, including surrounding ASCII whitespace; 32,768 complete JSON output code units. Empty input exports the selected bundled table.' },
  { id: 'semver', name: 'SemVer calculator', glyph: '1.2', category: 'Data', description: 'Parse, compare, or increment strict SemVer 2.0.0 versions without rounding large components. No ranges.', action: 'Calculate version', hasInput: true, inputHint: 'Inclusive limits: 4,096 total input code units; 1,024 per version; 128 ASCII characters per component/identifier; 32,768 complete JSON output code units.' },
  { id: 'chmod', name: 'chmod calculator', glyph: 'rwx', category: 'Data', description: 'Convert octal or symbolic Unix permission bits, including setuid, setgid, and sticky bits. No filesystem operations.', action: 'Calculate permissions', hasInput: true, inputHint: 'Enter 3/4 octal digits or exactly 9 permission characters. Inclusive limits: 64 input and 4,096 complete JSON output UTF-16 code units.' },
  { id: 'ipv4-cidr', name: 'IPv4 / CIDR calculator', glyph: '/24', category: 'Data', description: 'Calculate IPv4 subnet boundaries, masks, and address/host ranges locally, including /31 and /32. No DNS or network access.', action: 'Calculate subnet', hasInput: true, inputHint: 'Four decimal octets with optional /0 through /32; plain IPv4 means /32. Inclusive limits: 64 input and 4,096 complete JSON output UTF-16 code units.' },
  { id: 'contrast-checker', name: 'Contrast Checker', glyph: 'Aa', category: 'Images', description: 'Check the WCAG 2.2 contrast ratio of two opaque sRGB hex colors for normal and large text.', action: 'Check contrast', hasInput: true, inputHint: 'Use #RGB or #RRGGBB, in either hex case. Only surrounding ASCII whitespace is trimmed. Up to 64 UTF-16 code units per color, including whitespace.' },
] as const satisfies readonly {
  id: string
  name: string
  glyph: string
  category: Category
  description: string
  action: string
  hasInput: boolean
  inputHint?: string
}[]

export const TOOLS = [...TEXT_TOOLS, ...FILE_TOOLS, ...IMAGE_TOOLS, ...CSV_TOOLS, ...TEXT_LAB_TOOLS, ...ARCHIVE_TOOLS, ...NATIVE_PDF_TOOLS] as const
export type TextTool = typeof TEXT_TOOLS[number]
export type TextToolId = TextTool['id']
export type Tool = typeof TOOLS[number]
export type ToolId = Tool['id']

export const TOOL_ICONS: Record<ToolId, IconName> = {
  json: 'data_object',
  'json-sort': 'data_object',
  'json-flatten': 'schema',
  'json-diff': 'difference',
  'json-tree': 'schema',
  'json-path': 'schema',
  xml: 'code',
  'json-string': 'code',
  'json-csv': 'table_view',
  base64: 'code',
  base32: 'code',
  rot13: 'text_fields',
  morse: 'code',
  hex: 'code',
  binary: 'code',
  decimal: 'code',
  octal: 'code',
  url: 'link',
  'url-parser': 'link',
  idn: 'http',
  'url-tracking': 'link',
  'query-string': 'link',
  'html-entities': 'code',
  'unicode-escapes': 'code',
  'code-points': 'text_fields',
  'unicode-normalization': 'text_fields',
  'sql-in': 'table_view',
  'sql-insert': 'table_view',
  'regex-escape': 'regular_expression',
  counts: 'calculate',
  case: 'text_fields',
  cleanup: 'text_fields',
  'whitespace-visualizer': 'text_fields',
  uuid: 'fingerprint',
  password: 'key',
  'random-string': 'casino',
  hmac: 'enhanced_encryption',
  hash: 'tag',
  timestamp: 'schedule',
  'date-difference': 'schedule',
  qr: 'qr_code',
  units: 'straighten',
  jwt: 'key',
  yaml: 'data_object',
  'number-base': 'calculate',
  ascii: 'text_fields',
  'mime-http': 'http',
  semver: 'tag',
  chmod: 'shield_lock',
  'ipv4-cidr': 'calculate',
  'contrast-checker': 'image',
  'file-inspector': 'description',
  'file-checksum': 'fingerprint',
  'image-resize': 'image',
  'image-convert': 'image',
  'image-compress': 'image',
  'image-crop': 'image',
  'image-rotate': 'image',
  csv: 'table_view',
  regex: 'regular_expression',
  diff: 'difference',
  'zip-create': 'folder_zip',
  'zip-extract': 'folder_zip',
  'pdf-merge': 'description',
  'pdf-extract': 'description',
  'pdf-reorder': 'description',
}

export const TOOL_FORMATS: Record<ToolId, readonly string[]> = {
  json: ['JSON'],
  'json-sort': ['JSON'],
  'json-flatten': ['JSON', 'JSON POINTER'],
  'json-diff': ['JSON'],
  'json-tree': ['JSON'],
  'json-path': ['JSON', 'JSONPATH SUBSET'],
  xml: ['XML 1.0'],
  'json-string': ['JSON STRING', 'TEXT'],
  'json-csv': ['JSON', 'CSV'],
  base64: ['BASE64', 'BASE64URL', 'UTF-8'],
  base32: ['BASE32', 'UTF-8'],
  rot13: ['TEXT', 'ROT13'],
  morse: ['TEXT', 'MORSE'],
  hex: ['HEX', 'UTF-8'],
  binary: ['BINARY', 'UTF-8'],
  decimal: ['DECIMAL BYTES', 'UTF-8'],
  octal: ['OCTAL', 'UTF-8'],
  url: ['URL'],
  'url-parser': ['HTTP(S)', 'JSON'],
  idn: ['IDN', 'PUNYCODE', 'JSON'],
  'url-tracking': ['HTTP(S)', 'JSON'],
  'query-string': ['QUERY', 'JSON'],
  'html-entities': ['HTML ENTITIES', 'TEXT'],
  'unicode-escapes': ['UTF-16', 'TEXT'],
  'code-points': ['UNICODE', 'JSON'],
  'unicode-normalization': ['NFC', 'NFD', 'NFKC', 'NFKD'],
  'sql-in': ['SQLITE', 'TEXT'],
  'sql-insert': ['SQLITE', 'CSV', 'TSV', 'JSON'],
  'regex-escape': ['REGEX', 'TEXT'],
  counts: ['TEXT'],
  case: ['TEXT'],
  cleanup: ['TEXT'],
  'whitespace-visualizer': ['TEXT', 'LF'],
  uuid: ['UUID v4', 'UUID v7'],
  password: ['TEXT'],
  'random-string': ['TEXT', 'UNICODE'],
  hmac: ['HMAC', 'SHA-256', 'SHA-384', 'SHA-512'],
  hash: ['SHA-256', 'SHA-384', 'SHA-512'],
  timestamp: ['UNIX', 'ISO 8601'],
  'date-difference': ['YYYY-MM-DD', 'CALENDAR DAYS'],
  qr: ['TEXT', 'PNG', 'SVG'],
  units: ['UNITS'],
  jwt: ['JWT', 'JSON'],
  yaml: ['YAML', 'JSON'],
  'number-base': ['BASE 2–36'],
  ascii: ['ASCII', 'TEXT'],
  'mime-http': ['MIME', 'HTTP', 'JSON'],
  semver: ['SEMVER 2.0', 'JSON'],
  chmod: ['OCTAL', 'SYMBOLIC', 'JSON'],
  'ipv4-cidr': ['IPv4', 'CIDR', 'JSON'],
  'contrast-checker': ['sRGB HEX', 'WCAG 2.2', 'JSON'],
  'file-inspector': ['BYTES', 'HEX'],
  'file-checksum': ['SHA-256', 'SHA-384', 'SHA-512'],
  'image-resize': ['PNG', 'JPEG', 'WebP'],
  'image-convert': ['PNG', 'JPEG', 'WebP'],
  'image-compress': ['PNG', 'JPEG', 'WebP'],
  'image-crop': ['PNG', 'JPEG', 'WebP'],
  'image-rotate': ['PNG', 'JPEG', 'WebP'],
  csv: ['CSV', 'TSV', 'JSON'],
  regex: ['REGEX', 'TEXT', 'JSON'],
  diff: ['TEXT', 'PATCH'],
  'zip-create': ['FILES', 'ZIP'],
  'zip-extract': ['ZIP', 'FILES'],
  'pdf-merge': ['PDF', 'SERVER'],
  'pdf-extract': ['PDF', 'SERVER'],
  'pdf-reorder': ['PDF', 'SERVER'],
}

export const FEATURED_TOOL_IDS: readonly ToolId[] = ['json', 'csv', 'diff']
export const QUICK_LAUNCH_TOOL_IDS: readonly ToolId[] = ['jwt', 'base64', 'regex', 'timestamp']

export const CATEGORY_FEATURED_TOOL_IDS: Record<Category, readonly ToolId[]> = {
  Data: ['json', 'csv', 'base64'],
  Text: ['diff', 'cleanup', 'regex'],
  Generators: ['uuid', 'password', 'qr'],
  Converters: ['units'],
  Time: ['timestamp', 'date-difference'],
  Files: ['file-inspector', 'file-checksum', 'zip-create'],
  Images: ['image-resize', 'image-convert', 'image-crop'],
  'Native PDF (server)': ['pdf-merge', 'pdf-extract', 'pdf-reorder'],
}

export function isToolId(value: unknown): value is ToolId {
  return typeof value === 'string' && TOOLS.some((tool) => tool.id === value)
}

export interface ToolSettings {
  json: { mode: JsonMode; indent: JsonIndent }
  'json-sort': Record<string, never>
  'json-flatten': { mode: JsonFlattenMode }
  'json-diff': Record<string, never>
  'json-tree': Record<string, never>
  'json-path': { query: string }
  xml: { mode: XmlMode; indent: XmlIndent }
  'json-string': { direction: Direction }
  'json-csv': { escapeFormulas: boolean }
  base64: { direction: Direction; variant: Base64Variant }
  base32: { direction: Direction }
  rot13: Record<string, never>
  morse: { direction: Direction }
  hex: { direction: Direction }
  binary: { direction: Direction }
  decimal: { direction: Direction }
  octal: { direction: Direction }
  url: { direction: Direction }
  'url-parser': Record<string, never>
  idn: Record<string, never>
  'url-tracking': Record<string, never>
  'query-string': { mode: QueryStringMode }
  'html-entities': { direction: Direction }
  'unicode-escapes': { direction: Direction }
  'code-points': Record<string, never>
  'unicode-normalization': { form: NormalizationForm }
  'sql-in': { mode: SqlInMode }
  'sql-insert': SqlInsertSettings
  'regex-escape': Record<string, never>
  counts: Record<string, never>
  case: { mode: CaseMode }
  cleanup: CleanupOptions
  'whitespace-visualizer': Record<string, never>
  uuid: { count: string; version: UuidVersion }
  password: { length: string; count: string; lowercase: boolean; uppercase: boolean; digits: boolean; symbols: boolean }
  'random-string': { preset: RandomStringPreset; alphabet: string; length: string; count: string }
  hmac: HmacOptions
  hash: { algorithm: ShaAlgorithm }
  timestamp: { source: TimestampSource }
  'date-difference': { endDate: string }
  qr: { dimension: QrDimension }
  units: { category: UnitCategory; from: string; to: string }
  jwt: Record<string, never>
  yaml: { direction: YamlDirection }
  'number-base': { from: string; to: string }
  ascii: Record<string, never>
  'mime-http': { mode: ReferenceMode }
  semver: { operation: SemverOperation }
  chmod: Record<string, never>
  'ipv4-cidr': Record<string, never>
  'contrast-checker': { background: string }
}

export const DEFAULT_SETTINGS: ToolSettings = {
  json: { mode: 'format', indent: '2' },
  'json-sort': {},
  'json-flatten': { mode: 'flatten' },
  'json-diff': {},
  'json-tree': {},
  'json-path': { query: '' },
  xml: { mode: 'format', indent: '2' },
  'json-string': { direction: 'encode' },
  'json-csv': { escapeFormulas: true },
  base64: { direction: 'encode', variant: 'standard' },
  base32: { direction: 'encode' },
  rot13: {},
  morse: { direction: 'encode' },
  hex: { direction: 'encode' },
  binary: { direction: 'encode' },
  decimal: { direction: 'encode' },
  octal: { direction: 'encode' },
  url: { direction: 'encode' },
  'url-parser': {},
  idn: {},
  'url-tracking': {},
  'query-string': { mode: 'parse' },
  'html-entities': { direction: 'encode' },
  'unicode-escapes': { direction: 'encode' },
  'code-points': {},
  'unicode-normalization': { form: 'NFC' },
  'sql-in': { mode: 'text' },
  'sql-insert': { format: 'csv', tableName: 'data' },
  'regex-escape': {},
  counts: {},
  case: { mode: 'lower' },
  cleanup: { trimLines: true, collapseSpaces: false, removeBlankLines: false, deduplicate: false, sort: 'none' },
  'whitespace-visualizer': {},
  uuid: { count: '5', version: 'v4' },
  password: { length: '20', count: '1', lowercase: true, uppercase: true, digits: true, symbols: true },
  'random-string': { preset: 'url-safe', alphabet: 'abcdefghijklmnopqrstuvwxyz0123456789', length: '21', count: '1' },
  hmac: { algorithm: 'SHA-256', key: '', keyEncoding: 'utf8' },
  hash: { algorithm: 'SHA-256' },
  timestamp: { source: 'seconds' },
  'date-difference': { endDate: '' },
  qr: { dimension: 512 },
  units: { category: 'length', ...defaultUnitPair('length') },
  jwt: {},
  yaml: { direction: 'yaml-to-json' },
  'number-base': { from: '10', to: '16' },
  ascii: {},
  'mime-http': { mode: 'extension' },
  semver: { operation: 'parse' },
  chmod: {},
  'ipv4-cidr': {},
  'contrast-checker': { background: '' },
}

export interface ToolResult {
  text: string
  message: string
  metrics?: { label: string; value: number }[]
  qr?: QrCode
  jsonTree?: JsonNode
  jsonPath?: JsonPathReport
  contrast?: ContrastReport
  whitespace?: WhitespaceInspection
  download?: { extension: 'json' | 'yaml'; mimeType: 'application/json' | 'application/yaml' }
    | { extension: 'csv'; mimeType: 'text/csv' }
    | { extension: 'sql'; mimeType: 'application/sql' }
    | { extension: 'xml'; mimeType: 'application/xml' }
    | { extension: 'txt'; mimeType: 'text/plain' }
}

export const INPUT_LIMIT = 2_000_000

export async function runTool(id: TextToolId, input: string, settings: ToolSettings): Promise<ToolResult> {
  if (input.length > INPUT_LIMIT) {
    throw new Error('This workspace accepts at most 2,000,000 UTF-16 code units per run. Use a smaller input.')
  }
  switch (id) {
    case 'json':
      return { text: transformJson(input, settings.json.mode, settings.json.indent), message: 'Valid JSON. Number spelling, string escapes, and duplicate keys are preserved.' }
    case 'json-sort': {
      const { sortJsonKeys } = await import('./json-sort')
      return {
        text: sortJsonKeys(input),
        message: 'Sorted decoded object keys at every depth by UTF-16 code-unit order. Array order, number spelling, and string escapes are preserved; duplicate decoded keys are rejected.',
        download: { extension: 'json', mimeType: 'application/json' },
      }
    }
    case 'json-flatten': {
      const { transformJsonFlatten } = await import('./json-flatten')
      return {
        text: transformJsonFlatten(input, settings['json-flatten'].mode),
        message: 'Typed RFC 6901 node records use depth-first parent-before-child order, including root and empty containers. Primitive tokens and object/array order are preserved; whitespace and object-key escape spelling are not.',
        download: { extension: 'json', mimeType: 'application/json' },
      }
    }
    case 'json-diff': {
      const { diffJson } = await import('./json-diff')
      return {
        text: diffJson(input),
        message: 'Compared exact decimal values, decoded strings, and ordered array indices; ignored object-key order. JSON Pointer changes include lossless beforeJson/afterJson strings. Complete report only, with no move inference.',
        download: { extension: 'json', mimeType: 'application/json' },
      }
    }
    case 'json-tree': {
      const { inspectJsonTree } = await import('./json-tree')
      const tree = inspectJsonTree(input)
      return {
        text: input,
        jsonTree: tree.root,
        metrics: [{ label: 'Value nodes', value: tree.nodes }, { label: 'Container levels', value: tree.containerDepth }],
        message: 'Expand or collapse objects and arrays with the native disclosure controls. Values are inert text. Copy/download keep the complete original JSON; expand Original JSON for manual selection.',
        download: { extension: 'json', mimeType: 'application/json' },
      }
    }
    case 'json-path': {
      const { queryJsonPath } = await import('./json-path')
      const { text, report } = queryJsonPath(input, settings['json-path'].query)
      return {
        text,
        jsonPath: report,
        metrics: [{ label: 'Matches', value: report.matchCount }],
        message: `${report.matchCount ? 'Complete match report.' : 'No matches.'} Each match has an RFC 6901 path ("" is root), a kind, and a complete JSON snapshot string in json. Number/string tokens and source order stay exact; whitespace is reformatted. Missing paths, out-of-range indices, and type mismatches select nothing; null is a match. Copy/download includes the full report.`,
        download: { extension: 'json', mimeType: 'application/json' },
      }
    }
    case 'xml': {
      const { transformXml } = await import('./xml')
      const result = transformXml(input, settings.xml.mode, settings.xml.indent)
      return {
        text: result.text,
        message: settings.xml.mode === 'validate'
          ? 'Well-formed XML 1.0; original text unchanged. UTF-8 declaration only. No DTD, custom entity expansion, schema validation, XInclude, or external resource processing.'
          : `${result.changed ? 'Structural whitespace changed' : 'No structural whitespace changes'}. Only element-only parents are indented with LF. Mixed content, CDATA, and xml:space-preserve or unrecognized xml:space subtrees remain unchanged. Markup spelling is preserved; this is not byte-lossless formatting. No external resources are processed.`,
        metrics: [
          { label: 'Nodes + attributes', value: result.nodeCount },
          { label: 'Max depth', value: result.maxDepth },
          { label: 'Input UTF-16 units', value: input.length },
          { label: 'Output UTF-16 units', value: result.text.length },
        ],
        download: { extension: 'xml', mimeType: 'application/xml' },
      }
    }
    case 'json-string': {
      const encode = settings['json-string'].direction === 'encode'
      return {
        text: transformJsonString(input, settings['json-string'].direction),
        message: encode ? 'Encoded the complete text as a JSON string literal, including quotes.' : 'Decoded a JSON string literal without changing its text.',
        download: encode ? { extension: 'json', mimeType: 'application/json' } : undefined,
      }
    }
    case 'json-csv': {
      const { convertJsonToCsv } = await import('./json-csv')
      const result = await convertJsonToCsv(input, settings['json-csv'].escapeFormulas)
      return {
        text: result.text,
        message: `Complete CSV with CRLF record endings. Missing, null, and empty-string cells all become empty CSV fields; scalar types are not retained. ${settings['json-csv'].escapeFormulas ? 'Formula prefixing is on: an apostrophe changes headers and cells beginning with =, +, -, @, tab, or CR. This is not complete spreadsheet protection.' : 'Formula prefixing is off: raw values may execute as spreadsheet formulas. Open only data you trust.'}`,
        metrics: [{ label: 'Rows', value: result.rowCount }, { label: 'Columns', value: result.columnCount }],
        download: { extension: 'csv', mimeType: 'text/csv' },
      }
    }
    case 'base64': {
      const encode = settings.base64.direction === 'encode'
      if (settings.base64.variant === 'url') {
        return {
          text: encode ? encodeBase64Url(input) : decodeBase64Url(input),
          message: encode ? 'Encoded UTF-8 text as unpadded Base64URL.' : 'Decoded Base64URL as strict UTF-8 text, preserving a leading BOM.',
        }
      }
      return { text: encode ? encodeBase64(input) : decodeBase64(input), message: encode ? 'Encoded UTF-8 text as standard Base64.' : 'Decoded standard Base64 as UTF-8 text.' }
    }
    case 'base32': {
      const { encodeBase32, decodeBase32 } = await import('./base32')
      return {
        text: settings.base32.direction === 'encode' ? encodeBase32(input) : decodeBase32(input),
        message: settings.base32.direction === 'encode' ? 'Encoded UTF-8 text as uppercase padded RFC 4648 Base32.' : 'Decoded Base32 as strict UTF-8 text, preserving a leading BOM.',
      }
    }
    case 'rot13': {
      const { rot13 } = await import('./rot13')
      return { text: rot13(input), message: 'Rotated ASCII letters only; other Unicode is unchanged. Apply ROT13 again to restore the text.' }
    }
    case 'morse': {
      const { encodeMorse, decodeMorse } = await import('./morse')
      const encode = settings.morse.direction === 'encode'
      return {
        text: encode ? encodeMorse(input) : decodeMorse(input),
        message: encode
          ? 'Encoded International Morse with spaces between letters and " / " between words. Lossy: ASCII letters become uppercase on decode; ASCII whitespace trims/collapses to single word boundaries.'
          : 'Decoded International Morse to uppercase text with single spaces between words. Original letter case and spacing cannot be recovered; unsupported codes and invalid word boundaries fail.',
      }
    }
    case 'hex':
      return { text: settings.hex.direction === 'encode' ? encodeHex(input) : decodeHex(input), message: settings.hex.direction === 'encode' ? 'Encoded UTF-8 text as lowercase hex byte pairs without separators.' : 'Decoded hex bytes as strict UTF-8 text, preserving a leading BOM.' }
    case 'binary': {
      const { encodeBinary, decodeBinary } = await import('./binary')
      const encode = settings.binary.direction === 'encode'
      return {
        text: encode ? encodeBinary(input) : decodeBinary(input),
        message: encode ? 'Encoded UTF-8 bytes as eight binary digits per byte, separated by spaces.' : 'Decoded binary bytes as strict UTF-8 text, preserving a leading BOM.',
      }
    }
    case 'decimal': {
      const { encodeDecimal, decodeDecimal } = await import('./decimal')
      const encode = settings.decimal.direction === 'encode'
      return {
        text: encode ? encodeDecimal(input) : decodeDecimal(input),
        message: encode ? 'Encoded UTF-8 bytes as decimal integers separated by spaces.' : 'Decoded decimal bytes as strict UTF-8 text, preserving a leading BOM.',
      }
    }
    case 'octal': {
      const { encodeOctal, decodeOctal } = await import('./octal')
      const encode = settings.octal.direction === 'encode'
      return {
        text: encode ? encodeOctal(input) : decodeOctal(input),
        message: encode ? 'Encoded UTF-8 bytes as three octal digits per byte, separated by spaces.' : 'Decoded octal bytes as strict UTF-8 text, preserving a leading BOM.',
      }
    }
    case 'url':
      return { text: transformUrl(input, settings.url.direction), message: 'Converted one URL component. A "+" remains a "+" when decoding.' }
    case 'url-parser':
      return {
        text: parseUrl(input),
        message: 'Parsed with WHATWG URL normalization. Default ports are omitted; credentials remain visible. The URL was not opened or fetched.',
        download: { extension: 'json', mimeType: 'application/json' },
      }
    case 'idn': {
      const { inspectIdn } = await import('./idn')
      return {
        text: inspectIdn(input),
        message: 'Browser WHATWG/IDNA ASCII hostname and round-trip-verified Unicode A-label decoding. Normalization can change spelling; compare the input and both outputs. Unicode display is not a safety verdict. No DNS or network requests.',
        download: { extension: 'json', mimeType: 'application/json' },
      }
    }
    case 'url-tracking': {
      const { cleanUrlTracking } = await import('./url-tracking')
      return {
        text: cleanUrlTracking(input),
        message: 'Cleaned URL and removed entries keep unrelated URL spelling intact. Removing parameters can invalidate signatures. The URL was not opened or fetched.',
        download: { extension: 'json', mimeType: 'application/json' },
      }
    }
    case 'query-string': {
      const parse = settings['query-string'].mode === 'parse'
      return {
        text: convertQueryString(input, settings['query-string'].mode),
        message: parse
          ? 'Parsed ordered string pairs. Empty segments are skipped; "+" is a space and "#" stays literal.'
          : 'Built URL form query text without a leading "?". Order and repeated keys are preserved.',
        download: parse ? { extension: 'json', mimeType: 'application/json' } : undefined,
      }
    }
    case 'html-entities':
      return {
        text: transformHtmlEntities(input, settings['html-entities'].direction),
        message: settings['html-entities'].direction === 'encode'
          ? 'Escaped ampersands, angle brackets, and both quotes. Other Unicode is unchanged; existing references are encoded again.'
          : 'Decoded one pass using HTML5 text-context rules. Markup remains plain text; Jellybox does not render or fetch it.',
      }
    case 'unicode-escapes': {
      const { transformUnicodeEscapes } = await import('./unicode-escapes')
      return {
        text: transformUnicodeEscapes(input, settings['unicode-escapes'].direction),
        message: settings['unicode-escapes'].direction === 'encode'
          ? 'Encoded each UTF-16 code unit as a lowercase \\uXXXX escape, without quotes. Supplementary characters use paired surrogate escapes.'
          : 'Decoded consecutive \\uXXXX escapes once. Unicode spelling, whitespace, and valid surrogate pairs are preserved.',
      }
    }
    case 'code-points': {
      const { inspectCodePoints } = await import('./code-points')
      const result = inspectCodePoints(input)
      return {
        text: result.text,
        message: 'One entry per Unicode code point, with zero-based code-point and UTF-16 code-unit indices. Combining characters and variation selectors stay separate; no normalization or name/category lookup.',
        metrics: [
          { label: 'Code points', value: result.codePointCount },
          { label: 'UTF-16 code units', value: result.utf16CodeUnitCount },
          { label: 'UTF-8 bytes', value: result.utf8ByteCount },
        ],
        download: { extension: 'json', mimeType: 'application/json' },
      }
    }
    case 'sql-in': {
      const { generateSqlIn } = await import('./sql-in')
      return {
        text: generateSqlIn(input, settings['sql-in'].mode),
        message: 'SQLite IN (...) fragment only. Not parameterized SQL; not safe for column or table identifiers. Supply the column expression elsewhere. SQLite may use REAL and lose precision for large numeric literals; choose text mode for IDs. No SQL execution.',
      }
    }
    case 'unicode-normalization': {
      const { normalizeUnicode } = await import('./unicode-normalization')
      const form = settings['unicode-normalization'].form
      const result = normalizeUnicode(input, form)
      return {
        text: result.text,
        message: `${result.changed ? 'Changed' : 'Unchanged'} by ${form} normalization. Counts use Unicode code points, not visual graphemes.${form === 'NFKC' || form === 'NFKD' ? ' Compatibility normalization can change meaning and remove distinctions such as ligatures and fullwidth forms.' : ''}`,
        metrics: [
          { label: 'Input code points', value: result.inputCodePointCount },
          { label: 'Output code points', value: result.outputCodePointCount },
          { label: 'Input UTF-16 units', value: input.length },
          { label: 'Output UTF-16 units', value: result.text.length },
        ],
      }
    }
    case 'sql-insert': {
      const { generateSqlInsert } = await import('./sql-insert')
      const result = generateSqlInsert(input, settings['sql-insert'])
      return {
        text: result.text,
        message: 'Complete SQLite INSERT statement. CSV/TSV cells stay text; JSON integers keep their spelling, booleans become 1/0, and null/missing become NULL. No CSV formula prefixing. Not parameterized SQL; use database parameters for application queries. No SQL execution or database connection.',
        metrics: [{ label: 'Rows', value: result.rowCount }, { label: 'Columns', value: result.columnCount }],
        download: { extension: 'sql', mimeType: 'application/sql' },
      }
    }
    case 'regex-escape': {
      const { escapeRegexLiteral } = await import('./regex-escape')
      return {
        text: escapeRegexLiteral(input),
        message: 'Escaped as an ECMAScript literal pattern fragment using local RegExp.escape semantics. No delimiters or flags added; no regex was compiled or executed. Lone surrogates use lossless \\uXXXX escapes.',
      }
    }
    case 'counts': {
      const counts = countText(input)
      const metrics = [
        { label: 'Words', value: counts.words },
        { label: 'Characters', value: counts.characters },
        { label: 'UTF-8 bytes', value: counts.bytes },
        { label: 'Lines', value: counts.lines },
      ]
      return { text: metrics.map(({ label, value }) => `${label}: ${value}`).join('\n'), message: 'Characters are Unicode code points; words are whitespace-separated groups.', metrics }
    }
    case 'case':
      return { text: convertCase(input, settings.case.mode), message: 'Converted text. Identifier modes split punctuation and camel-case boundaries.' }
    case 'cleanup':
      return { text: cleanupText(input, settings.cleanup), message: 'Applied only your selected cleanup steps; line endings use LF.' }
    case 'whitespace-visualizer': {
      const { inspectWhitespace } = await import('./whitespace-visualizer')
      const whitespace = inspectWhitespace(input)
      return {
        text: whitespace.source,
        whitespace,
        metrics: [
          { label: 'U+0020 spaces', value: whitespace.spaces },
          { label: 'Tabs', value: whitespace.tabs },
          { label: 'LF-delimited lines', value: whitespace.lines.length },
          { label: 'Trailing SP / TAB', value: whitespace.trailing },
        ],
        message: 'Copy source / Download source exports the complete LF-normalized source snapshot, without markers, line numbers, or counts. Download uses UTF-8 without an added BOM. Clipboard and operating-system paste destinations may change line endings. This editor cannot identify original file endings or bytes.',
        download: { extension: 'txt', mimeType: 'text/plain' },
      }
    }
    case 'uuid': {
      const count = boundedInteger(settings.uuid.count, 'UUID quantity', 1, 1000)
      if (settings.uuid.version === 'v4') {
        return { text: generateUuids(count).join('\n'), message: 'Generated UUID v4 values with cryptographic randomness.' }
      }
      if (settings.uuid.version !== 'v7') throw new Error('Choose UUID version 4 or 7.')
      const { generateUuidsV7 } = await import('./uuid-v7')
      return {
        text: generateUuidsV7(count).join('\n'),
        message: 'Generated RFC 9562 UUIDv7 values with a 48-bit Unix millisecond creation timestamp and 74 random bits. Random order within a millisecond; no monotonicity guarantee. UUIDs are not authentication tokens.',
      }
    }
    case 'password':
      return {
        text: generatePasswords({
          ...settings.password,
          length: boundedInteger(settings.password.length, 'Password length', 1, 1024),
          count: boundedInteger(settings.password.count, 'Password quantity', 1, 100),
        }).join('\n'),
        message: 'Each password includes every selected group. Jellybox does not save generated passwords.',
      }
    case 'random-string': {
      const { generateRandomStrings, URL_SAFE_ALPHABET } = await import('./random-string')
      const options = settings['random-string']
      if (options.preset !== 'url-safe' && options.preset !== 'custom') {
        throw new Error('Choose the URL-safe preset or a custom alphabet.')
      }
      return {
        text: generateRandomStrings({
          alphabet: options.preset === 'url-safe' ? URL_SAFE_ALPHABET : options.alphabet,
          length: boundedInteger(options.length, 'String length', 1, 1024),
          count: boundedInteger(options.count, 'String quantity', 1, 100),
        }).join('\n'),
        message: 'Generated with browser cryptography and unbiased sampling. Length counts Unicode code points; strings use LF separators and may repeat. No uniqueness guarantee.',
      }
    }
    case 'hmac': {
      const { generateHmac } = await import('./hmac')
      return {
        text: await generateHmac(input, settings.hmac),
        message: `${settings.hmac.algorithm} HMAC of UTF-8 text, including spaces and line endings. Complete lowercase hex; generation only, no verification.`,
      }
    }
    case 'hash':
      return { text: await hashText(input, settings.hash.algorithm), message: `${settings.hash.algorithm} digest of UTF-8 text, including any spaces or line endings.` }
    case 'timestamp': {
      const result = convertTimestamp(input, settings.timestamp.source)
      return { text: `ISO (UTC): ${result.iso}\nUnix seconds: ${result.seconds}\nUnix milliseconds: ${result.milliseconds}`, message: 'Timezone offsets are converted to UTC. Fractional seconds preserve milliseconds.' }
    }
    case 'date-difference': {
      const { calendarDayDifference } = await import('./date-difference')
      const endDate = settings['date-difference'].endDate
      const days = calendarDayDifference(input, endDate)
      return {
        text: `Start date: ${input}\nEnd date: ${endDate}\nCalendar days (end - start): ${days > 0 ? '+' : ''}${days}`,
        message: 'Proleptic Gregorian calendar, years 0000-9999 (0000 is 1 BCE). Signed end minus start: same date = 0, next date = +1. No time zones, daylight-saving arithmetic, business-day filtering, or inclusive-both-endpoints counting. Copy/download keeps this complete plain-text report.',
      }
    }
    case 'qr':
      return { text: '', qr: generateQr(input, settings.qr.dimension), message: 'Encoded the complete payload with medium error correction and a white quiet zone. URLs are not opened or fetched.' }
    case 'units':
      return { text: convertUnits(input, settings.units.category, settings.units.from, settings.units.to), message: UNIT_CONVERSION_NOTE }
    case 'jwt': {
      const { header, claims, warning } = decodeJwt(input)
      return {
        text: `{\n  "unverified": true,\n  "header": ${header.replaceAll('\n', '\n  ')},\n  "claims": ${claims.replaceAll('\n', '\n  ')}\n}`,
        message: warning,
        download: { extension: 'json', mimeType: 'application/json' },
      }
    }
    case 'yaml': {
      const toJson = settings.yaml.direction === 'yaml-to-json'
      return {
        text: convertYaml(input, settings.yaml.direction),
        message: 'Converted JSON-compatible data. Formatting and comments are not preserved. Aliases, tags, duplicate/non-string keys, and lossy numbers are rejected.',
        download: { extension: toJson ? 'json' : 'yaml', mimeType: toJson ? 'application/json' : 'application/yaml' },
      }
    }
    case 'number-base': {
      const source = boundedInteger(settings['number-base'].from, 'Source base', 2, 36)
      const target = boundedInteger(settings['number-base'].to, 'Target base', 2, 36)
      return {
        text: convertNumberBase(input, source, target),
        message: `Converted exactly from base ${source} to base ${target} using BigInt. Lowercase digits; leading zeros and a plus sign are removed; negative zero becomes 0.`,
      }
    }
    case 'ascii': {
      const { asciiReference } = await import('./ascii')
      return { text: asciiReference(input), message: 'ASCII covers codes 0-127. Control characters use symbolic names; printable characters use JSON string notation. Each ASCII code occupies one UTF-8 byte.' }
    }
    case 'mime-http': {
      const { mimeHttpReference } = await import('./mime-http')
      return {
        text: mimeHttpReference(input, settings['mime-http'].mode),
        message: 'Bundled common entries only, dated 2026-12-03; not a complete registry. Extensions are associations, not proof of file content. No network lookup or file detection.',
        download: { extension: 'json', mimeType: 'application/json' },
      }
    }
    case 'semver': {
      const { calculateSemver } = await import('./semver')
      return {
        text: calculateSemver(input, settings.semver.operation),
        message: 'Strict SemVer 2.0.0. Numeric components remain exact strings; comparison ignores build metadata. Increments add one to the selected component, reset lower components, and discard prerelease/build metadata.',
        download: { extension: 'json', mimeType: 'application/json' },
      }
    }
    case 'chmod': {
      const { calculateChmod } = await import('./chmod')
      return {
        text: calculateChmod(input),
        message: 'Canonical four-digit octal and nine permission characters. Lowercase s/t includes execute; uppercase S/T leaves execute off. This is a bit calculator, not a filesystem operation or effective-access check.',
        download: { extension: 'json', mimeType: 'application/json' },
      }
    }
    case 'ipv4-cidr': {
      const { calculateIpv4Cidr } = await import('./ipv4-cidr')
      return {
        text: calculateIpv4Cidr(input),
        message: 'normalizedCidr clears host bits; hostBitsSet reports that change. /31 counts both RFC 3021 endpoints; /32 counts one host. broadcast is null for /31 and /32. Counts include special-purpose addresses, not a guarantee of availability or routability.',
        download: { extension: 'json', mimeType: 'application/json' },
      }
    }
    case 'contrast-checker': {
      const { checkContrast } = await import('./contrast-checker')
      const contrast = checkContrast(input, settings['contrast-checker'].background)
      return {
        text: JSON.stringify(contrast, null, 2),
        contrast,
        message: 'Pass/fail uses the unrounded ratio, not the two-decimal display. Large text: at least 18 pt (24 CSS px), or 14 pt bold (18 2/3 CSS px). This checks one opaque text/background pair, not page accessibility, non-text contrast, or WCAG conformance. Copy/download includes the complete JSON report.',
        download: { extension: 'json', mimeType: 'application/json' },
      }
    }
  }
}

export function toolExample(id: TextToolId, settings: ToolSettings): string {
  switch (id) {
    case 'json': return `{"project":"Jellybox","local":true,"tools":${TOOLS.length}}`
    case 'json-sort': return '{"z":1e400,"nested":{"b":9007199254740993,"a":"\\u0061"},"a":[3,2,1]}'
    case 'json-flatten': return settings['json-flatten'].mode === 'flatten'
      ? '{"a/b":[9007199254740993,{}],"empty":{}}'
      : '[{"path":"","kind":"object"},{"path":"/a~1b","kind":"array"},{"path":"/a~1b/0","kind":"primitive","json":"9007199254740993"},{"path":"/a~1b/1","kind":"object"},{"path":"/empty","kind":"object"}]'
    case 'json-diff': return '{"left":{"id":9007199254740993,"items":[1,2],"old":true},"right":{"items":[1.0,3],"id":9007199254740994,"new":null}}'
    case 'json-tree': return '{"project":"Jellybox","nested":{"items":[9007199254740993,1e400,-0],"empty":{}}}'
    case 'json-path': return '{"items":[{"value":9007199254740993},{"value":1e400},{"value":-0},{"value":null},{"other":true}]}'
    case 'xml': return `<?xml version="1.0" encoding="UTF-8"?>\n<tools xmlns="urn:jellybox"><tool name='XML'>Local only</tool><!--keep this--><raw><![CDATA[<markup/>]]></raw></tools>`
    case 'json-string': {
      const text = 'Hello, "Jellybox"!\nC:\\tools\\example'
      return settings['json-string'].direction === 'encode' ? text : JSON.stringify(text)
    }
    case 'json-csv': return '[{"name":"Jellybox","local":true,"count":41,"note":null},{"name":"Tea, \\"quoted\\"","count":42,"extra":"=1+1"}]'
    case 'base64':
      if (settings.base64.variant === 'url') return settings.base64.direction === 'encode' ? 'caf\u00e9 \u{1f34a}' : 'Y2Fmw6kg8J-Nig'
      return settings.base64.direction === 'encode' ? 'Hello, Jellybox!' : 'SGVsbG8sIEplbGx5Ym94IQ=='
    case 'base32': return settings.base32.direction === 'encode' ? 'foobar' : 'MZXW6YTBOI======'
    case 'rot13': return 'Hello, Jellybox!'
    case 'morse': return settings.morse.direction === 'encode' ? 'Hello, Jellybox.' : '.... . .-.. .-.. --- --..-- / .--- . .-.. .-.. -.-- -... --- -..- .-.-.-'
    case 'hex': return settings.hex.direction === 'encode' ? 'caf\u00e9 \u{1f34a}' : '636166c3a920f09f8d8a'
    case 'binary': return settings.binary.direction === 'encode' ? 'caf\u00e9 \u{1f34a}' : '01100011 01100001 01100110 11000011 10101001 00100000 11110000 10011111 10001101 10001010'
    case 'decimal': return settings.decimal.direction === 'encode' ? 'caf\u00e9 \u{1f34a}' : '99 97 102 195 169 32 240 159 141 138'
    case 'octal': return settings.octal.direction === 'encode' ? 'caf\u00e9 \u{1f34a}' : '143 141 146 303 251 040 360 237 215 212'
    case 'url': return settings.url.direction === 'encode' ? 'tea & coffee / together' : 'tea%20%26%20coffee%20%2F%20together'
    case 'url-parser': return 'https://example.com:443/a/../tools?tag=data&tag=url&query=tea+time#details'
    case 'idn': return 'B\u00dcCHER\u3002example.'
    case 'url-tracking': return 'https://example.com/tools?tag=tea+time&utm_source=newsletter&tag=local%20tools&fbclid=example#details'
    case 'query-string': return settings['query-string'].mode === 'parse' ? '?tag=tea+%26+coffee&tag=Jellybox&empty=' : '[["tag","tea & coffee"],["tag","Jellybox"],["empty",""]]'
    case 'html-entities': return settings['html-entities'].direction === 'encode'
      ? `<strong title="Jellybox's tools">Tea & coffee</strong>`
      : '&lt;strong&gt;Tea &amp; coffee&lt;/strong&gt; &copy; &#x1F34A;'
    case 'unicode-escapes': return settings['unicode-escapes'].direction === 'encode'
      ? 'caf\u00e9 \u{1f34a}'
      : '\\u0063\\u0061\\u0066\\u00e9\\u0020\\ud83c\\udf4a'
    case 'code-points': return 'A\u{1f34a}e\u0301\u2764\ufe0f'
    case 'unicode-normalization': return 'Cafe\u0301 \ufb03 \uff21 \u{1f34a}'
    case 'sql-in': return settings['sql-in'].mode === 'text' ? "O'Reilly\n tea & coffee \n\n9007199254740993" : '9007199254740993\n-42\n+.50\n0.125'
    case 'sql-insert':
      if (settings['sql-insert'].format === 'json') return '[{"name":"O\'Reilly","active":true,"note":null},{"name":"caf\u00e9 \u{1f34a}","active":false,"id":"900719925474099312345"}]'
      if (settings['sql-insert'].format === 'tsv') return 'name\tactive\tnote\n"O\'Reilly"\ttrue\t=1+1\n"caf\u00e9 \u{1f34a}"\tfalse\t"line 1\nline 2"'
      return 'name,active,note\n"O\'Reilly",true,=1+1\n"caf\u00e9 \u{1f34a}",false,"line 1\nline 2"'
    case 'regex-escape': return '1 + (caf\u00e9) / [a-z]\n\u{1f34a}'
    case 'counts': return 'Hello, Jellybox!\nA small toolbox.'
    case 'case': return 'make UsefulThings'
    case 'cleanup': return '  pear  \r\napple\r\n\r\npear\r\n  two   words  '
    case 'whitespace-visualizer': return 'one two  \n\tindented\t\n\nSP TAB LF EOF\nlast line'
    case 'hmac': return 'what do ya want for nothing?'
    case 'hash': return 'Hello, Jellybox!'
    case 'timestamp': return settings.timestamp.source === 'iso' ? '2026-01-01T00:00:00Z' : settings.timestamp.source === 'seconds' ? '1767225600' : '1767225600000'
    case 'date-difference': return '2026-03-07'
    case 'qr': return 'https://example.com/'
    case 'units': return '1'
    case 'jwt': return 'eyJhbGciOiJub25lIiwidHlwIjoiSldUIn0.eyJzdWIiOiJleGFtcGxlIiwibmFtZSI6IkplbGx5Ym94In0.'
    case 'yaml': return settings.yaml.direction === 'yaml-to-json' ? 'project: Jellybox\nlocal: true\ntools:\n  - YAML\n  - JSON\n' : '{"project":"Jellybox","local":true,"tools":["YAML","JSON"]}'
    case 'number-base': return '-1010'
    case 'ascii': return '65'
    case 'mime-http':
      switch (settings['mime-http'].mode) {
        case 'mime': return 'application/json'
        case 'extension': return '.xml'
        case 'status': return '404'
        case 'method': return 'GET'
      }
    case 'semver': return settings.semver.operation === 'compare' ? '1.0.0-rc.1\n1.0.0' : '1.2.3-rc.1+build.007'
    case 'chmod': return '4755'
    case 'ipv4-cidr': return '192.0.2.129/24'
    case 'contrast-checker': return '#000000'
    case 'uuid':
    case 'random-string':
    case 'password': return ''
  }
}
