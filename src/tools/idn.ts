import { decode, encode } from 'punycode/'
import { assertWellFormed } from './text'

export const IDN_INPUT_LIMIT = 1_024
export const IDN_OUTPUT_LIMIT = 50_000

function browserAsciiHostname(hostname: string): string {
  try {
    return new URL(`http://${hostname}/`).hostname
  } catch {
    throw new Error('Invalid hostname under this browser\'s WHATWG/IDNA rules. Check the Unicode characters and A-label spelling.')
  }
}

function decodeALabel(label: string, index: number): string {
  const failure = `Malformed or noncanonical Punycode A-label at label ${index}. Use a valid round-trip xn-- label.`
  if (label.length > 63 || !/^xn--[a-z0-9-]+$/.test(label)) throw new Error(failure)
  let unicode: string
  try {
    unicode = decode(label.slice(4))
  } catch {
    throw new Error(failure)
  }
  assertWellFormed(unicode)
  if (!/[^\u0000-\u007f]/.test(unicode) || `xn--${encode(unicode)}` !== label) {
    throw new Error(failure)
  }
  if (browserAsciiHostname(unicode) !== label) {
    throw new Error(`Punycode A-label round-trip mismatch at label ${index}. Browser normalization would change the decoded label.`)
  }
  return unicode
}

export function inspectIdn(input: string): string {
  if (input.length > IDN_INPUT_LIMIT) {
    throw new Error('Hostname inspection accepts at most 1,024 input UTF-16 code units. Use a shorter hostname.')
  }
  if (!input) throw new Error('Enter a hostname, not a full URL or an IP address.')
  assertWellFormed(input)
  if (/[\p{Cc}\p{Cf}\p{White_Space}\uFEFF]/u.test(input)) {
    throw new Error('Hostnames cannot contain whitespace, control, or format characters. Remove them without trimming or hiding characters.')
  }
  if (/[:/\\@?#%\[\]]/.test(input)) {
    throw new Error('Enter only a hostname. URLs, credentials, ports, paths, queries, fragments, percent escapes, and IPv6 addresses are unsupported.')
  }
  const mappedDots = input.replace(/[\u3002\uff0e\uff61]/g, '.')
  const inputLabels = mappedDots.endsWith('.') ? mappedDots.slice(0, -1).split('.') : mappedDots.split('.')
  if (inputLabels.some((label) => !label)) {
    throw new Error('Hostname labels must be nonempty. Only one optional trailing root dot is allowed.')
  }
  inputLabels.forEach((label, index) => {
    if (/^xn--/i.test(label)) decodeALabel(label.toLowerCase(), index + 1)
  })

  const asciiHostname = browserAsciiHostname(input)
  if (/^\d+\.\d+\.\d+\.\d+\.?$/.test(asciiHostname)) {
    throw new Error('IP addresses are unsupported, including numeric, hexadecimal, octal, or shortened IPv4 spellings. Enter a DNS hostname.')
  }
  const trailingDot = asciiHostname.endsWith('.')
  const domain = trailingDot ? asciiHostname.slice(0, -1) : asciiHostname
  if (domain.length > 253) {
    throw new Error('The ASCII hostname must fit 253 characters excluding its optional trailing root dot.')
  }
  const labels = domain.split('.').map((ascii, index) => {
    if (ascii.length < 1 || ascii.length > 63) {
      throw new Error(`ASCII label ${index + 1} must contain 1-63 characters after browser normalization.`)
    }
    if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(ascii)) {
      throw new Error(`ASCII label ${index + 1} must use letters, digits, or interior hyphens. Underscores, wildcards, and edge hyphens are unsupported.`)
    }
    const isPunycode = ascii.startsWith('xn--')
    return { index: index + 1, ascii, unicode: isPunycode ? decodeALabel(ascii, index + 1) : ascii, isPunycode }
  })
  const unicodeHostname = labels.map((label) => label.unicode).join('.') + (trailingDot ? '.' : '')
  if (browserAsciiHostname(unicodeHostname) !== asciiHostname) {
    throw new Error('Unicode hostname round-trip mismatch. No unverified Unicode display is returned.')
  }
  const text = JSON.stringify({
    inputHostname: input,
    asciiHostname,
    unicodeHostname,
    trailingDot,
    labels,
    warnings: [
      'Browser WHATWG/IDNA normalization can lowercase, compose Unicode, map compatibility characters and dot separators, or remove some characters. Compare the input and both outputs.',
      'Unicode hostnames can contain visually confusable characters. This is not a safety verdict, ownership check, DNS lookup, or registration check.',
    ],
  }, null, 2)
  if (text.length > IDN_OUTPUT_LIMIT) {
    throw new Error('Complete hostname inspection JSON would exceed 50,000 UTF-16 code units. Use a shorter hostname; no partial result is returned.')
  }
  return text
}
