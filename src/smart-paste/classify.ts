import { readFlatJsonTable } from '../tools/flat-json-table'
import { decodeJwt } from '../tools/jwt'

export const MAX_PASTE_INSPECTION_UNITS = 100_000

export type PasteDecision =
  | { kind: 'open'; tool: 'json' | 'jwt' | 'csv'; alternative?: 'json-csv'; error?: string }
  | { kind: 'choose'; tools: ('timestamp' | 'json' | 'csv')[]; message: string }
  | { kind: 'none' | 'oversize'; message: string }

function looksLikeMalformedJson(input: string): boolean {
  let offset = 0
  while (input[offset] === '[') {
    offset += 1
    while (/[ \t\r\n]/.test(input[offset] ?? '')) offset += 1
  }
  const content = input.slice(offset)
  if (content.startsWith('{')) {
    return /^\{\s*(?:"|}|'(?:\\.|[^'\\])*'\s*:)/.test(content)
      || /^\{\s*[A-Za-z_$][\w$]*\s*:\s*(?=["'\[{\d}-]|true\b|false\b|null\b|$)/.test(content)
  }
  return offset > 0 && (
    /^["\]]/.test(content)
    || /^'(?:\\.|[^'\\])*'\s*(?=[,\]]|$)/.test(content)
    || /^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)(?=\s*(?:[,\]]|$))/.test(content)
  )
}

function jsonError(error: unknown): string {
  // Native JSON errors can include the source. Keep only a structured position.
  const position = error instanceof Error
    ? /\bat position (\d+)(?: \(line \d+ column \d+\))?$/.exec(error.message)?.[1]
    : undefined
  const location = position === undefined ? '' : ` at UTF-16 code unit ${Number(position) + 1}`
  return `Invalid JSON${location}. Check double-quoted keys, colons, commas, and matching brackets.`
}

function canOfferJsonCsv(input: string): boolean {
  try {
    return readFlatJsonTable(input).headers.length > 0
  } catch {
    return false
  }
}

function classifyJson(text: string, input: string): PasteDecision | undefined {
  if (!input.startsWith('{') && !input.startsWith('[')) return undefined
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch (error) {
    if (!looksLikeMalformedJson(input)) return undefined
    return { kind: 'open', tool: 'json', error: jsonError(error) }
  }
  return Array.isArray(value) && canOfferJsonCsv(text)
    ? { kind: 'open', tool: 'json', alternative: 'json-csv' }
    : { kind: 'open', tool: 'json' }
}

function looksLikeJwt(input: string): boolean {
  if (/[\s,]/.test(input)) return false
  const segments = input.split('.')
  if (segments.length !== 3) return false
  const encodedHeader = segments[0] ?? ''
  if (!/^[A-Za-z0-9_-]+={0,2}$/.test(encodedHeader)) return false
  try {
    const binary = atob(encodedHeader.replace(/-/g, '+').replace(/_/g, '/'))
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0))
    const value: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
    const header = value as Record<string, unknown>
    return Object.hasOwn(header, 'alg')
      || (Object.hasOwn(header, 'typ') && typeof header.typ === 'string' && header.typ.toUpperCase() === 'JWT')
  } catch {
    return false
  }
}

function classifyCsv(text: string): PasteDecision | undefined {
  let state: 'start' | 'unquoted' | 'quoted' | 'closed' = 'start'
  let fields = 1
  let expected = 0
  let records = 0
  let recordStart = text.startsWith('\uFEFF') ? 1 : 0
  let separator = false
  let ragged = ''

  function finishRecord() {
    records += 1
    if (records === 1) expected = fields
    else if (fields !== expected && !ragged) {
      ragged = `CSV row ${records} has ${fields} fields; expected ${expected}. Choose CSV to inspect the complete paste.`
    }
    fields = 1
  }

  // Count fields without retaining cell values or imposing file-header rules.
  for (let index = recordStart; index < text.length; index += 1) {
    const character = text[index]
    if (state === 'quoted') {
      if (character === '"') {
        if (text[index + 1] === '"') index += 1
        else state = 'closed'
      }
      continue
    }
    if (character === ',') {
      fields += 1
      separator = true
      state = 'start'
    } else if (character === '\r' || character === '\n') {
      finishRecord()
      if (character === '\r' && text[index + 1] === '\n') index += 1
      recordStart = index + 1
      state = 'start'
    } else if (character === '"') {
      if (state !== 'start') return undefined
      state = 'quoted'
    } else {
      if (state === 'closed') return undefined
      state = 'unquoted'
    }
  }
  if (state === 'quoted') return undefined
  // A single final terminator is not another logical record.
  if (recordStart < text.length) finishRecord()
  if (!separator) return undefined
  if (ragged) return { kind: 'choose', tools: ['csv'], message: ragged }
  if (records === 1) {
    return { kind: 'choose', tools: ['csv'], message: 'This is one comma-separated record. Choose CSV to inspect it.' }
  }
  return { kind: 'open', tool: 'csv' }
}

export function classifyPaste(text: string): PasteDecision {
  if (text.length > MAX_PASTE_INSPECTION_UNITS) {
    return {
      kind: 'oversize',
      message: 'Paste inspection accepts at most 100,000 UTF-16 code units. Choose a tool manually; nothing was truncated.',
    }
  }
  const input = text.trim()
  if (!input) return { kind: 'none', message: 'Paste text to inspect.' }

  const json = classifyJson(text, input)
  if (json) return json
  if (looksLikeJwt(input)) {
    try {
      decodeJwt(text)
      return { kind: 'open', tool: 'jwt' }
    } catch (error) {
      return {
        kind: 'open',
        tool: 'jwt',
        error: error instanceof Error ? error.message : 'The JWT could not be decoded locally. Its content is unverified.',
      }
    }
  }
  if (/^\d{10}$/.test(input)) {
    return {
      kind: 'choose',
      tools: ['timestamp', 'json'],
      message: 'This 10-digit number could be a timestamp or a JSON number. Choose a tool to inspect it.',
    }
  }
  return classifyCsv(text) ?? { kind: 'none', message: 'No supported format was recognized in the complete paste. Choose a tool manually.' }
}
