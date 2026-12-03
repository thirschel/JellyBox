import { assertWellFormed } from './text'

export type NormalizationForm = 'NFC' | 'NFD' | 'NFKC' | 'NFKD'

export const NORMALIZATION_INPUT_LIMIT = 100_000
export const NORMALIZATION_OUTPUT_LIMIT = 400_000

export function normalizeUnicode(input: string, form: NormalizationForm) {
  if (!['NFC', 'NFD', 'NFKC', 'NFKD'].includes(form)) {
    throw new Error('Choose NFC, NFD, NFKC, or NFKD normalization.')
  }
  if (input.length > NORMALIZATION_INPUT_LIMIT) {
    throw new Error('Unicode normalization accepts at most 100,000 input UTF-16 code units. Use less text.')
  }
  assertWellFormed(input)
  const text = input.normalize(form)
  if (text.length > NORMALIZATION_OUTPUT_LIMIT) {
    throw new Error('Normalized output would exceed 400,000 UTF-16 code units. Use less text; no partial result is returned.')
  }
  return {
    text,
    changed: text !== input,
    inputCodePointCount: Array.from(input).length,
    outputCodePointCount: Array.from(text).length,
  }
}
