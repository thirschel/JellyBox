function calendarDayNumber(value: string, label: string): number {
  const match = value.length === 10 && /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/.exec(value)
  if (!match) {
    throw new Error(`${label}: use exactly YYYY-MM-DD with a four-digit year (0000-9999). No spaces, times, or time zones.`)
  }
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
  const monthLengths = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
  const monthLength = monthLengths[month - 1]
  if (monthLength === undefined || day < 1 || day > monthLength) {
    throw new Error(`${label}: invalid proleptic Gregorian calendar date. Check the month, day, and leap year.`)
  }
  // Count leap years before this year, including astronomical year 0000.
  const leapYearsBefore = Math.floor((year + 3) / 4) - Math.floor((year + 99) / 100) + Math.floor((year + 399) / 400)
  const daysBeforeMonth = monthLengths.slice(0, month - 1).reduce((sum, length) => sum + length, 0)
  return 365 * year + leapYearsBefore + daysBeforeMonth + day - 1
}

export function calendarDayDifference(startDate: string, endDate: string): number {
  const start = calendarDayNumber(startDate, 'Start date')
  const end = calendarDayNumber(endDate, 'End date')
  return end - start
}
