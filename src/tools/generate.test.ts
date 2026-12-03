import { createHash } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { boundedInteger, generatePasswords, generateUuids, hashText, PASSWORD_GROUPS, SHA_ALGORITHMS } from './generate'
import type { PasswordOptions } from './generate'

afterEach(() => vi.unstubAllGlobals())

const passwordOptions: PasswordOptions = {
  length: 20, count: 10, lowercase: true, uppercase: true, digits: true, symbols: true,
}

describe('cryptographic generators', () => {
  it('sets UUID v4 and variant bits, with the requested quantity', () => {
    const randomSpy = vi.spyOn(Math, 'random').mockImplementation(() => { throw new Error('Do not use Math.random') })
    const uuids = generateUuids(40)
    expect(uuids).toHaveLength(40)
    expect(new Set(uuids).size).toBe(40)
    uuids.forEach((uuid) => expect(uuid).toMatch(/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/))
    expect(randomSpy).not.toHaveBeenCalled()
  })

  it('preserves the UUID v4 public count/crypto signature and exact byte formatting', () => {
    vi.spyOn(crypto, 'getRandomValues').mockImplementation((array) => {
      if (!(array instanceof Uint8Array)) throw new Error('Expected 16 UUID bytes')
      array.set(Array.from({ length: 16 }, (_, index) => index))
      return array
    })
    expect(generateUuids(1, crypto)).toEqual(['00010203-0405-4607-8809-0a0b0c0d0e0f'])
  })

  it('includes every selected group, including at the minimum viable length', () => {
    const passwords = generatePasswords({ ...passwordOptions, length: 4, count: 30 })
    expect(passwords).toHaveLength(30)
    passwords.forEach((password) => {
      expect(password).toHaveLength(4)
      Object.values(PASSWORD_GROUPS).forEach((group) => {
        expect(Array.from(password).some((character) => group.includes(character))).toBe(true)
      })
    })
    generatePasswords({ ...passwordOptions, length: 1, lowercase: false, uppercase: false, symbols: false })
      .forEach((password) => expect(password).toMatch(/^\d$/))
  })

  it('rejects impossible or invalid generation options without defaults', () => {
    expect(() => generatePasswords({ ...passwordOptions, length: 3 })).toThrow('at least 4')
    expect(() => generatePasswords({ ...passwordOptions, lowercase: false, uppercase: false, digits: false, symbols: false })).toThrow('at least one')
    expect(() => generatePasswords({ ...passwordOptions, length: 1.5 })).toThrow('whole number')
    expect(() => generatePasswords({ ...passwordOptions, count: 101 })).toThrow('whole number')
    for (const count of [0, -1, 1001, 1.5, NaN]) expect(() => generateUuids(count)).toThrow('whole number')
  })

  it('fails explicitly when cryptographic randomness is unavailable', () => {
    vi.stubGlobal('crypto', undefined)
    expect(() => generateUuids(1)).toThrow('cryptographic randomness')
    expect(() => generatePasswords(passwordOptions)).toThrow('cryptographic randomness')
  })

  it.each(['', '1e2', '1.5', '-1', 'Infinity', '101'])('rejects invalid numeric fields %j', (value) => {
    expect(() => boundedInteger(value, 'Quantity', 1, 100)).toThrow('whole number')
  })
})

describe('advertised SHA algorithms', () => {
  it.each(SHA_ALGORITHMS)('hashes UTF-8 text with %s', async (algorithm) => {
    const input = 'caf\u00e9 \u{1f34a}\n'
    const expected = createHash(algorithm.toLowerCase().replace('-', '')).update(input, 'utf8').digest('hex')
    expect(await hashText(input, algorithm)).toBe(expected)
  })

  it('hashes empty text and rejects invalid Unicode', async () => {
    expect(await hashText('', 'SHA-256')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
    await expect(hashText('\ud800', 'SHA-256')).rejects.toThrow('surrogate')
  })

  it('explains unavailable secure-context capability', async () => {
    vi.stubGlobal('crypto', {})
    await expect(hashText('text', 'SHA-256')).rejects.toThrow('HTTPS or localhost')
  })
})
