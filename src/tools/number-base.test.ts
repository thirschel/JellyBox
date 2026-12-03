import { describe, expect, it } from 'vitest'
import { convertNumberBase, NUMBER_BASE_LIMITS } from './number-base'

describe('signed integer number-base conversion', () => {
  it.each([
    ['101010', 2, 10, '42'],
    ['42', 10, 2, '101010'],
    ['FF', 16, 10, '255'],
    ['255', 10, 16, 'ff'],
    ['deadBEEF', 16, 36, '1ps9wxb'],
    ['zz', 36, 2, '10100001111'],
    ['35', 10, 36, 'z'],
    ['9007199254740993', 10, 16, '20000000000001'],
    ['-9007199254740993', 10, 16, '-20000000000001'],
    ['18446744073709551616', 10, 16, '10000000000000000'],
  ] as const)('converts %s from base %i to base %i exactly', (input, source, target, expected) => {
    expect(convertNumberBase(input, source, target)).toBe(expected)
  })

  it.each(Array.from({ length: 35 }, (_, index) => index + 2))('reads and writes signed large integers in base %i', (base) => {
    const integer = -123456789012345678901234567890123456789n
    const encoded = integer.toString(base)
    expect(convertNumberBase(encoded.toUpperCase(), base, 10)).toBe(integer.toString())
    expect(convertNumberBase(integer.toString(), 10, base)).toBe(encoded)
  })

  it.each([
    ['0', 2, '0'],
    ['-0', 36, '0'],
    ['+0000', 10, '0'],
    ['-0000', 16, '0'],
    ['0001', 2, '1'],
    ['+000FF', 16, 'ff'],
    ['-000a', 16, '-a'],
    [' \t\n\v\f\r+0010\r\n ', 10, 'a'],
  ] as const)('canonicalizes %j in base %i', (input, source, expected) => {
    expect(convertNumberBase(input, source, 16)).toBe(expected)
  })

  it.each([
    '', ' ', '\t\n\r', '+', '-', '++1', '--1', '+-1', '-+1', '+ 1',
    '1.0', '.1', '1,000', '1_000', '1 0', '1\t0', '1\n0', '1e3',
    '\u00a01', '1\u00a0', '\ufeff1', '\u20031', '\uff11\uff12', '\u0661\u0662',
  ])('rejects malformed or non-ASCII integer input %j', (input) => {
    expect(() => convertNumberBase(input, 10, 16)).toThrow()
  })

  it.each(['\u212a', '\uff2b', '\u017f', '\ud800', '\u{1d7d9}'])('rejects non-ASCII digits and letters %j in base 36 before case folding', (input) => {
    expect(() => convertNumberBase(input, 36, 10)).toThrow('ASCII')
  })

  it.each(['0x10', '0X10', '+0b10', '-0B10', '0o10', '-0O10'])('rejects prefix-like %j even when its letters are valid base-36 digits', (input) => {
    expect(() => convertNumberBase(input, 36, 10)).toThrow('prefix')
  })

  it.each([
    ['2', 2], ['8', 8], ['g', 16], ['z', 35], ['-102', 2], ['ff!', 16],
  ] as const)('rejects invalid digits in %j for source base %i, including same-base conversions', (input, base) => {
    expect(() => convertNumberBase(input, base, base)).toThrow(`source base ${base}`)
  })

  it.each([0, 1, 37, -2, 2.5, NaN, Infinity, -Infinity])('rejects invalid base %s before converting even zero', (base) => {
    expect(() => convertNumberBase('0', base, 10)).toThrow('Source base must be a whole number from 2 to 36')
    expect(() => convertNumberBase('0', 10, base)).toThrow('Target base must be a whole number from 2 to 36')
  })

  it('bounds total input before trimming whitespace', () => {
    const atLimit = `${' '.repeat(NUMBER_BASE_LIMITS.inputCodeUnits - 1)}1`
    expect(convertNumberBase(atLimit, 10, 2)).toBe('1')
    expect(() => convertNumberBase(` ${atLimit}`, 10, 2)).toThrow('8,192 input code units')
    expect(() => convertNumberBase(' '.repeat(NUMBER_BASE_LIMITS.inputCodeUnits + 1), 10, 2)).toThrow('8,192 input code units')
  })

  it('counts input digits before zero normalization but excludes the optional sign', () => {
    const atLimit = '0'.repeat(NUMBER_BASE_LIMITS.inputDigits)
    expect(convertNumberBase(`-${atLimit}`, 36, 2)).toBe('0')
    expect(() => convertNumberBase(`${atLimit}0`, 36, 2)).toThrow('4,096 digits')
    expect(() => convertNumberBase(`+${atLimit}0`, 36, 2)).toThrow('4,096 digits')
  })

  it('converts the largest admitted input without truncation', () => {
    const input = 'z'.repeat(NUMBER_BASE_LIMITS.inputDigits)
    expect(convertNumberBase(input, 36, 36)).toBe(input)
  })

  it('enforces the expanded output limit at its exact positive boundary', () => {
    const maximum = (1n << BigInt(NUMBER_BASE_LIMITS.outputCodeUnits)) - 1n
    expect(convertNumberBase(maximum.toString(36), 36, 2)).toBe('1'.repeat(NUMBER_BASE_LIMITS.outputCodeUnits))
    expect(() => convertNumberBase((maximum + 1n).toString(36), 36, 2)).toThrow('16,384 output code units')
    expect(() => convertNumberBase('z'.repeat(NUMBER_BASE_LIMITS.inputDigits), 36, 2)).toThrow('16,384 output code units')
  })

  it('includes the normalized minus sign in the expanded output budget', () => {
    const maximum = (1n << BigInt(NUMBER_BASE_LIMITS.outputCodeUnits - 1)) - 1n
    expect(convertNumberBase(`-${maximum.toString(36)}`, 36, 2)).toBe(`-${'1'.repeat(NUMBER_BASE_LIMITS.outputCodeUnits - 1)}`)
    expect(() => convertNumberBase(`-${(maximum + 1n).toString(36)}`, 36, 2)).toThrow('16,384 output code units')
  })
})
