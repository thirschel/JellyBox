import { assertWellFormed, transformJson } from './text'

export interface JwtInspection {
  header: string
  claims: string
  warning: string
}

type JsonPart = 'header' | 'claims'
type JwtPart = JsonPart | 'signature'
type JsonScope = { keys: Set<string>; expectsKey: boolean } | null

const MAX_TOKEN_LENGTH = 65_536
const MAX_JSON_DEPTH = 64

function decodeBase64Url(segment: string, part: JwtPart): Uint8Array {
  const remainder = segment.length % 4
  if (remainder === 1 || /[^A-Za-z0-9_-]/.test(segment)) {
    throw new Error(`The JWT ${part} must use canonical unpadded Base64URL without whitespace.`)
  }

  const standard = segment.replace(/-/g, '+').replace(/_/g, '/')
  let binary: string
  try {
    binary = atob(standard + '='.repeat((4 - remainder) % 4))
  } catch {
    throw new Error(`The JWT ${part} is not valid Base64URL.`)
  }
  const canonical = btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  if (canonical !== segment) {
    throw new Error(`The JWT ${part} has non-canonical Base64URL padding bits.`)
  }
  return Uint8Array.from(binary, (character) => character.charCodeAt(0))
}

function checkJsonStructure(text: string, part: JsonPart): void {
  const scopes: JsonScope[] = []
  // JSON.parse validates syntax but silently collapses duplicate (including escaped) keys.
  for (const match of text.matchAll(/"(?:\\.|[^"\\])*"|[{}[\],]/g)) {
    const token = match[0]
    const scope = scopes.at(-1)
    if (token === '{' || token === '[') {
      if (scopes.length === MAX_JSON_DEPTH) {
        throw new Error(`The JWT ${part} exceeds the JSON nesting limit of 64 containers.`)
      }
      scopes.push(token === '{' ? { keys: new Set<string>(), expectsKey: true } : null)
    } else if (token === '}' || token === ']') {
      scopes.pop()
    } else if (token === ',') {
      if (scope) scope.expectsKey = true
    } else {
      const value = JSON.parse(token) as string
      assertWellFormed(value)
      if (scope?.expectsKey) {
        if (scope.keys.has(value)) {
          throw new Error(`The JWT ${part} contains duplicate JSON object keys.`)
        }
        scope.keys.add(value)
        scope.expectsKey = false
      }
    }
  }
}

function decodeJsonObject(segment: string, part: JsonPart) {
  if (!segment) throw new Error(`The JWT ${part} segment is empty.`)
  const bytes = decodeBase64Url(segment, part)
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  } catch {
    throw new Error(`The JWT ${part} is not valid UTF-8.`)
  }
  if (text.startsWith('\uFEFF')) {
    throw new Error(`The JWT ${part} must not start with a UTF-8 BOM.`)
  }

  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    throw new Error(`The JWT ${part} must contain valid JSON.`)
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`The JWT ${part} must be a JSON object.`)
  }
  checkJsonStructure(text, part)

  let formatted: string
  try {
    // Preserve original numbers and escapes rather than reserializing the parsed object.
    formatted = transformJson(text, 'format')
  } catch {
    throw new Error(`The JWT ${part} exceeds supported JSON formatting limits.`)
  }
  return { formatted, value: value as Record<string, unknown> }
}

/**
 * Inspection only: returned JSON is unverified and must be rendered as inert text.
 * No signature, key, registered-claim, authentication, or authorization validation occurs.
 */
export function decodeJwt(input: string): JwtInspection {
  if (input.length > MAX_TOKEN_LENGTH) {
    throw new Error('The JWT exceeds the input limit of 65,536 code units.')
  }
  const segments = input.split('.')
  if (segments.length === 5) {
    throw new Error('JWE (five-segment encrypted JWT) is unsupported. Use a three-segment compact JWS.')
  }
  if (segments.length !== 3) {
    throw new Error('Enter a compact JWT with exactly three dot-separated JWS segments.')
  }
  const [encodedHeader = '', encodedClaims = '', encodedSignature = ''] = segments
  const header = decodeJsonObject(encodedHeader, 'header')
  const algorithm = header.value.alg
  if (!Object.hasOwn(header.value, 'alg') || typeof algorithm !== 'string' || !algorithm || /[^\x21-\x7e]/.test(algorithm)) {
    throw new Error('The JWT header must contain a non-empty printable ASCII "alg" string.')
  }
  if (Object.hasOwn(header.value, 'b64')) {
    if (header.value.b64 === false) {
      throw new Error('JWT b64: false (unencoded payloads) is unsupported.')
    }
    if (header.value.b64 !== true) {
      throw new Error('The JWT header "b64" parameter must be a boolean.')
    }
  }
  if (!encodedClaims) {
    throw new Error('Detached or empty JWT payloads are unsupported. Include a JSON claims object.')
  }
  if (algorithm === 'none' && encodedSignature) {
    throw new Error('An unsigned JWT with "alg": "none" must have an empty signature segment.')
  }
  if (algorithm !== 'none' && !encodedSignature) {
    throw new Error('A signed JWT must have a non-empty signature segment. Signatures are not verified.')
  }
  decodeBase64Url(encodedSignature, 'signature')
  const claims = decodeJsonObject(encodedClaims, 'claims')

  const status = algorithm === 'none' ? 'Unverified, unsigned JWT (alg: none).' : 'Unverified JWT content.'
  return {
    header: header.formatted,
    claims: claims.formatted,
    warning: `${status} No signature verification, authentication, or authorization checks are performed.`,
  }
}
