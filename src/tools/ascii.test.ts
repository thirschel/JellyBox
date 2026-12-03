import { describe, expect, it } from 'vitest'
import { asciiReference } from './ascii'

describe('ASCII reference', () => {
  it('returns all 128 codes with safe control names and complete endpoints', () => {
    const lines = asciiReference(' \t\r\n').split('\n')
    expect(lines).toHaveLength(129)
    expect(lines[1]).toBe('  0  00   000  00000000  NUL')
    expect(lines[33]).toBe(' 32  20   040  00100000  SPACE')
    expect(lines[128]).toBe('127  7F   177  01111111  DEL')
    expect(lines.slice(1).map((line) => Number(line.slice(0, 3)))).toEqual(Array.from({ length: 128 }, (_, code) => code))
    expect(lines.join('\n')).not.toMatch(/[\x00-\x08\x0b-\x1f\x7f]/)
  })

  it('looks up decimal codes without confusing them with characters or other bases', () => {
    expect(asciiReference(' \t065\r')).toBe('Dec  Hex  Oct  Binary    Character\n 65  41   101  01000001  "A"')
    expect(asciiReference('34')).toContain('"\\""')
    expect(asciiReference(' '.repeat(62) + '65')).toContain('01000001')
    expect(() => asciiReference(' '.repeat(63) + '65')).toThrow('64 input code units')
  })

  it.each(['128', '-1', '+65', '65.0', '0x41', 'A', '65 66', '\u00a065', '\ud800'])('rejects invalid lookup %j', (input) => {
    expect(() => asciiReference(input)).toThrow('one decimal ASCII code from 0 to 127')
  })
})
