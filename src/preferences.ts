import { isToolId } from './tools/catalog'
import type { ToolId } from './tools/catalog'
import { parseRecentTools } from './recent-tools'
import type { RecentTool } from './recent-tools'

export type Theme = 'light' | 'dark' | 'system'
export interface Preferences {
  theme: Theme
  favorites: ToolId[]
  recentTools: RecentTool[]
}

export const PREFERENCES_KEY = 'jellybox.preferences.v1'

export function loadPreferences(): { preferences: Preferences; notice: string } {
  const defaults: Preferences = {
    theme: 'system',
    favorites: [],
    recentTools: [],
  }
  try {
    const saved = window.localStorage.getItem(PREFERENCES_KEY)
    if (!saved) return { preferences: defaults, notice: '' }
    const value: unknown = JSON.parse(saved)
    if (typeof value !== 'object' || value === null
      || !('theme' in value) || !isTheme(value.theme)
      || !('favorites' in value) || !Array.isArray(value.favorites) || !value.favorites.every(isToolId)) {
      throw new Error('Invalid preferences')
    }

    return {
      preferences: {
        theme: value.theme,
        favorites: [...new Set(value.favorites)],
        recentTools: 'recentTools' in value ? parseRecentTools(value.recentTools) : [],
      },
      notice: '',
    }
  } catch {
    return { preferences: defaults, notice: 'Saved preferences could not be read. Jellybox is using the default theme, favorites, and recent tools.' }
  }
}

export function isTheme(value: unknown): value is Theme {
  return value === 'light' || value === 'dark' || value === 'system'
}

export function savePreferences(preferences: Preferences): string {
  try {
    window.localStorage.setItem(PREFERENCES_KEY, JSON.stringify({
      theme: preferences.theme,
      favorites: preferences.favorites,
      recentTools: preferences.recentTools,
    }))
    return ''
  } catch {
    return 'This browser could not save preferences. Theme, favorites, and recent tools will last only for this visit.'
  }
}
