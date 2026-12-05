import { SHA_ALGORITHMS } from '../tools/generate'
import { QR_DIMENSIONS } from '../tools/qr'
import { defaultUnitPair, getUnits, UNIT_CATEGORIES } from '../tools/units'
import type { TextToolId, ToolSettings } from '../tools/catalog'
import type { CaseMode, CleanupOptions } from '../tools/text'
import type { ReactNode } from 'react'
import { TEXT_TOOLS } from '../tools/catalog'
import { ToolNotes } from './ToolNotes'

const CONTROL_SUMMARIES: Record<TextToolId, string> = {
  json: 'Choose format, minify, or validate. Keep large numbers and duplicate keys intact.',
  'json-sort': 'Sort keys at every depth. Keep array order and original values.',
  'json-flatten': 'Use typed JSON Pointer records to flatten or rebuild JSON. Include parent containers before their children.',
  'json-diff': 'Enter {"left": JSON, "right": JSON}. Compare values without treating object-key order as a change.',
  'json-tree': 'Expand objects and arrays to inspect values. Copy or download the original JSON.',
  'json-path': 'Enter JSON and a query using properties, array indices, or child wildcards. Missing paths return no matches.',
  'json-string': 'Encode text with surrounding quotes. To decode, enter one JSON string literal.',
  'json-csv': 'Enter an array of flat objects. Quote decimals and large IDs. Formula prefixing changes values and does not guarantee spreadsheet safety.',
  xml: 'Format or validate XML 1.0. Formatting changes structural whitespace; choose Validate only to keep the original text.',
  base64: 'Choose the Base64 alphabet and encode or decode UTF-8 text.',
  base32: 'Encode UTF-8 text as Base32. To decode, include the correct padding.',
  rot13: 'Apply ROT13 twice to restore your text. Use it for obfuscation, not encryption.',
  morse: 'Encode or decode Morse text. Encoding changes letter case and spacing.',
  hex: 'Encode UTF-8 bytes as hex. To decode, enter complete byte pairs.',
  binary: 'Use eight binary digits per UTF-8 byte. Separate complete bytes with whitespace or enter them together.',
  decimal: 'Enter decimal byte values from 0 to 255, separated by whitespace.',
  octal: 'Enter octal byte values from 000 to 377, separated by whitespace.',
  url: 'Encode or decode one URL component. A plus sign stays a plus sign.',
  'url-parser': 'Enter an absolute HTTP or HTTPS URL. Credentials appear in the result; Jellybox does not open the URL.',
  idn: 'Enter a hostname, not a URL. Unicode display does not prove a domain is safe.',
  'url-tracking': 'Remove known tracking parameters from an HTTP or HTTPS URL. This can invalidate signed URLs.',
  'query-string': 'Parse query text or build it from [key, value] string pairs. Keep repeated keys and their order.',
  'html-entities': 'Encode or decode HTML entities in one pass. Treat the result as plain text.',
  'unicode-escapes': 'Use consecutive \\uXXXX escapes without quotes. Pair surrogates for supplementary characters.',
  'whitespace-visualizer': 'Inspect spaces, tabs, and line endings. Browser text input normalizes CRLF and CR to LF.',
  'code-points': 'Inspect code points with zero-based indices. Combining characters remain separate.',
  'unicode-normalization': 'Choose a Unicode normalization form. Compatibility forms can change meaning.',
  'sql-in': 'Enter one value per line. Use text mode for large IDs; use database parameters in application queries.',
  'sql-insert': 'Choose your input format and a SQLite table name. Quote decimals and large IDs in JSON. Use database parameters in application queries.',
  'regex-escape': 'Escape a literal regex pattern fragment. Add delimiters and flags in your code.',
  counts: 'Count words separated by whitespace. Each character is one Unicode code point.',
  case: 'Choose a case style. Path case produces text, not a filesystem-safe path.',
  cleanup: 'Apply the selected steps in order, then sort. Comparisons are case-sensitive.',
  uuid: 'Choose UUIDv4 for random values or UUIDv7 for timestamp-based values. UUIDs are not authentication tokens.',
  password: 'Choose the length and character groups. Each password includes every selected group.',
  'random-string': 'Choose an alphabet and length in Unicode code points. Generated strings may repeat.',
  hmac: 'Enter a secret key in the selected encoding. The key clears when you switch tools. Do not use the public example key for secrets.',
  hash: 'Choose a SHA algorithm to hash UTF-8 text. Hashing is not encryption or password storage.',
  timestamp: 'Choose the input format. Include seconds and a timezone in ISO timestamps.',
  'date-difference': 'Enter two YYYY-MM-DD dates. The result is end date minus start date in calendar days.',
  qr: 'Encode text or a URL as a QR code. Choose the PNG or SVG export size.',
  units: 'Choose the source and target units. Results are approximate; KB and KiB use different byte counts.',
  jwt: 'Inspect unverified JWT data. Jellybox does not verify signatures or authorization.',
  yaml: 'Convert JSON-compatible YAML or JSON. You lose comments and formatting.',
  'number-base': 'Choose bases from 2 to 36. Enter an integer without a base prefix.',
  ascii: 'Enter a decimal ASCII code from 0 to 127. Leave the input empty for the full table.',
  'mime-http': 'Search the bundled reference or leave the input empty for its table. File extensions do not prove file content.',
  semver: 'Enter strict SemVer versions. Compare two lines or increment a version; increments drop prerelease and build metadata.',
  chmod: 'Enter octal digits or symbolic permission bits. Jellybox does not change file permissions.',
  'ipv4-cidr': 'Enter IPv4 with an optional CIDR prefix. Jellybox calculates the subnet without network access.',
  'contrast-checker': 'Enter two opaque hex colors. Check text contrast against WCAG 2.2.',
}

function Notes({ id, scopeId, children }: { id: TextToolId; scopeId?: string; children: ReactNode }) {
  const tool = TEXT_TOOLS.find((item) => item.id === id)!
  return <ToolNotes summary={CONTROL_SUMMARIES[id]} id={scopeId}>
    {children}
    {tool.hasInput && <p className="option-note">{'inputHint' in tool ? tool.inputHint : 'Up to 2 million code units.'}</p>}
  </ToolNotes>
}

interface Choice<T extends string> {
  value: T
  label: string
}

export function Select<T extends string>({ label, value, options, onChange, disabled = false }: {
  label: string
  value: T
  options: readonly Choice<T>[]
  onChange: (value: T) => void
  disabled?: boolean
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <select value={value} disabled={disabled} onChange={(event) => {
        const choice = options.find((option) => option.value === event.target.value)
        if (choice) onChange(choice.value)
      }}>
        {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    </label>
  )
}

function NumberField({ label, value, minimum, maximum, onChange }: {
  label: string; value: string; minimum: number; maximum: number; onChange: (value: string) => void
}) {
  return (
    <label className="field number-field">
      <span>{label}</span>
      <input type="number" inputMode="numeric" min={minimum} max={maximum} step="1" value={value} onChange={(event) => onChange(event.target.value)} />
    </label>
  )
}

function Checkbox({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="checkbox">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      <span>{label}</span>
    </label>
  )
}

export function CaseModeControl({ mode, onChange }: { mode: CaseMode; onChange: (mode: CaseMode) => void }) {
  return <Select label="Convert to" value={mode} options={[
    { value: 'lower', label: 'lowercase' }, { value: 'upper', label: 'UPPERCASE' },
    { value: 'title', label: 'Title Case' }, { value: 'camel', label: 'camelCase' },
    { value: 'snake', label: 'snake_case' }, { value: 'kebab', label: 'kebab-case' },
    { value: 'constant', label: 'CONSTANT_CASE' }, { value: 'dot', label: 'dot.case' },
    { value: 'pascal', label: 'PascalCase' }, { value: 'path', label: 'path/case' },
  ]} onChange={onChange} />
}

export function CleanupControls({ options, onChange }: { options: CleanupOptions; onChange: (options: CleanupOptions) => void }) {
  return <>
    <fieldset className="checkbox-group">
      <legend>Cleanup steps</legend>
      <Checkbox label="Trim each line" checked={options.trimLines} onChange={(trimLines) => onChange({ ...options, trimLines })} />
      <Checkbox label="Collapse spaces and tabs" checked={options.collapseSpaces} onChange={(collapseSpaces) => onChange({ ...options, collapseSpaces })} />
      <Checkbox label="Remove blank lines" checked={options.removeBlankLines} onChange={(removeBlankLines) => onChange({ ...options, removeBlankLines })} />
      <Checkbox label="Remove duplicate lines" checked={options.deduplicate} onChange={(deduplicate) => onChange({ ...options, deduplicate })} />
    </fieldset>
    <Select label="Sort lines" value={options.sort} options={[
      { value: 'none', label: 'Keep order' }, { value: 'ascending', label: 'Ascending (A before a)' }, { value: 'descending', label: 'Descending (a before A)' },
    ]} onChange={(sort) => onChange({ ...options, sort })} />
  </>
}

type UpdateSettings = <K extends TextToolId>(id: K, value: ToolSettings[K]) => void

export function ToolControls({ id, settings, update }: { id: TextToolId; settings: ToolSettings; update: UpdateSettings }) {
  const directions = [{ value: 'encode', label: 'Encode' }, { value: 'decode', label: 'Decode' }] as const
  switch (id) {
    case 'json':
      return <>
        <Select label="Operation" value={settings.json.mode} options={[
          { value: 'format', label: 'Format' }, { value: 'minify', label: 'Minify' }, { value: 'validate', label: 'Validate only' },
        ]} onChange={(mode) => update('json', { ...settings.json, mode })} />
        <Select label="Indentation" value={settings.json.indent} disabled={settings.json.mode !== 'format'} options={[
          { value: '2', label: '2 spaces' }, { value: '4', label: '4 spaces' }, { value: 'tab', label: 'Tabs' },
        ]} onChange={(indent) => update('json', { ...settings.json, indent })} />
        <Notes id={id}>
          <p className="option-note">Validates JSON syntax. Keeps large numbers and duplicate keys intact.</p>
        </Notes>
      </>
    case 'json-sort':
      return <Notes id={id}>
        <p className="option-note stand-alone">Sorts decoded object keys at every depth by UTF-16 code-unit order, not locale or numeric order. Keeps array order and original number/string tokens. Rejects duplicate decoded keys. Output uses two-space indentation.</p>
      </Notes>
    case 'json-flatten':
      return <>
        <Select label="Operation" value={settings['json-flatten'].mode} options={[
          { value: 'flatten', label: 'Flatten JSON to node records' }, { value: 'unflatten', label: 'Unflatten node records to JSON' },
        ]} onChange={(mode) => update('json-flatten', { mode })} />
        <Notes id={id}>
          <p className="option-note">Typed records use path + kind (object, array, primitive), with a raw JSON token string in json for primitives. Root path is ""; escape "~" as ~0 and "/" as ~1. Include containers in depth-first parent-before-child order. Array indices start at 0 without gaps. No dot paths.</p>
        </Notes>
      </>
    case 'json-diff':
      return <Notes id={id}>
        <p className="option-note stand-alone">Enter exactly {"{"}"left": JSON, "right": JSON{"}"}. Ignores object-key order and compares numbers as exact mathematical decimals (-0 equals 0). Arrays compare by index; no move inference. Duplicate decoded keys fail. Reports added, removed, and changed values at JSON Pointer paths; "" is the root.</p>
      </Notes>
    case 'json-tree':
      return <Notes id={id}>
        <p className="option-note stand-alone">The root starts expanded; nested containers start collapsed. Use each disclosure with a pointer, Enter, or Space. Preserves source key/array order and original primitive tokens. Rejects duplicate decoded keys and oversized trees instead of hiding nodes. Copy/download retain the full original JSON.</p>
      </Notes>
    case 'json-path':
      return <Notes id={id} scopeId="json-path-scope">
        <p className="option-note">Supported subset only: <code>$</code>, <code>.name</code> (ASCII letters/underscore, then letters/digits/underscore), <code>{`["quoted key"]`}</code> or <code>{`['quoted key']`}</code>, non-negative <code>[0]</code>, and child <code>.*</code> / <code>[*]</code>. Quoted keys use JSON escapes; single quotes also allow <code>{`\\'`}</code>. Whitespace: around the query or inside brackets only.</p>
        <p className="option-note">No recursive descent, negative indices, slices, unions, filters, scripts, or functions. Object wildcards keep source order; arrays keep index order. Duplicate decoded document keys fail. A valid missing path returns zero matches; null remains a typed match. The full report exports JSON Pointer paths and lossless JSON snapshot strings, not JavaScript-rounded values.</p>
      </Notes>
    case 'json-string':
      return <>
        <Select label="Operation" value={settings['json-string'].direction} options={directions} onChange={(direction) => update('json-string', { direction })} />
        <Notes id={id}>
          <p className="option-note">Encode includes the double quotes. Decode requires one JSON string literal; use "" for empty text. Unpaired Unicode surrogates are rejected.</p>
        </Notes>
      </>
    case 'json-csv':
      return <>
        <Checkbox label="Prefix formula-like fields with an apostrophe" checked={settings['json-csv'].escapeFormulas} onChange={(escapeFormulas) => update('json-csv', { escapeFormulas })} />
        <Notes id={id}>
          <p className="option-note full-width">Enter an array of flat objects. Columns follow first-seen key order; missing, null, and empty strings become empty fields. Text, booleans, and safe integer literals only; quote decimals and large IDs. No nested cells or duplicate decoded keys. [] and arrays without keys fail.</p>
          <p className="option-note full-width">Formula prefixing starts on and changes headers and cells beginning with =, +, -, @, tab, or CR, including negative numbers. Turn it off to keep raw values. This is not complete spreadsheet protection; leading whitespace can still be risky. Full CSV download, with quoted fields and CRLF record endings.</p>
        </Notes>
      </>
    case 'xml':
      return <>
        <Select label="Operation" value={settings.xml.mode} options={[
          { value: 'format', label: 'Format' }, { value: 'validate', label: 'Validate only' },
        ]} onChange={(mode) => update('xml', { ...settings.xml, mode })} />
        <Select label="Indentation" value={settings.xml.indent} disabled={settings.xml.mode !== 'format'} options={[
          { value: '2', label: '2 spaces' }, { value: '4', label: '4 spaces' }, { value: 'tab', label: 'Tabs' },
        ]} onChange={(indent) => update('xml', { ...settings.xml, indent })} />
        <Notes id={id}>
          <p className="option-note">XML 1.0; absent or UTF-8 encoding declarations only. <strong>Formatting changes structural whitespace.</strong> Preserves source markup, mixed/CDATA content, and xml:space-preserve subtrees. Validate only returns the original text. Rejects DTD/entity declarations; no HTML fallback, schema validation, XInclude, or external resource processing. Results stay plain text.</p>
        </Notes>
      </>
    case 'base64':
      return <>
        <Select label="Operation" value={settings.base64.direction} options={directions} onChange={(direction) => update('base64', { ...settings.base64, direction })} />
        <Select label="Alphabet" value={settings.base64.variant} options={[
          { value: 'standard', label: 'Standard Base64 (+ /)' }, { value: 'url', label: 'Base64URL (- _)' },
        ]} onChange={(variant) => update('base64', { ...settings.base64, variant })} />
        <Notes id={id}>
          <p className="option-note">{settings.base64.variant === 'url'
            ? 'URL alphabet, unpadded output. Decode accepts no padding or correct "=" padding.'
            : 'Standard alphabet with required "=" padding.'} Decode ignores only ASCII space, tab, CR, and LF. UTF-8 only; preserves a leading BOM. Empty text is valid.</p>
        </Notes>
      </>
    case 'base32':
      return <>
        <Select label="Operation" value={settings.base32.direction} options={directions} onChange={(direction) => update('base32', { direction })} />
        <Notes id={id}>
          <p className="option-note">RFC 4648 A-Z and 2-7, uppercase padded output. Decode accepts either case with correct "=" padding; ignores only ASCII space, tab, CR, and LF. UTF-8 only; preserves a leading BOM. Empty text is valid.</p>
        </Notes>
      </>
    case 'rot13':
      return <Notes id={id}>
        <p className="option-note stand-alone">Obfuscation only, not encryption. Rotates A-Z and a-z by 13 places; keeps all other Unicode, whitespace, and BOMs unchanged. Apply the same operation twice to restore text. Empty text is valid; unpaired surrogates are rejected.</p>
      </Notes>
    case 'morse':
      return <>
        <Select label="Operation" value={settings.morse.direction} options={directions} onChange={(direction) => update('morse', { direction })} />
        <Notes id={id}>
          <p className="option-note">International Morse: A-Z, 0-9, and {`. , ? ' / ( ) : = + - " @`}. <strong>Case and spacing are lossy:</strong> encode folds ASCII letters to uppercase and trims/collapses ASCII whitespace. Decode separates dot/dash letter codes with ASCII whitespace and words with a standalone "/"; no leading, trailing, or repeated "/". Unsupported text/codes fail. Empty input is valid; no audio or prosigns.</p>
        </Notes>
      </>
    case 'hex':
      return <>
        <Select label="Operation" value={settings.hex.direction} options={directions} onChange={(direction) => update('hex', { direction })} />
        <Notes id={id}>
          <p className="option-note">Lowercase hex without separators. Decode accepts either case and ASCII whitespace between complete byte pairs. Preserves a leading BOM. Empty text is valid; UTF-8 only.</p>
        </Notes>
      </>
    case 'binary':
      return <>
        <Select label="Operation" value={settings.binary.direction} options={directions} onChange={(direction) => update('binary', { direction })} />
        <Notes id={id}>
          <p className="option-note">Eight digits per UTF-8 byte; output uses spaces. Decode accepts adjacent bytes or ASCII space, tab, LF, VT, FF, and CR between complete bytes. No split bytes or prefixes. Preserves a BOM; empty text is valid.</p>
        </Notes>
      </>
    case 'decimal':
      return <>
        <Select label="Operation" value={settings.decimal.direction} options={directions} onChange={(direction) => update('decimal', { direction })} />
        <Notes id={id}>
          <p className="option-note">UTF-8 bytes as decimal integers 0-255; output uses spaces. Decode requires ASCII space, tab, LF, VT, FF, or CR between tokens. Leading zeros stay decimal. No signs, fractions, or prefixes. Preserves a BOM; empty text is valid.</p>
        </Notes>
      </>
    case 'octal':
      return <>
        <Select label="Operation" value={settings.octal.direction} options={directions} onChange={(direction) => update('octal', { direction })} />
        <Notes id={id}>
          <p className="option-note">Three octal digits per UTF-8 byte (000-377); output uses spaces. Decode requires ASCII space, tab, LF, VT, FF, or CR between tokens. No adjacent tokens or prefixes. Preserves a BOM; empty text is valid.</p>
        </Notes>
      </>
    case 'url':
      return <>
        <Select label="Operation" value={settings.url.direction} options={directions} onChange={(direction) => update('url', { direction })} />
        <Notes id={id}>
          <p className="option-note">Uses encodeURIComponent / decodeURIComponent. This is not a whole-URL or form-data encoder; "+" stays "+".</p>
        </Notes>
      </>
    case 'url-parser':
      return <Notes id={id}>
        <p className="option-note stand-alone">Absolute http:// or https:// URLs only. Shows normalized components, the original raw query, and decoded query entries in order, including duplicates. Credentials appear in the result. Jellybox does not open or fetch the URL.</p>
      </Notes>
    case 'idn':
      return <Notes id={id}>
        <p className="option-note stand-alone">Hostname only, with one optional trailing root dot. Rejects URLs, ports, credentials, paths, percent escapes, IP addresses, whitespace, and control/format characters. Browser WHATWG/IDNA rules can change case, Unicode composition, compatibility forms, and dot separators. Unicode A-label decoding must round-trip. <strong>Unicode display is not a safety verdict:</strong> no confusable detection, DNS lookup, ownership, or registration check.</p>
      </Notes>
    case 'url-tracking':
      return <Notes id={id}>
        <p className="option-note stand-alone">Removes case-insensitive utm_* names and exact fbclid, gclid, dclid, msclkid names after form decoding. Unknown parameters stay unchanged; this is not complete tracker detection. Removing parameters can invalidate signed URLs. Absolute HTTP(S) only, with valid percent-encoded UTF-8. Credentials remain visible; URLs are never opened or fetched.</p>
      </Notes>
    case 'query-string':
      return <>
        <Select label="Operation" value={settings['query-string'].mode} options={[
          { value: 'parse', label: 'Parse query to JSON' }, { value: 'build', label: 'Build query from JSON' },
        ]} onChange={(mode) => update('query-string', { mode })} />
        <Notes id={id}>
          <p className="option-note">{settings['query-string'].mode === 'parse'
            ? 'Query text only, not a full URL. Removes one leading "?"; skips empty "&" segments. Key-only parameters have empty values. "+" means space; "#" is literal. Invalid percent escapes or UTF-8 fail.'
            : 'Enter a JSON array of [key, value] string pairs. Keeps order and duplicates. Spaces become "+"; literal "+" becomes "%2B". Output has no leading "?"; [] builds an empty query.'}</p>
        </Notes>
      </>
    case 'html-entities':
      return <>
        <Select label="Operation" value={settings['html-entities'].direction} options={directions} onChange={(direction) => update('html-entities', { direction })} />
        <Notes id={id}>
          <p className="option-note">{settings['html-entities'].direction === 'encode'
            ? 'Escapes ampersands, angle brackets, and both quotes. Existing references are encoded again; other Unicode is unchanged.'
            : 'HTML5 text rules: legacy names and numeric references may omit semicolons. Unknown names stay text; invalid numeric values use HTML5 replacements.'} One pass only. Markup stays plain text, never rendered.</p>
        </Notes>
      </>
    case 'unicode-escapes':
      return <>
        <Select label="Operation" value={settings['unicode-escapes'].direction} options={[
          { value: 'encode', label: 'Encode text to \\uXXXX escapes' }, { value: 'decode', label: 'Decode \\uXXXX escape sequences' },
        ]} onChange={(direction) => update('unicode-escapes', { direction })} />
        <Notes id={id}>
          <p className="option-note">JSON-style UTF-16 escape sequences only, without quotes. Decode accepts consecutive \uXXXX escapes with either hex case; no literal text, separators, other JSON escapes, or JavaScript {'\\u{...}'} syntax. Supplementary characters need paired surrogates. Empty input is valid; unpaired surrogates fail.</p>
        </Notes>
      </>
    case 'whitespace-visualizer':
      return <Notes id={id} scopeId="whitespace-scope">
        <p className="option-note stand-alone">Editor text only: browsers normalize pasted CRLF and CR to LF; this tool also applies that rule at run time. Original file endings cannot be recovered. The view annotates only U+0020 spaces, TAB, and LF; other Unicode stays unchanged. Source copy/download excludes annotations and requires a separate action.</p>
      </Notes>
    case 'code-points':
      return <Notes id={id}>
        <p className="option-note stand-alone">Zero-based indices: codePointIndex counts code points; utf16CodeUnitIndex counts UTF-16 code units. Combining characters, variation selectors, and joiners stay separate. No normalization, grapheme grouping, or character names/categories. Empty input gives []; unpaired surrogates fail.</p>
      </Notes>
    case 'unicode-normalization':
      return <>
        <Select label="Normalization form" value={settings['unicode-normalization'].form} options={[
          { value: 'NFC', label: 'NFC (canonical composition)' }, { value: 'NFD', label: 'NFD (canonical decomposition)' },
          { value: 'NFKC', label: 'NFKC (compatibility composition)' }, { value: 'NFKD', label: 'NFKD (compatibility decomposition)' },
        ]} onChange={(form) => update('unicode-normalization', { form })} />
        <Notes id={id}>
          <p className="option-note">{settings['unicode-normalization'].form === 'NFKC' || settings['unicode-normalization'].form === 'NFKD'
            ? <><strong>Compatibility normalization can change meaning.</strong> It removes distinctions such as ligatures and fullwidth forms. </>
            : 'Canonical normalization combines or decomposes canonically equivalent characters. '}Uses native String.normalize; no case folding or extra cleanup. Empty text is valid; unpaired surrogates fail. Copy/download includes only normalized text.</p>
        </Notes>
      </>
    case 'sql-in':
      return <>
        <Select label="Value mode" value={settings['sql-in'].mode} options={[
          { value: 'text', label: 'Text (SQLite string literals)' }, { value: 'numeric', label: 'Numeric (plain decimals)' },
        ]} onChange={(mode) => update('sql-in', { mode })} />
        <Notes id={id}>
          <p className="option-note">{settings['sql-in'].mode === 'text'
            ? 'Preserves spaces and empty rows; doubles single quotes. Rejects NUL. Empty input fails; one line break represents an empty string.'
            : 'Signed decimals only, up to 100 digits. No spaces, blank rows, exponents, or hex. SQLite may use REAL and lose precision for large numbers; use text for IDs.'} One value per LF/CRLF/CR line; ignores one terminal line break. Not parameterized SQL; not safe for column or table identifiers. No SQL execution.</p>
        </Notes>
      </>
    case 'sql-insert':
      return <>
        <Select label="Input format" value={settings['sql-insert'].format} options={[
          { value: 'csv', label: 'Comma (CSV)' }, { value: 'tsv', label: 'Tab (TSV)' },
          { value: 'json', label: 'JSON array of flat objects' },
        ]} onChange={(format) => update('sql-insert', { ...settings['sql-insert'], format })} />
        <label className="field">
          <span>Table name</span>
          <input type="text" value={settings['sql-insert'].tableName} spellCheck={false} autoComplete="off" onChange={(event) => update('sql-insert', { ...settings['sql-insert'], tableName: event.target.value })} />
        </label>
        <Notes id={id}>
          <p className="option-note">SQLite only. One quoted table name; dots stay literal. Doubles embedded identifier quotes. Not parameterized SQL; use database parameters for application queries. No SQL execution or database connection.</p>
          <p className="option-note full-width">{settings['sql-insert'].format === 'json'
            ? 'Flat objects only; columns follow first-seen key order. Text stays text, booleans become 1/0, and null/missing become SQL NULL. Safe integer literals only; quote decimals and large IDs. No nested cells or duplicate decoded keys.'
            : 'Headers required, nonempty, and unique. Keeps row order, duplicates, spaces, and empty text; all cells stay text, with no numeric or NULL guessing. Quotes and embedded newlines follow CSV rules. Blank records are not skipped; ignores one final record terminator.'} Column names must be distinct under SQLite ASCII case folding. No NUL in names or text, no unpaired surrogates, and no CSV formula prefixing. Empty tables fail; copy and .sql download include the complete statement.</p>
        </Notes>
      </>
    case 'regex-escape':
      return <Notes id={id}>
        <p className="option-note stand-alone">ECMAScript literal pattern fragment, with RegExp.escape semantics. No / delimiters, flags, or match execution. Choose flags in the consuming code; this does not escape JavaScript strings or replacement text. Lone surrogates become \uXXXX for lossless UTF-8 export. Empty input is valid.</p>
      </Notes>
    case 'counts':
      return <Notes id={id}>
        <p className="option-note stand-alone">A character is one Unicode code point, not a visual grapheme. Words split on whitespace. A final line break adds an empty line.</p>
      </Notes>
    case 'case':
      return <>
        <CaseModeControl mode={settings.case.mode} onChange={(mode) => update('case', { mode })} />
        <Notes id={id}>
          <p className="option-note">Path case produces slash-delimited text, not a filesystem-safe path.</p>
        </Notes>
      </>
    case 'cleanup':
      return <>
        <CleanupControls options={settings.cleanup} onChange={(options) => update('cleanup', options)} />
        <Notes id={id}>
          <p className="option-note full-width">Runs the steps above from left to right, then sorts. Comparisons are case-sensitive; line endings normalize to LF.</p>
        </Notes>
      </>
    case 'uuid':
      return <>
        <Select label="Version" value={settings.uuid.version} options={[
          { value: 'v4', label: 'Version 4 (random)' }, { value: 'v7', label: 'Version 7 (timestamp + random)' },
        ]} onChange={(version) => update('uuid', { ...settings.uuid, version })} />
        <NumberField label="Quantity" value={settings.uuid.count} minimum={1} maximum={1000} onChange={(count) => update('uuid', { ...settings.uuid, count })} />
        <Notes id={id}>
          <p className="option-note">1-1,000 UUIDs per run. Uses crypto.getRandomValues; no pseudo-random fallback.{settings.uuid.version === 'v7' && <> <strong>UUIDv7 embeds creation time.</strong> Each batch shares one Unix millisecond timestamp with 74 random bits per UUID. No monotonicity guarantee. UUIDs are not authentication tokens.</>}</p>
        </Notes>
      </>
    case 'password':
      return <>
        <NumberField label="Length" value={settings.password.length} minimum={1} maximum={1024} onChange={(length) => update('password', { ...settings.password, length })} />
        <NumberField label="Quantity" value={settings.password.count} minimum={1} maximum={100} onChange={(count) => update('password', { ...settings.password, count })} />
        <fieldset className="checkbox-group">
          <legend>Include characters</legend>
          <Checkbox label="a-z" checked={settings.password.lowercase} onChange={(lowercase) => update('password', { ...settings.password, lowercase })} />
          <Checkbox label="A-Z" checked={settings.password.uppercase} onChange={(uppercase) => update('password', { ...settings.password, uppercase })} />
          <Checkbox label="0-9" checked={settings.password.digits} onChange={(digits) => update('password', { ...settings.password, digits })} />
          <Checkbox label="Symbols" checked={settings.password.symbols} onChange={(symbols) => update('password', { ...settings.password, symbols })} />
        </fieldset>
        <Notes id={id}>
          <p className="option-note full-width">Includes at least one character from each selected group. Uses browser cryptography. Use HTTPS when accessing Jellybox over your LAN.</p>
        </Notes>
      </>
    case 'random-string': {
      const options = settings['random-string']
      return <>
        <Select label="Alphabet" value={options.preset} options={[
          { value: 'url-safe', label: 'URL-safe (64 symbols)' }, { value: 'custom', label: 'Custom Unicode alphabet' },
        ]} onChange={(preset) => update('random-string', { ...options, preset })} />
        <NumberField label="Length (symbols)" value={options.length} minimum={1} maximum={1024} onChange={(length) => update('random-string', { ...options, length })} />
        <NumberField label="Quantity" value={options.count} minimum={1} maximum={100} onChange={(count) => update('random-string', { ...options, count })} />
        {options.preset === 'custom' && <label className="field alphabet-field">
          <span>Custom alphabet</span>
          <textarea rows={2} value={options.alphabet} autoComplete="off" autoCapitalize="off" spellCheck={false} aria-describedby="random-string-hint" onChange={(event) => update('random-string', { ...options, alphabet: event.target.value })} />
        </label>}
        <Notes id={id} scopeId="random-string-hint">
          <p className="option-note full-width">Length counts Unicode code points, not visual graphemes. Custom alphabets need 2-256 unique code points; duplicates fail without normalization. Output: at most 65,535 UTF-16 code units including LF separators, reserved using the widest symbol. Uses browser cryptography and unbiased sampling. Strings may repeat; no uniqueness guarantee. The URL-safe preset uses A-Z, a-z, 0-9, "_" and "-".</p>
        </Notes>
      </>
    }
    case 'hmac':
      return <>
        <Select label="Algorithm" value={settings.hmac.algorithm} options={SHA_ALGORITHMS.map((algorithm) => ({ value: algorithm, label: algorithm }))} onChange={(algorithm) => update('hmac', { ...settings.hmac, algorithm })} />
        <Select label="Key encoding" value={settings.hmac.keyEncoding} options={[
          { value: 'utf8', label: 'UTF-8 text' }, { value: 'hex', label: 'Hex bytes' }, { value: 'base64', label: 'Standard Base64 bytes' },
        ]} onChange={(keyEncoding) => update('hmac', { ...settings.hmac, keyEncoding })} />
        <label className="field">
          <span>Secret key</span>
          <input type="password" value={settings.hmac.key} autoComplete="off" autoCapitalize="off" spellCheck={false} aria-describedby="hmac-key-hint" onChange={(event) => update('hmac', { ...settings.hmac, key: event.target.value })} />
        </label>
        <Notes id={id} scopeId="hmac-key-hint">
          <p className="option-note full-width">Requires HTTPS or localhost and Web Crypto. Nonempty key: at most 8,192 raw code units / 4,096 decoded bytes, inclusive. Hex needs complete pairs without separators; standard Base64 needs canonical "=" padding and no whitespace. The key stays in tab memory and clears when you switch tools. Use public example fills a blank key with the public UTF-8 key "Jefe"; it keeps entered keys. Do not use the sample key for secrets.</p>
        </Notes>
      </>
    case 'hash':
      return <>
        <Select label="Algorithm" value={settings.hash.algorithm} options={SHA_ALGORITHMS.map((algorithm) => ({ value: algorithm, label: algorithm }))} onChange={(algorithm) => update('hash', { algorithm })} />
        <Notes id={id}>
          <p className="option-note">Requires HTTPS or localhost and Web Crypto. Empty text is valid. Hashing is not encryption or password storage.</p>
        </Notes>
      </>
    case 'timestamp':
      return <>
        <Select label="Input format" value={settings.timestamp.source} options={[
          { value: 'seconds', label: 'Unix seconds' }, { value: 'milliseconds', label: 'Unix milliseconds' }, { value: 'iso', label: 'ISO timestamp' },
        ]} onChange={(source) => update('timestamp', { source })} />
        <Notes id={id}>
          <p className="option-note">Choose the unit; Jellybox does not guess. ISO input needs seconds and a timezone. Unix seconds allow up to 3 decimal places.</p>
        </Notes>
      </>
    case 'date-difference':
      return <Notes id={id} scopeId="date-difference-scope">
        <p className="option-note">Signed calendar days = end date minus start date. Same date: 0; next date: +1; an earlier end date: negative. Uses the proleptic Gregorian calendar for years 0000-9999, including leap-year rules before 1582. Year 0000 means 1 BCE.</p>
        <p className="option-note">Enter date-only YYYY-MM-DD text in both fields. No format guessing, time zones, timestamps, daylight-saving shifts, business-day filtering, or counting both endpoints. Copy and download only when you choose.</p>
      </Notes>
    case 'qr':
      return <>
        <Select label="Export size" value={settings.qr.dimension.toString()} options={QR_DIMENSIONS.map((dimension) => ({
          value: dimension.toString(), label: `${dimension.toLocaleString()} x ${dimension.toLocaleString()} pixels`,
        }))} onChange={(value) => {
          const dimension = QR_DIMENSIONS.find((size) => size.toString() === value)
          if (dimension) update('qr', { dimension })
        }} />
        <Notes id={id}>
          <p className="option-note">Up to 2,000 UTF-8 bytes. Black on white with medium error correction. PNG needs canvas support; SVG downloads work without it.</p>
        </Notes>
      </>
    case 'units':
      return <>
        <Select label="Measurement" value={settings.units.category} options={UNIT_CATEGORIES} onChange={(category) => update('units', { category, ...defaultUnitPair(category) })} />
        <Select label="From unit" value={settings.units.from} options={getUnits(settings.units.category)} onChange={(from) => update('units', { ...settings.units, from })} />
        <Select label="To unit" value={settings.units.to} options={getUnits(settings.units.category)} onChange={(to) => update('units', { ...settings.units, to })} />
        <Notes id={id}>
          <p className="option-note full-width">Approximate binary64 results, rounded to 12 significant digits. KB = 1,000 bytes; KiB = 1,024 bytes. Signed values; no physical-range checks.</p>
        </Notes>
      </>
    case 'jwt':
      return <Notes id={id}>
        <p className="option-note stand-alone"><strong>Unverified content.</strong> Jellybox decodes data only. It does not check the signature, issuer, audience, expiration, or authorization. Encrypted JWE is unsupported.</p>
      </Notes>
    case 'yaml':
      return <>
        <Select label="Conversion" value={settings.yaml.direction} options={[
          { value: 'yaml-to-json', label: 'YAML to JSON' }, { value: 'json-to-yaml', label: 'JSON to YAML' },
        ]} onChange={(direction) => update('yaml', { direction })} />
        <Notes id={id}>
          <p className="option-note">JSON-compatible YAML 1.2 only. Rejects aliases/anchors, tags, duplicate/non-string keys, multiple documents, unsafe integers, precision loss, and negative zero. Empty YAML becomes null; comments and formatting are discarded.</p>
        </Notes>
      </>
    case 'ascii':
      return <Notes id={id}>
        <p className="option-note stand-alone">Decimal lookup only; 65 means A, not the characters "65". Empty input shows all 128 entries. Leading zeros and surrounding ASCII whitespace are accepted. This is a reference for 7-bit ASCII, not a Unicode character database.</p>
      </Notes>
    case 'mime-http':
      return <>
        <Select label="Reference" value={settings['mime-http'].mode} options={[
          { value: 'mime', label: 'MIME type' }, { value: 'extension', label: 'File extension' },
          { value: 'status', label: 'HTTP status' }, { value: 'method', label: 'HTTP method' },
        ]} onChange={(mode) => update('mime-http', { mode })} />
        <Notes id={id}>
          <p className="option-note">Curated common entries, not a complete registry. Empty input shows the selected bundled table. Extensions can match several MIME types and do not prove file content. ASCII-case-insensitive lookup; HTTP method names on the wire remain case-sensitive. No network lookup.</p>
        </Notes>
      </>
    case 'semver':
      return <>
        <Select label="Operation" value={settings.semver.operation} options={[
          { value: 'parse', label: 'Parse version' }, { value: 'compare', label: 'Compare two version lines' },
          { value: 'major', label: 'Increment major' }, { value: 'minor', label: 'Increment minor' }, { value: 'patch', label: 'Increment patch' },
        ]} onChange={(operation) => update('semver', { operation })} />
        <Notes id={id}>
          <p className="option-note">Strict SemVer 2.0.0; no v prefix or ranges. Compare exactly two version lines; build metadata does not affect precedence. Increments add one to the selected number, reset lower numbers, and drop prerelease/build metadata (1.2.3-rc.1 patch becomes 1.2.4). Surrounding ASCII whitespace is trimmed.</p>
        </Notes>
      </>
    case 'chmod':
      return <Notes id={id}>
        <p className="option-note stand-alone">Enter 3/4 octal digits or exactly 9 symbolic positions, without a file-type prefix. s/S sets setuid or setgid in user/group execute positions; t/T sets sticky in the other execute position. Lowercase includes execute; uppercase does not. Surrounding ASCII whitespace is trimmed. No commands, umask calculation, or filesystem access.</p>
      </Notes>
    case 'ipv4-cidr':
      return <Notes id={id}>
        <p className="option-note stand-alone">IPv4 only, with /0 through /32; plain IPv4 means /32. No leading zeros or netmask notation. Surrounding ASCII whitespace is trimmed. Host bits normalize to the network. /31 has two RFC 3021 hosts; /32 has one host; neither has a directed broadcast. Counts include reserved addresses. No DNS, scans, or network access.</p>
      </Notes>
    case 'contrast-checker':
      return <Notes id={id} scopeId="contrast-scope">
        <p className="option-note stand-alone">WCAG 2.2 text contrast for one opaque sRGB foreground/background pair. No alpha, CSS color names/functions, gradients, images, or page scanning. Enter both colors to compare text contrast. Editing either color clears the report.</p>
      </Notes>
    case 'number-base':
      return <>
        <NumberField label="Source base" value={settings['number-base'].from} minimum={2} maximum={36} onChange={(from) => update('number-base', { ...settings['number-base'], from })} />
        <NumberField label="Target base" value={settings['number-base'].to} minimum={2} maximum={36} onChange={(to) => update('number-base', { ...settings['number-base'], to })} />
        <Notes id={id}>
          <p className="option-note">Bases 2-36; case-insensitive digits. One optional leading + or -. Surrounding ASCII whitespace is trimmed. No 0x/0b/0o prefixes, fractions, internal whitespace, or separators.</p>
        </Notes>
      </>
  }
}
