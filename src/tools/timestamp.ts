export type TimestampSource = 'seconds' | 'milliseconds' | 'iso'

const DATE_LIMIT = 8_640_000_000_000_000n

function checkMilliseconds(value: bigint): number {
  if (value < -DATE_LIMIT || value > DATE_LIMIT) {
    throw new Error('The timestamp is outside the browser Date range (+/-8,640,000,000,000,000 milliseconds).')
  }
  return Number(value)
}

export function millisecondsToSeconds(milliseconds: number): string {
  const value = BigInt(milliseconds)
  const absolute = value < 0n ? -value : value
  const fraction = (absolute % 1000n).toString().padStart(3, '0').replace(/0+$/, '')
  return `${value < 0n ? '-' : ''}${absolute / 1000n}${fraction ? `.${fraction}` : ''}`
}

function parseIso(value: string): number {
  const match = /^(?<year>\d{4}|[+-]\d{6})-(?<month>\d{2})-(?<day>\d{2})T(?<hour>\d{2}):(?<minute>\d{2}):(?<second>\d{2})(?:\.(?<fraction>\d{1,3}))?(?<zone>Z|[+-]\d{2}:\d{2})$/.exec(value)
  const fields = match?.groups
  if (!fields) {
    throw new Error('Use an ISO timestamp with seconds and a timezone, such as 2026-01-01T12:30:00Z or 2026-01-01T12:30:00+02:00. Fractions may have 1-3 digits.')
  }
  const year = Number(fields.year)
  const month = Number(fields.month)
  const day = Number(fields.day)
  const hour = Number(fields.hour)
  const minute = Number(fields.minute)
  const second = Number(fields.second)
  const zone = fields.zone ?? ''
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1] ?? 0
  if (fields.year === '-000000' || month < 1 || month > 12 || day < 1 || day > days
    || hour > 23 || minute > 59 || second > 59
    || (zone !== 'Z' && (Number(zone.slice(1, 3)) > 23 || Number(zone.slice(4, 6)) > 59))) {
    throw new Error('The ISO timestamp has an invalid calendar date, time, or timezone. Leap seconds and 24:00 are not supported.')
  }
  const milliseconds = Date.parse(value)
  if (!Number.isFinite(milliseconds)) throw new Error('The ISO timestamp is outside the browser Date range.')
  return milliseconds
}

export function convertTimestamp(text: string, source: TimestampSource) {
  const value = text.trim()
  if (!value) throw new Error('Enter a timestamp and select its input format.')
  if (value.length > 64) throw new Error('The timestamp is too long. Enter one Unix or ISO timestamp.')
  let milliseconds: number
  if (source === 'iso') {
    milliseconds = parseIso(value)
  } else if (source === 'milliseconds') {
    if (!/^[+-]?\d+$/.test(value)) throw new Error('Unix milliseconds must be a whole number. Scientific notation is not supported.')
    milliseconds = checkMilliseconds(BigInt(value))
  } else {
    const match = /^(?<sign>[+-]?)(?<whole>\d+)(?:\.(?<fraction>\d{1,3}))?$/.exec(value)
    const fields = match?.groups
    if (!fields?.whole) throw new Error('Unix seconds must be a number with at most 3 decimal places. Scientific notation is not supported.')
    const magnitude = BigInt(fields.whole) * 1000n + BigInt((fields.fraction ?? '').padEnd(3, '0'))
    milliseconds = checkMilliseconds(fields.sign === '-' ? -magnitude : magnitude)
  }
  return {
    iso: new Date(milliseconds).toISOString(),
    seconds: millisecondsToSeconds(milliseconds),
    milliseconds: milliseconds.toString(),
  }
}
