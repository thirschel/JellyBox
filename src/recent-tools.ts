import { isToolId } from './tools/catalog'
import type { ToolId } from './tools/catalog'

export interface RecentTool {
  id: ToolId
  lastUsed: number
}

export function parseRecentTools(value: unknown): RecentTool[] {
  if (!Array.isArray(value)) throw new Error('Invalid recent tools')
  const recent = new Map<ToolId, RecentTool>()
  for (const entry of value) {
    if (typeof entry !== 'object' || entry === null
      || !('id' in entry) || !isToolId(entry.id)
      || !('lastUsed' in entry) || typeof entry.lastUsed !== 'number'
      || !Number.isSafeInteger(entry.lastUsed) || entry.lastUsed < 0 || entry.lastUsed > 8_640_000_000_000_000) {
      throw new Error('Invalid recent tool')
    }
    if (entry.lastUsed > (recent.get(entry.id)?.lastUsed ?? -1)) {
      recent.set(entry.id, { id: entry.id, lastUsed: entry.lastUsed })
    }
  }
  return [...recent.values()].sort((left, right) => right.lastUsed - left.lastUsed)
}

const relativeTime = new Intl.RelativeTimeFormat('en', { numeric: 'always' })
const minute = 60_000
const timeUnits: { unit: Intl.RelativeTimeFormatUnit; duration: number }[] = [
  { unit: 'year', duration: 365 * 24 * 60 * minute },
  { unit: 'month', duration: 30 * 24 * 60 * minute },
  { unit: 'day', duration: 24 * 60 * minute },
  { unit: 'hour', duration: 60 * minute },
  { unit: 'minute', duration: minute },
]

export function formatLastUsed(lastUsed: number, now: number): string {
  const elapsed = Math.max(0, now - lastUsed)
  const interval = timeUnits.find(({ duration }) => elapsed >= duration)
  return interval ? relativeTime.format(-Math.floor(elapsed / interval.duration), interval.unit) : 'Just now'
}
