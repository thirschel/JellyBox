import { describe, expect, it } from 'vitest'
import { convertUnits, defaultUnitPair, getUnits, UNIT_CATEGORIES } from './units'
import type { UnitCategory } from './units'

describe('unit conversion', () => {
  it.each([
    ['1', 'length', 'mi', 'km', '1.609344 Kilometers (km)'],
    ['12', 'length', 'in', 'ft', '1 Feet (ft)'],
    ['1', 'length', 'yd', 'in', '36 Inches (in)'],
    ['25.4', 'length', 'mm', 'in', '1 Inches (in)'],
    ['1', 'mass', 'kg', 'lb', '2.20462262185 Pounds (lb, avoirdupois)'],
    ['1', 'mass', 'lb', 'oz', '16 Ounces (oz, avoirdupois)'],
    ['1', 'mass', 'st', 'lb', '14 Pounds (lb, avoirdupois)'],
    ['1', 'mass', 't', 'kg', '1000 Kilograms (kg)'],
    ['1', 'mass', 'g', 'mg', '1000 Milligrams (mg)'],
    ['0', 'temperature', 'C', 'F', '32 Fahrenheit (°F)'],
    ['1', 'time', 'wk', 'd', '7 Days (24 h)'],
    ['1', 'time', 'h', 'min', '60 Minutes (min)'],
    ['1', 'time', 'min', 's', '60 Seconds (s)'],
    ['1', 'time', 'ms', 's', '0.001 Seconds (s)'],
    ['1', 'speed', 'mph', 'm/s', '0.44704 Meters per second (m/s)'],
    ['1', 'speed', 'kn', 'km/h', '1.852 Kilometers per hour (km/h)'],
    ['1', 'speed', 'ft/s', 'm/s', '0.3048 Meters per second (m/s)'],
    ['1', 'storage', 'MB', 'B', '1000000 Bytes (B)'],
  ] as const)('converts %s in %s from %s to %s', (input, category, from, to, expected) => {
    expect(convertUnits(input, category, from, to)).toBe(expected)
  })

  it.each([
    ['100', 'C', 'F', '212 Fahrenheit (°F)'],
    ['32', 'F', 'C', '0 Celsius (°C)'],
    ['212', 'F', 'C', '100 Celsius (°C)'],
    ['-40', 'C', 'F', '-40 Fahrenheit (°F)'],
    ['-40', 'F', 'C', '-40 Celsius (°C)'],
    ['-273.15', 'C', 'K', '0 Kelvin (K)'],
    ['273.15', 'K', 'C', '0 Celsius (°C)'],
    ['0', 'K', 'C', '-273.15 Celsius (°C)'],
    ['-459.67', 'F', 'K', '0 Kelvin (K)'],
    ['0', 'K', 'F', '-459.67 Fahrenheit (°F)'],
    ['32', 'F', 'K', '273.15 Kelvin (K)'],
    ['273.15', 'K', 'F', '32 Fahrenheit (°F)'],
    ['-1', 'K', 'C', '-274.15 Celsius (°C)'],
  ])('converts affine temperature %s %s to %s', (input, from, to, expected) => {
    expect(convertUnits(input, 'temperature', from, to)).toBe(expected)
  })

  it('does not round before an affine conversion or clamp small nonzero results', () => {
    expect(convertUnits('32.00000000000001', 'temperature', 'F', 'C'))
      .toBe('3.94745964311e-15 Celsius (°C)')
    expect(convertUnits('-459.66999999999996', 'temperature', 'F', 'K'))
      .toBe('3.15796771449e-14 Kelvin (K)')
  })

  it.each([
    ['1', 'KB', 'B', '1000 Bytes (B)'],
    ['1', 'KiB', 'B', '1024 Bytes (B)'],
    ['1', 'KB', 'KiB', '0.9765625 Kibibytes (KiB, binary)'],
    ['1', 'KiB', 'KB', '1.024 Kilobytes (KB, decimal)'],
    ['1', 'MiB', 'MB', '1.048576 Megabytes (MB, decimal)'],
    ['1', 'GiB', 'GB', '1.073741824 Gigabytes (GB, decimal)'],
    ['1', 'TiB', 'GiB', '1024 Gibibytes (GiB, binary)'],
    ['1', 'TB', 'GB', '1000 Gigabytes (GB, decimal)'],
    ['1', 'TB', 'TiB', '0.909494701773 Tebibytes (TiB, binary)'],
    ['1', 'TiB', 'TB', '1.09951162778 Terabytes (TB, decimal)'],
  ])('distinguishes decimal/binary storage: %s %s to %s', (input, from, to, expected) => {
    expect(convertUnits(input, 'storage', from, to)).toBe(expected)
  })

  it.each(UNIT_CATEGORIES)('provides usable defaults and normalizes signed zero for $value', ({ value: category }) => {
    const { from, to } = defaultUnitPair(category)
    const choices = getUnits(category)
    const source = choices.find((unit) => unit.value === from)
    const target = choices.find((unit) => unit.value === to)
    expect(source).toBeDefined()
    expect(target).toBeDefined()
    expect(from).not.toBe(to)
    expect(convertUnits('1', category, from, to)).toContain(` ${target?.label}`)
    for (const input of ['0', '-0', '-0.0e-25', '0e9999']) {
      expect(convertUnits(input, category, from, from)).toBe(`0 ${source?.label}`)
      if (category !== 'temperature') {
        expect(convertUnits(input, category, from, to)).toBe(`0 ${target?.label}`)
      }
    }
  })

  it.each([
    ['.5', '50 Centimeters (cm)'],
    ['1.', '100 Centimeters (cm)'],
    ['+0001.20E+2', '12000 Centimeters (cm)'],
    [' \t-2.5e1 \n', '-2500 Centimeters (cm)'],
  ])('accepts decimal/scientific input %j with surrounding whitespace', (input, expected) => {
    expect(convertUnits(input, 'length', 'm', 'cm')).toBe(expected)
  })

  it.each([
    '', ' ', '\n\t', '.', '+', '-', 'NaN', 'Infinity', '+Infinity', '-Infinity',
    '0x10', '0b10', '0o10', '1,000', '1_000', '1 000', '1\n2', '1.2.3',
    '1e', '1e+', '1e 2', '--1', '++1', '12m', '1/2', '１２',
  ])('rejects malformed or nonfinite input %j', (input) => {
    expect(() => convertUnits(input, 'length', 'm', 'm')).toThrow()
  })

  it.each([
    ['1.2345678901234', '1.23456789012 Meters (m)'],
    ['1.2345678901299', '1.23456789013 Meters (m)'],
    ['9.999999999999', '10 Meters (m)'],
    ['1.230000', '1.23 Meters (m)'],
    ['1e-20', '1e-20 Meters (m)'],
    ['1e20', '1e+20 Meters (m)'],
  ])('formats %s to 12 significant digits without unnecessary zeros', (input, expected) => {
    expect(convertUnits(input, 'length', 'm', 'm')).toBe(expected)
  })

  it('preserves finite extreme values without unnecessary base-unit intermediates', () => {
    expect(convertUnits(Number.MAX_VALUE.toString(), 'length', 'km', 'km'))
      .toBe('1.79769313486e+308 Kilometers (km)')
    expect(convertUnits(Number.MIN_VALUE.toString(), 'length', 'm', 'm'))
      .toBe('4.94065645841e-324 Meters (m)')
    expect(convertUnits('1.2345678901234e-310', 'length', 'm', 'm'))
      .toBe('1.23456789012e-310 Meters (m)')
    expect(convertUnits('1e308', 'length', 'km', 'mi'))
      .toBe('6.21371192237e+307 Miles (mi)')
    expect(convertUnits('5e-324', 'length', 'cm', 'mm'))
      .toBe('4.94065645841e-323 Millimeters (mm)')
    expect(convertUnits(Number.MAX_VALUE.toString(), 'temperature', 'C', 'K'))
      .toBe('1.79769313486e+308 Kelvin (K)')
  })

  it.each([
    ['1e309', 'length', 'm', 'm', 'finite'],
    ['-1e309', 'length', 'm', 'm', 'finite'],
    ['1e-324', 'length', 'm', 'm', 'underflows'],
    ['-1e-324', 'length', 'm', 'm', 'underflows'],
    ['1e308', 'length', 'km', 'mm', 'overflows'],
    ['-1e308', 'length', 'km', 'mm', 'overflows'],
    ['5e-324', 'length', 'mm', 'km', 'underflows'],
    ['-5e-324', 'length', 'mm', 'km', 'underflows'],
    ['1e308', 'temperature', 'C', 'F', 'overflows'],
    ['-1e308', 'temperature', 'K', 'F', 'overflows'],
  ] as const)('rejects out-of-range %s in %s from %s to %s', (input, category, from, to, message) => {
    expect(() => convertUnits(input, category, from, to)).toThrow(message)
  })

  it.each(['volume', '', '__proto__', 'constructor', 'toString'])('rejects invalid category %j at every entry point', (value) => {
    const category = value as UnitCategory
    expect(() => getUnits(category)).toThrow('category')
    expect(() => defaultUnitPair(category)).toThrow('category')
    expect(() => convertUnits('0', category, 'm', 'm')).toThrow('category')
  })

  it('does not coerce nonstring categories into valid names', () => {
    for (const value of [null, undefined, ['length'], { toString: () => 'length' }]) {
      expect(() => convertUnits('1', value as unknown as UnitCategory, 'm', 'cm')).toThrow('category')
    }
  })

  it.each([
    ['kg', 'm'], ['m', 'kg'], ['bogus', 'm'], ['m', ''], ['cm', '__proto__'],
    ['constructor', 'constructor'],
  ])('rejects unknown or mismatched length units %j to %j even for zero', (from, to) => {
    expect(() => convertUnits('0', 'length', from, to)).toThrow('selected category')
  })

  it('requires case-sensitive unit identifiers, not labels or other categories', () => {
    expect(() => convertUnits('1', 'storage', 'kb', 'KB')).toThrow('selected category')
    expect(() => convertUnits('1', 'temperature', 'C', 'm')).toThrow('selected category')
    expect(() => convertUnits('1', 'length', 'Meters (m)', 'm')).toThrow('selected category')
  })
})
