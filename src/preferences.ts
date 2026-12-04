import { isToolId } from './tools/catalog'
import type { ToolId } from './tools/catalog'

export type Theme = 'light' | 'dark' | 'system'
export interface Preferences {
  theme: Theme
  favorites: ToolId[]
}

export const PREFERENCES_KEY = 'jellybox.preferences.v1'

export function loadPreferences(): { preferences: Preferences; notice: string } {
  const defaults: Preferences = {
    theme: 'system',
    favorites: [],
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

    return { preferences: { theme: value.theme, favorites: [...new Set(value.favorites)] }, notice: '' }
  } catch {
    return { preferences: defaults, notice: 'Saved preferences could not be read. Jellybox is using the default theme and favorites.' }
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
    }))
    return ''
  } catch {
    return 'This browser could not save preferences. Theme and favorites will last only for this visit.'
  }
}
