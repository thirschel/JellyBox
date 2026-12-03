import { afterEach, describe, expect, it, vi } from 'vitest'
import { generateRandomStrings, RANDOM_STRING_OUTPUT_LIMIT, URL_SAFE_ALPHABET } from './random-string'
import type { RandomStringOptions } from './random-string'

const options: RandomStringOptions = { alphabet: URL_SAFE_ALPHABET, length: 21, count: 1 }
afterEach(() => vi.unstubAllGlobals())

describe('cryptographic random strings', () => {
  it('uses the 64-symbol URL-safe alphabet with independent 21-symbol strings', () => {
    const weakRandom = vi.spyOn(Math, 'random').mockImplementation(() => { throw new Error('Do not use Math.random') })
    const strings = generateRandomStrings({ ...options, count: 10 })
    expect(strings).toHaveLength(10)
    strings.forEach((value) => expect(value).toMatch(/^[A-Za-z0-9_-]{21}$/))
    expect(weakRandom).not.toHaveBeenCalled()
  })

  it('rejects biased 32-bit tail values before selecting each Unicode code point', () => {
    const values = [0xffff_ffff, 0, 1, 2]
    const random = vi.spyOn(crypto, 'getRandomValues').mockImplementation((array) => {
      if (!(array instanceof Uint32Array)) throw new Error('Expected the shared 32-bit sampler')
      array[0] = values.shift() ?? 0
      return array
    })
    expect(generateRandomStrings({ alphabet: 'a\u{1f34a}\u0301', length: 3, count: 1 })).toEqual(['a\u{1f34a}\u0301'])
    expect(random).toHaveBeenCalledTimes(4)
  })

  it('accepts 2-256 unique code points without normalization or grapheme grouping', () => {
    expect(Array.from(generateRandomStrings({ ...options, alphabet: 'e\u0301', length: 12 })[0] ?? '')).toHaveLength(12)
    const alphabet = Array.from({ length: 256 }, (_, index) => String.fromCodePoint(0x1f300 + index)).join('')
    const strings = generateRandomStrings({ alphabet, length: 1024, count: 2 })
    expect(strings).toHaveLength(2)
    strings.forEach((value) => {
      expect(Array.from(value)).toHaveLength(1024)
      expect(value).toHaveLength(2048)
      expect(Array.from(value).every((symbol) => alphabet.includes(symbol))).toBe(true)
    })
  })

  it.each(['', 'a', 'aa', 'aba', '\u{1f34a}\u{1f34a}', '\ud800a', 'a\udfff'])('rejects invalid alphabets %j without silent deduplication', (alphabet) => {
    expect(() => generateRandomStrings({ ...options, alphabet })).toThrow(/2 to 256|duplicate|surrogate/)
  })

  it('rejects too many alphabet code points and oversized raw alphabets before entropy use', () => {
    const random = vi.spyOn(crypto, 'getRandomValues')
    const alphabet = Array.from({ length: 257 }, (_, index) => String.fromCodePoint(0x100 + index)).join('')
    expect(() => generateRandomStrings({ ...options, alphabet })).toThrow('2 to 256')
    expect(() => generateRandomStrings({ ...options, alphabet: 'a'.repeat(513) })).toThrow('512 UTF-16')
    expect(random).not.toHaveBeenCalled()
  })

  it('allows the exact total export budget, including newline separators, and rejects excess before entropy use', () => {
    const strings = generateRandomStrings({ ...options, length: 1023, count: 64 })
    expect(strings.join('\n')).toHaveLength(RANDOM_STRING_OUTPUT_LIMIT)
    const random = vi.spyOn(crypto, 'getRandomValues')
    expect(() => generateRandomStrings({ ...options, length: 1024, count: 64 })).toThrow('65,535 UTF-16')
    expect(() => generateRandomStrings({ alphabet: 'a\u{1f34a}', length: 512, count: 64 })).toThrow('widest alphabet symbol')
    expect(random).not.toHaveBeenCalled()
  })

  it('budgets supplementary symbols conservatively and preserves custom whitespace symbols', () => {
    const strings = generateRandomStrings({ alphabet: '\u{1f34a}\u{1f600}', length: 511, count: 64 })
    expect(strings.join('\n')).toHaveLength(65_471)
    vi.spyOn(crypto, 'getRandomValues').mockImplementation((array) => {
      if (!(array instanceof Uint32Array)) throw new Error('Expected the shared 32-bit sampler')
      array[0] = 0
      return array
    })
    expect(generateRandomStrings({ alphabet: '\n ', length: 2, count: 1 })).toEqual(['\n\n'])
  })

  it('accepts endpoint length/count values but rejects invalid numbers without defaults', () => {
    expect(generateRandomStrings({ ...options, length: 1, count: 100 })).toHaveLength(100)
    expect(generateRandomStrings({ ...options, length: 1024 })[0]).toHaveLength(1024)
    for (const length of [0, -1, 1025, 1.5, NaN, Infinity]) {
      expect(() => generateRandomStrings({ ...options, length })).toThrow('String length must be a whole number')
    }
    for (const count of [0, -1, 101, 1.5, NaN, Infinity]) {
      expect(() => generateRandomStrings({ ...options, count })).toThrow('String quantity must be a whole number')
    }
  })

  it('fails explicitly for absent or unusable cryptographic randomness without a weak fallback', () => {
    const weakRandom = vi.spyOn(Math, 'random').mockImplementation(() => { throw new Error('Do not use Math.random') })
    const random = vi.spyOn(crypto, 'getRandomValues').mockImplementation((array) => {
      if (!(array instanceof Uint32Array)) throw new Error('Expected the shared 32-bit sampler')
      array[0] = 0xffff_ffff
      return array
    })
    expect(() => generateRandomStrings({ ...options, alphabet: 'abc' })).toThrow('could not produce a usable value')
    expect(random).toHaveBeenCalledTimes(1000)
    random.mockRestore()
    vi.stubGlobal('crypto', undefined)
    expect(() => generateRandomStrings(options)).toThrow('cryptographic randomness')
    expect(weakRandom).not.toHaveBeenCalled()
  })
})
