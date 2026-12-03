import { parseHttpUrl } from './url-parser'

export const URL_TRACKING_INPUT_LIMIT = 65_536
export const URL_TRACKING_OUTPUT_LIMIT = 100_000
export const URL_TRACKING_PAIR_LIMIT = 1_000

const TRACKING_NAMES = new Set(['fbclid', 'gclid', 'dclid', 'msclkid'])

interface TrackingRemoval {
  name: string
  value: string
  raw: string
}

export function cleanUrlTracking(input: string): string {
  if (input.length > URL_TRACKING_INPUT_LIMIT) {
    throw new Error('URL tracking cleanup accepts at most 65,536 UTF-16 code units. Use a shorter URL.')
  }
  parseHttpUrl(input)
  try {
    decodeURIComponent(input)
  } catch {
    throw new Error('Invalid percent-encoded UTF-8. Use complete %HH escapes for valid UTF-8 bytes.')
  }

  const fragmentStart = input.indexOf('#')
  const head = fragmentStart === -1 ? input : input.slice(0, fragmentStart)
  const fragment = fragmentStart === -1 ? '' : input.slice(fragmentStart)
  const queryStart = head.indexOf('?')
  const removedParameters: TrackingRemoval[] = []
  let cleanedUrl = input
  if (queryStart !== -1) {
    const retained: string[] = []
    let pairs = 0
    for (const raw of head.slice(queryStart + 1).split('&')) {
      if (!raw) {
        retained.push(raw)
        continue
      }
      pairs += 1
      if (pairs > URL_TRACKING_PAIR_LIMIT) {
        throw new Error('URL tracking cleanup accepts at most 1,000 nonempty query entries. Use fewer parameters.')
      }
      const equals = raw.indexOf('=')
      const name = decodeURIComponent((equals === -1 ? raw : raw.slice(0, equals)).replace(/\+/g, ' '))
      const normalizedName = name.toLowerCase()
      if (normalizedName.startsWith('utm_') || TRACKING_NAMES.has(normalizedName)) {
        const value = decodeURIComponent((equals === -1 ? '' : raw.slice(equals + 1)).replace(/\+/g, ' '))
        removedParameters.push({ name, value, raw })
      } else {
        retained.push(raw)
      }
    }
    if (removedParameters.length) {
      cleanedUrl = head.slice(0, queryStart) + (retained.length ? `?${retained.join('&')}` : '') + fragment
    }
  }
  const output = JSON.stringify({ cleanedUrl, removedParameters }, null, 2)
  if (output.length > URL_TRACKING_OUTPUT_LIMIT) {
    throw new Error('URL cleanup JSON would exceed 100,000 UTF-16 code units. Use a shorter URL or fewer parameters.')
  }
  return output
}
