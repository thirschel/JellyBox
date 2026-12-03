export const NUMBER_BASE_LIMITS = {
  inputCodeUnits: 8_192,
  inputDigits: 4_096,
  outputCodeUnits: 16_384,
} as const

const DIGITS = '0123456789abcdefghijklmnopqrstuvwxyz'

export function convertNumberBase(input: string, sourceBase: number, targetBase: number): string {
  if (!Number.isInteger(sourceBase) || sourceBase < 2 || sourceBase > 36) {
    throw new Error('Source base must be a whole number from 2 to 36.')
  }
  if (!Number.isInteger(targetBase) || targetBase < 2 || targetBase > 36) {
    throw new Error('Target base must be a whole number from 2 to 36.')
  }
  if (input.length > NUMBER_BASE_LIMITS.inputCodeUnits) {
    throw new Error('Number base conversion accepts at most 8,192 input code units, including signs and surrounding whitespace.')
  }

  const value = input.replace(/^[\x09-\x0d\x20]+|[\x09-\x0d\x20]+$/g, '')
  const negative = value.startsWith('-')
  const digits = /^[+-]/.test(value) ? value.slice(1) : value
  if (!digits) throw new Error('Enter an integer using the selected source base.')
  if (digits.length > NUMBER_BASE_LIMITS.inputDigits) {
    throw new Error('Enter at most 4,096 digits, not counting a leading sign.')
  }
  if (/^0[xbo]/i.test(digits)) {
    throw new Error('Remove the 0x, 0b, or 0o prefix and select the source base explicitly.')
  }
  if (/[^0-9A-Za-z]/.test(digits)) {
    throw new Error(`Invalid digit for source base ${sourceBase}. Use ASCII digits 0-9 and letters a-z with one optional leading + or -. Fractions, internal whitespace, and separators are not supported.`)
  }

  const radix = BigInt(sourceBase)
  let magnitude = 0n
  for (const character of digits.toLowerCase()) {
    const digit = DIGITS.indexOf(character)
    if (digit < 0 || digit >= sourceBase) {
      throw new Error(`Invalid digit for source base ${sourceBase}. Use digits from "${DIGITS.slice(0, sourceBase)}" without fractions, internal whitespace, or separators.`)
    }
    magnitude = magnitude * radix + BigInt(digit)
  }

  const sign = negative && magnitude !== 0n ? '-' : ''
  const outputDigitBudget = NUMBER_BASE_LIMITS.outputCodeUnits - sign.length
  if (magnitude >= BigInt(targetBase) ** BigInt(outputDigitBudget)) {
    throw new Error('The converted result exceeds 16,384 output code units, including a minus sign. Use a shorter input or a higher target base.')
  }
  return `${sign}${magnitude.toString(targetBase)}`
}
