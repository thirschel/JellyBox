import { afterEach, describe, expect, it, vi } from 'vitest'
import { generateUuidsV7, UUID_V7_MAX_TIMESTAMP } from './uuid-v7'

afterEach(() => vi.unstubAllGlobals())

describe('RFC 9562 UUIDv7 generation', () => {
  it('reproduces the RFC timestamp/version/variant layout with fixed random bytes', () => {
    const random = vi.spyOn(crypto, 'getRandomValues').mockImplementation((array) => {
      if (!(array instanceof Uint8Array)) throw new Error('Expected 16 UUID bytes')
      array.set([0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xcc, 0xc3, 0xd8, 0xc4, 0xdc, 0x0c, 0x0c, 0x07, 0x39, 0x8f])
      return array
    })
    const timestamp = 0x017f_22e2_79b0
    const uuid = generateUuidsV7(1, crypto, timestamp)[0]
    expect(uuid).toBe('017f22e2-79b0-7cc3-98c4-dc0c0c07398f')
    expect(Number.parseInt(uuid?.replaceAll('-', '').slice(0, 12) ?? '', 16)).toBe(timestamp)
    expect(random).toHaveBeenCalledOnce()
    expect(random.mock.calls[0]?.[0]?.byteLength).toBe(16)
  })

  it('accepts inclusive timestamp endpoints without 32-bit truncation', () => {
    let fill = 0
    vi.spyOn(crypto, 'getRandomValues').mockImplementation((array) => {
      if (!(array instanceof Uint8Array)) throw new Error('Expected 16 UUID bytes')
      array.fill(fill)
      return array
    })
    expect(generateUuidsV7(1, crypto, 0)).toEqual(['00000000-0000-7000-8000-000000000000'])
    fill = 0xff
    expect(generateUuidsV7(1, crypto, UUID_V7_MAX_TIMESTAMP)).toEqual(['ffffffff-ffff-7fff-bfff-ffffffffffff'])
  })

  it('preserves all 74 random bits and permits random ordering within a shared millisecond', () => {
    let fill = 0xff
    const random = vi.spyOn(crypto, 'getRandomValues').mockImplementation((array) => {
      if (!(array instanceof Uint8Array)) throw new Error('Expected 16 UUID bytes')
      array.fill(fill)
      fill = 0
      return array
    })
    expect(generateUuidsV7(2, crypto, 0x0102_0304_0506)).toEqual([
      '01020304-0506-7fff-bfff-ffffffffffff',
      '01020304-0506-7000-8000-000000000000',
    ])
    expect(random).toHaveBeenCalledTimes(2)
  })

  it('uses the current Unix milliseconds once per batch by default', () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(0x0102_0304_0506)
    const values = generateUuidsV7(3)
    expect(now).toHaveBeenCalledOnce()
    values.forEach((value) => expect(value).toMatch(/^01020304-0506-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/))
  })

  it('preserves the inclusive 1-1,000 quantity bounds and complete 36,999-unit export', () => {
    const values = generateUuidsV7(1000, crypto, 0)
    expect(values).toHaveLength(1000)
    expect(values.join('\n')).toHaveLength(36_999)
    values.forEach((value) => expect(value).toMatch(/^00000000-0000-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/))
    const random = vi.spyOn(crypto, 'getRandomValues')
    for (const count of [0, -1, 1001, 1.5, NaN, Infinity]) {
      expect(() => generateUuidsV7(count, crypto, 0)).toThrow('UUID quantity must be a whole number from 1 to 1000')
    }
    expect(random).not.toHaveBeenCalled()
  })

  it('rejects invalid clocks before requesting entropy', () => {
    const random = vi.spyOn(crypto, 'getRandomValues')
    for (const timestamp of [-1, 0.5, NaN, Infinity, UUID_V7_MAX_TIMESTAMP + 1, Number.MAX_SAFE_INTEGER]) {
      expect(() => generateUuidsV7(1, crypto, timestamp)).toThrow('integer Unix millisecond timestamp from 0 to 281,474,976,710,655')
    }
    expect(random).not.toHaveBeenCalled()
  })

  it('reports absent cryptographic randomness instead of using Math.random', () => {
    const weakRandom = vi.spyOn(Math, 'random').mockImplementation(() => { throw new Error('Do not use Math.random') })
    vi.stubGlobal('crypto', undefined)
    expect(() => generateUuidsV7(1)).toThrow('cryptographic randomness')
    expect(weakRandom).not.toHaveBeenCalled()
  })
})
