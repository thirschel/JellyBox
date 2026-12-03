import { describe, expect, it } from 'vitest'
import { convertTimestamp } from './timestamp'

describe('explicit timestamp conversion', () => {
  it('converts epoch, fractional seconds, and negative subsecond values exactly', () => {
    expect(convertTimestamp('0', 'seconds')).toEqual({ iso: '1970-01-01T00:00:00.000Z', seconds: '0', milliseconds: '0' })
    expect(convertTimestamp('-0.001', 'seconds')).toEqual({ iso: '1969-12-31T23:59:59.999Z', seconds: '-0.001', milliseconds: '-1' })
    expect(convertTimestamp('1767225600.123', 'seconds')).toEqual({ iso: '2026-01-01T00:00:00.123Z', seconds: '1767225600.123', milliseconds: '1767225600123' })
    expect(convertTimestamp(' +0001.20 ', 'seconds')).toMatchObject({ milliseconds: '1200', seconds: '1.2' })
  })

  it('obeys selected units rather than guessing by digit count', () => {
    expect(convertTimestamp('1000', 'milliseconds').seconds).toBe('1')
    expect(convertTimestamp('1000', 'seconds').milliseconds).toBe('1000000')
  })

  it('normalizes timezone-qualified ISO input to UTC and checks leap days', () => {
    expect(convertTimestamp('2026-01-01T02:30:00.5+02:30', 'iso')).toMatchObject({ iso: '2026-01-01T00:00:00.500Z' })
    expect(convertTimestamp('2000-02-29T23:59:59Z', 'iso').iso).toBe('2000-02-29T23:59:59.000Z')
    expect(() => convertTimestamp('1900-02-29T00:00:00Z', 'iso')).toThrow('calendar')
  })

  it.each([
    '2026-02-30T00:00:00Z', '2026-02-29T00:00:00Z', '2026-13-01T00:00:00Z',
    '2026-01-01', '2026-01-01T00:00:00', '2026-01-01T00:00Z',
    '2026-01-01T24:00:00Z', '2026-01-01T00:60:00Z', '2026-01-01T00:00:60Z',
    '2026-01-01T00:00:00+24:00', '2026-01-01T00:00:00+02:60',
    '2026-01-01T00:00:00.0001Z', '-000000-01-01T00:00:00Z',
  ])('rejects ambiguous, rolled-over, or unsupported ISO input %s', (input) => {
    expect(() => convertTimestamp(input, 'iso')).toThrow()
  })

  it('accepts the exact browser date boundaries and rejects out-of-range values', () => {
    for (const milliseconds of ['8640000000000000', '-8640000000000000']) {
      const converted = convertTimestamp(milliseconds, 'milliseconds')
      expect(convertTimestamp(converted.iso, 'iso').milliseconds).toBe(milliseconds)
    }
    for (const milliseconds of ['8640000000000001', '-8640000000000001']) {
      expect(() => convertTimestamp(milliseconds, 'milliseconds')).toThrow('range')
    }
  })

  it.each(['', ' ', '1e3', 'NaN', '1.0001', '.5', 'Infinity'])('rejects unsupported Unix seconds %j', (input) => {
    expect(() => convertTimestamp(input, 'seconds')).toThrow()
  })

  it('rejects fractional milliseconds and scientific notation', () => {
    expect(() => convertTimestamp('1.5', 'milliseconds')).toThrow('whole number')
    expect(() => convertTimestamp('1e3', 'milliseconds')).toThrow('whole number')
  })
})
