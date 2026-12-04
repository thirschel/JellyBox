import { describe, expect, it } from 'vitest'
import { calendarDayDifference } from './date-difference'

describe('ISO calendar day difference', () => {
  it.each([
    ['2026-03-08', '2026-03-08', 0],
    ['2026-03-08', '2026-03-09', 1],
    ['2026-03-09', '2026-03-08', -1],
    ['2026-03-07', '2026-03-09', 2],
    ['2026-10-31', '2026-11-02', 2],
    ['2024-02-28', '2024-03-01', 2],
    ['2023-02-28', '2023-03-01', 1],
    ['2026-04-30', '2026-05-01', 1],
    ['2025-12-31', '2026-01-01', 1],
    ['1582-10-04', '1582-10-15', 11],
    ['0099-12-31', '0100-01-01', 1],
    ['0000-01-01', '0001-01-01', 366],
    ['0001-01-01', '0100-01-01', 36_159],
    ['0000-01-01', '0400-01-01', 146_097],
    ['2000-01-01', '2400-01-01', 146_097],
    ['0000-01-01', '9999-12-31', 3_652_424],
    ['9999-12-31', '0000-01-01', -3_652_424],
  ] as const)('compares %s to %s as %i signed calendar days', (start, end, days) => {
    expect(calendarDayDifference(start, end)).toBe(days)
  })

  it.each(['0000', '0004', '0096', '0400', '1600', '2000', '2400'])('admits February 29 in leap year %s without small-year remapping', (year) => {
    expect(calendarDayDifference(`${year}-02-28`, `${year}-02-29`)).toBe(1)
    expect(calendarDayDifference(`${year}-02-29`, `${year}-03-01`)).toBe(1)
    expect(calendarDayDifference(`${year}-01-01`, `${year}-12-31`)).toBe(365)
  })

  it.each(['0001', '0099', '0100', '1700', '1800', '1900', '2100', '9999'])('rejects February 29 in common year %s', (year) => {
    expect(() => calendarDayDifference(`${year}-02-29`, `${year}-03-01`)).toThrow('Start date: invalid')
    expect(calendarDayDifference(`${year}-02-28`, `${year}-03-01`)).toBe(1)
  })

  it.each([
    '2026-00-01', '2026-13-01', '2026-01-00', '2026-01-32',
    '2026-04-31', '2026-06-31', '2026-09-31', '2026-11-31', '2024-02-30',
  ])('rejects invalid month/day %s in either field instead of normalizing', (invalid) => {
    expect(() => calendarDayDifference(invalid, '2026-01-01')).toThrow('Start date: invalid')
    expect(() => calendarDayDifference('2026-01-01', invalid)).toThrow('End date: invalid')
  })

  it.each([
    '', '2026-1-01', '2026-01-1', '26-01-01', '02026-01-01', '10000-01-01',
    '+2026-01-01', '-0001-01-01', '+002026-01-01', '01/02/2026', '2026/01/01',
    '20260101', '2026-001', '2026-W01-1', '2026-01-01Z', '2026-01-01+00:00',
    '2026-01-01T00:00:00', '2026-01-01T00:00:00Z', '1767225600',
    ' 2026-01-01', '2026-01-01 ', '2026-01-01\n', '\ufeff2026-01-01',
    '2026\u201101\u201101', '\uff12\uff10\uff12\uff16-01-01',
  ])('rejects non-exact date syntax in either field (%s)', (invalid) => {
    expect(() => calendarDayDifference(invalid, '2026-01-01')).toThrow('Start date: use exactly YYYY-MM-DD')
    expect(() => calendarDayDifference('2026-01-01', invalid)).toThrow('End date: use exactly YYYY-MM-DD')
  })

  it('rejects excess input without truncation in either field', () => {
    const long = '2026-01-01' + ' '.repeat(100_000)
    expect(() => calendarDayDifference(long, '2026-01-01')).toThrow('Start date: use exactly YYYY-MM-DD')
    expect(() => calendarDayDifference('2026-01-01', long)).toThrow('End date: use exactly YYYY-MM-DD')
  })
})
