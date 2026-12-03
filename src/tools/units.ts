export interface UnitOption {
  readonly value: string
  readonly label: string
}

export const UNIT_CATEGORIES = [
  { value: 'length', label: 'Length' },
  { value: 'mass', label: 'Mass' },
  { value: 'temperature', label: 'Temperature' },
  { value: 'time', label: 'Time' },
  { value: 'speed', label: 'Speed' },
  { value: 'storage', label: 'Digital storage' },
] as const satisfies readonly UnitOption[]

export type UnitCategory = typeof UNIT_CATEGORIES[number]['value']

export const UNIT_CONVERSION_NOTE = 'Calculations use JavaScript binary64, not arbitrary precision. '
  + 'Output is rounded to 12 significant digits, with trailing zeros omitted and scientific notation when needed. '
  + 'Input and arithmetic are subject to binary64 rounding; subnormal values have reduced precision. '
  + 'Nonfinite values and nonzero inputs or results that underflow to zero are rejected. '
  + 'KB/MB/GB/TB use powers of 1000 B; KiB/MiB/GiB/TiB use powers of 1024 B. '
  + 'Days are fixed 24-hour durations and weeks are seven days. Signed values, including temperatures below absolute zero, are allowed.'

interface UnitDefinition extends UnitOption {
  readonly factor: number
}

const UNITS: Record<UnitCategory, readonly UnitDefinition[]> = {
  length: [
    { value: 'mm', label: 'Millimeters (mm)', factor: 0.001 },
    { value: 'cm', label: 'Centimeters (cm)', factor: 0.01 },
    { value: 'm', label: 'Meters (m)', factor: 1 },
    { value: 'km', label: 'Kilometers (km)', factor: 1000 },
    { value: 'in', label: 'Inches (in)', factor: 0.0254 },
    { value: 'ft', label: 'Feet (ft)', factor: 0.3048 },
    { value: 'yd', label: 'Yards (yd)', factor: 0.9144 },
    { value: 'mi', label: 'Miles (mi)', factor: 1609.344 },
  ],
  mass: [
    { value: 'mg', label: 'Milligrams (mg)', factor: 0.000001 },
    { value: 'g', label: 'Grams (g)', factor: 0.001 },
    { value: 'kg', label: 'Kilograms (kg)', factor: 1 },
    { value: 't', label: 'Metric tonnes (t)', factor: 1000 },
    { value: 'oz', label: 'Ounces (oz, avoirdupois)', factor: 0.028349523125 },
    { value: 'lb', label: 'Pounds (lb, avoirdupois)', factor: 0.45359237 },
    { value: 'st', label: 'Stone (st)', factor: 6.35029318 },
  ],
  temperature: [
    { value: 'C', label: 'Celsius (°C)', factor: 1 },
    { value: 'F', label: 'Fahrenheit (°F)', factor: 5 / 9 },
    { value: 'K', label: 'Kelvin (K)', factor: 1 },
  ],
  time: [
    { value: 'ms', label: 'Milliseconds (ms)', factor: 0.001 },
    { value: 's', label: 'Seconds (s)', factor: 1 },
    { value: 'min', label: 'Minutes (min)', factor: 60 },
    { value: 'h', label: 'Hours (h)', factor: 3600 },
    { value: 'd', label: 'Days (24 h)', factor: 86400 },
    { value: 'wk', label: 'Weeks (7 d)', factor: 604800 },
  ],
  speed: [
    { value: 'm/s', label: 'Meters per second (m/s)', factor: 1 },
    { value: 'km/h', label: 'Kilometers per hour (km/h)', factor: 1000 / 3600 },
    { value: 'mph', label: 'Miles per hour (mph)', factor: 1609.344 / 3600 },
    { value: 'ft/s', label: 'Feet per second (ft/s)', factor: 0.3048 },
    { value: 'kn', label: 'Knots (kn)', factor: 1852 / 3600 },
  ],
  storage: [
    { value: 'B', label: 'Bytes (B)', factor: 1 },
    { value: 'KB', label: 'Kilobytes (KB, decimal)', factor: 1000 },
    { value: 'MB', label: 'Megabytes (MB, decimal)', factor: 1000 ** 2 },
    { value: 'GB', label: 'Gigabytes (GB, decimal)', factor: 1000 ** 3 },
    { value: 'TB', label: 'Terabytes (TB, decimal)', factor: 1000 ** 4 },
    { value: 'KiB', label: 'Kibibytes (KiB, binary)', factor: 1024 },
    { value: 'MiB', label: 'Mebibytes (MiB, binary)', factor: 1024 ** 2 },
    { value: 'GiB', label: 'Gibibytes (GiB, binary)', factor: 1024 ** 3 },
    { value: 'TiB', label: 'Tebibytes (TiB, binary)', factor: 1024 ** 4 },
  ],
}

const DEFAULT_PAIRS: Record<UnitCategory, Readonly<{ from: string, to: string }>> = {
  length: { from: 'm', to: 'ft' },
  mass: { from: 'kg', to: 'lb' },
  temperature: { from: 'C', to: 'F' },
  time: { from: 's', to: 'min' },
  speed: { from: 'km/h', to: 'mph' },
  storage: { from: 'MB', to: 'MiB' },
}

function requireUnits(category: UnitCategory): readonly UnitDefinition[] {
  if (typeof category !== 'string' || !Object.hasOwn(UNITS, category)) {
    throw new Error('Choose a supported unit category.')
  }
  return UNITS[category]
}

export function getUnits(category: UnitCategory): readonly UnitOption[] {
  return requireUnits(category).map(({ value, label }) => ({ value, label }))
}

export function defaultUnitPair(category: UnitCategory): Readonly<{ from: string, to: string }> {
  requireUnits(category)
  return { ...DEFAULT_PAIRS[category] }
}

function parseInput(input: string): number {
  const text = input.trim()
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(text)) {
    throw new Error('Enter a decimal number, optionally using scientific notation.')
  }
  const value = Number(text)
  if (!Number.isFinite(value)) {
    throw new Error('The input is outside the finite JavaScript number range.')
  }
  if (value === 0 && /[1-9]/.test(text.replace(/[eE].*$/, ''))) {
    throw new Error('The nonzero input underflows the JavaScript number range.')
  }
  return value
}

function finiteResult(value: number): number {
  if (!Number.isFinite(value)) {
    throw new Error('The conversion overflows the finite JavaScript number range.')
  }
  return value
}

function scale(value: number, factor: number): number {
  const result = finiteResult(value * factor)
  if (value !== 0 && result === 0) {
    throw new Error('The nonzero conversion result underflows the JavaScript number range.')
  }
  return result
}

function shift(value: number, offset: number): number {
  return finiteResult(value + offset)
}

function convertTemperature(value: number, from: string, to: string): number {
  switch (`${from}:${to}`) {
    case 'C:F': return shift(scale(value, 9 / 5), 32)
    case 'C:K': return shift(value, 273.15)
    case 'F:C': return scale(shift(value, -32), 5 / 9)
    // This anchor preserves the genuine zero at -459.67 °F without clamping nearby values.
    case 'F:K': return scale(shift(value, 459.67), 5 / 9)
    case 'K:C': return shift(value, -273.15)
    case 'K:F': return shift(scale(value, 9 / 5), -459.67)
    default: throw new Error('Choose supported temperature units.')
  }
}

function formatResult(value: number): string {
  if (value === 0) return '0'
  // Reparsing the rounded text can reintroduce extra digits for subnormal numbers.
  const [significand = '', exponent] = value.toPrecision(12).split('e')
  const digits = significand.includes('.') ? significand.replace(/\.?0+$/, '') : significand
  return exponent === undefined ? digits : `${digits}e${exponent}`
}

export function convertUnits(input: string, category: UnitCategory, from: string, to: string): string {
  const units = requireUnits(category)
  const source = units.find((unit) => unit.value === from)
  const target = units.find((unit) => unit.value === to)
  if (!source || !target) {
    throw new Error('Choose source and target units from the selected category.')
  }
  const value = parseInput(input)
  let result = value
  if (from !== to) {
    result = category === 'temperature'
      ? convertTemperature(value, from, to)
      : scale(value, source.factor / target.factor)
  }
  return `${formatResult(result)} ${target.label}`
}
