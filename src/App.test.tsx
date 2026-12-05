// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { version } from '../package.json'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { WorkspaceNavigationProvider } from './navigation'
import { ResultPanel } from './components/ResultPanel'
import { ToolWorkspace } from './components/ToolWorkspace'
import * as catalog from './tools/catalog'
import * as qrTools from './tools/qr'
import { encodeBase64 } from './tools/text'
import { loadPreferences, PREFERENCES_KEY, savePreferences } from './preferences'
import { MAX_PASTE_INSPECTION_UNITS } from './smart-paste/classify'
import { RECIPE_ROUTE } from './recipes/model'

beforeEach(() => {
  window.history.replaceState(null, '', '/')
  window.localStorage.clear()
  window.localStorage.setItem(PREFERENCES_KEY, JSON.stringify({ theme: 'system', favorites: [], explicitRunButton: true }))
})
afterEach(() => cleanup())

async function expandToolSuite(user: ReturnType<typeof userEvent.setup>, name: string) {
  const tool = catalog.TOOLS.find((item) => item.name === name)
  if (!tool) throw new Error(`Missing tool: ${name}`)
  const suite = within(screen.getByRole('navigation', { name: 'Tool suites' })).getByRole('button', { name: catalog.CATEGORY_META[tool.category].label })
  if (suite.getAttribute('aria-expanded') === 'false') await user.click(suite)
}

function visibleToolLinks() {
  return within(screen.getByRole('navigation', { name: 'Tool suites' })).getAllByRole('link')
    .filter((link) => link.classList.contains('tool-link'))
}

describe('shell navigation', () => {
  it.each(catalog.CATEGORIES)('opens the %s category from a direct link', (category) => {
    window.history.replaceState(null, '', `/#${catalog.CATEGORY_ROUTES[category]}`)
    render(<App />)
    const meta = catalog.CATEGORY_META[category]
    const tools = catalog.TOOLS.filter((tool) => tool.category === category)
    expect(screen.getByRole('heading', { level: 1, name: meta.label })).toBeTruthy()
    expect(document.title).toBe(`${meta.label} | Jellybox`)
    const navigation = within(screen.getByRole('navigation', { name: 'Tool suites' }))
    expect(navigation.getByRole('link', { name: meta.label }).getAttribute('aria-current')).toBe('page')
    expect(navigation.getByRole('button', { name: meta.label }).getAttribute('aria-expanded')).toBe('true')
    expect(within(screen.getByRole('region', { name: 'All tools' })).getAllByRole('article')).toHaveLength(tools.length)
    expect(screen.queryByRole('textbox', { name: 'Smart paste router' })).toBeNull()
    expect(screen.getByText(category === 'Native PDF (server)' ? 'Processed on this server' : 'Browser · Local only')).toBeTruthy()
  })

  it('navigates between category pages, workspaces, Home, and history without confusing disclosures', async () => {
    const user = userEvent.setup()
    render(<App />)
    const navigation = within(screen.getByRole('navigation', { name: 'Tool suites' }))
    await user.click(navigation.getByRole('button', { name: 'Data & formats' }))
    expect(window.location.hash).toBe('')
    await user.click(screen.getByRole('button', { name: 'Tools' }))
    await user.click(navigation.getByRole('link', { name: 'Data & formats' }))
    const dataHeading = await screen.findByRole('heading', { level: 1, name: 'Data & formats' })
    await waitFor(() => expect(document.activeElement).toBe(dataHeading))
    expect(screen.getByRole('button', { name: 'Tools' }).getAttribute('aria-expanded')).toBe('false')
    await user.click(screen.getByRole('button', { name: 'Tools' }))
    await user.click(navigation.getByRole('link', { name: 'Data & formats' }))
    expect(screen.getByRole('button', { name: 'Tools' }).getAttribute('aria-expanded')).toBe('false')
    await user.type(screen.getByRole('searchbox', { name: `Filter ${catalog.TOOLS.filter((tool) => tool.category === 'Data').length} tools` }), 'json')
    await user.click(navigation.getByRole('link', { name: 'Images' }))
    await screen.findByRole('heading', { level: 1, name: 'Images' })
    expect(screen.getByRole<HTMLInputElement>('searchbox', { name: `Filter ${catalog.TOOLS.filter((tool) => tool.category === 'Images').length} tools` }).value).toBe('')
    act(() => { window.history.back() })
    await screen.findByRole('heading', { level: 1, name: 'Data & formats' })
    await user.click(navigation.getByRole('link', { name: 'JSON' }))
    await screen.findByRole('heading', { level: 1, name: 'JSON' })
    await user.click(within(screen.getByRole('main')).getByRole('link', { name: 'Data & formats' }))
    await screen.findByRole('heading', { level: 1, name: 'Data & formats' })
    await user.click(screen.getByRole('link', { name: 'Back to Home' }))
    await screen.findByRole('heading', { level: 1, name: 'Browser workbench' })
    await user.click(within(screen.getByRole('region', { name: 'Browse categories' })).getByRole('link', { name: 'Text' }))
    await screen.findByRole('heading', { level: 1, name: 'Text' })
  })

  it.each(['/', '/#', '/#home'])('opens Home at %s with its heading and home title', (path) => {
    window.history.replaceState(null, '', path)
    render(<App />)
    const heading = within(screen.getByRole('main')).getByRole('heading', { level: 1 })
    expect(heading.getAttribute('tabindex')).toBe('-1')
    expect(screen.queryByRole('textbox', { name: 'Input' })).toBeNull()
    expect(screen.getByRole('link', { name: 'Jellybox home' }).getAttribute('href')).toBe('#home')
    expect(within(screen.getByRole('navigation', { name: 'Primary' })).getByRole('link', { name: 'Home' }).getAttribute('aria-current')).toBe('page')
    expect(document.title).toBe('Home | Jellybox')
    expect(within(screen.getByRole('banner', { name: 'Workspace status' })).getByText(`All suites · ${catalog.TOOLS.length} tools`)).toBeTruthy()
    expect(screen.queryByRole('link', { name: 'Back to Home' })).toBeNull()
  })

  it('expands the active suite and lets each disclosure expand and collapse', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#json')
    render(<App />)
    const navigation = within(screen.getByRole('navigation', { name: 'Tool suites' }))
    const data = navigation.getByRole('button', { name: 'Data & formats' })
    const text = navigation.getByRole('button', { name: 'Text' })
    expect(data.getAttribute('aria-expanded')).toBe('true')
    expect(document.getElementById(data.getAttribute('aria-controls') ?? '')).not.toBeNull()
    expect(navigation.getByRole('link', { name: 'JSON' }).getAttribute('aria-current')).toBe('page')
    expect(text.getAttribute('aria-expanded')).toBe('false')
    expect(navigation.queryByRole('link', { name: 'Text counts' })).toBeNull()
    await user.click(text)
    expect(text.getAttribute('aria-expanded')).toBe('true')
    expect(navigation.getByRole('link', { name: 'Text counts' })).toBeTruthy()
    await user.click(text)
    expect(text.getAttribute('aria-expanded')).toBe('false')
    expect(navigation.queryByRole('link', { name: 'Text counts' })).toBeNull()
    await user.click(data)
    expect(navigation.queryByRole('link', { name: 'JSON' })).toBeNull()
  })

  it('focuses search with /, expands matching suites, and restores the active suite on Escape', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#json')
    render(<App />)
    await user.keyboard('/')
    const search = screen.getByRole('searchbox', { name: 'Find a tool' })
    await waitFor(() => expect(document.activeElement).toBe(search))
    await user.type(search, 'convert')
    const navigation = within(screen.getByRole('navigation', { name: 'Tool suites' }))
    expect(navigation.getByRole('button', { name: 'Data & formats' }).getAttribute('aria-expanded')).toBe('true')
    expect(navigation.getByRole('button', { name: 'Text' }).getAttribute('aria-expanded')).toBe('true')
    expect(navigation.getByRole('link', { name: 'Case converter' })).toBeTruthy()
    expect(navigation.queryByRole('button', { name: 'Generators' })).toBeNull()
    await user.keyboard('{Escape}')
    expect((search as HTMLInputElement).value).toBe('')
    expect(navigation.getByRole('button', { name: 'Text' }).getAttribute('aria-expanded')).toBe('false')
    expect(navigation.getByRole('link', { name: 'JSON' })).toBeTruthy()
  })

  it('opens the first matching tool with Enter and focuses its workspace', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.keyboard('/')
    const search = screen.getByRole('searchbox', { name: 'Find a tool' })
    await waitFor(() => expect(document.activeElement).toBe(search))
    await user.type(search, '  jSoN  ')
    const matches = visibleToolLinks()
    expect(matches.length).toBeGreaterThan(1)
    expect(matches[0]?.getAttribute('href')).toBe('#json')
    await user.keyboard('{Enter}')
    const heading = await screen.findByRole('heading', { name: 'JSON', level: 1 })
    expect(window.location.hash).toBe('#json')
    await waitFor(() => expect(document.activeElement).toBe(heading))
    expect(screen.getByRole('button', { name: 'Tools' }).getAttribute('aria-expanded')).toBe('false')
  })

  it.each([
    { collapseFirstSuite: false, name: 'Unit converter', hash: '#units' },
    { collapseFirstSuite: true, name: 'Timestamp converter', hash: '#timestamp' },
  ])('opens $name as the first visible favorite in sidebar suite order', async ({ collapseFirstSuite, name, hash }) => {
    const user = userEvent.setup()
    window.localStorage.setItem(PREFERENCES_KEY, JSON.stringify({ theme: 'light', favorites: ['timestamp', 'units'] }))
    window.history.replaceState(null, '', '/#json')
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Favorites' }))
    await user.type(screen.getByRole('searchbox', { name: 'Find a tool' }), 'time')
    const navigation = within(screen.getByRole('navigation', { name: 'Tool suites' }))
    expect(visibleToolLinks().map((link) => link.getAttribute('href'))).toEqual(['#units', '#timestamp'])
    if (collapseFirstSuite) await user.click(navigation.getByRole('button', { name: 'Converters' }))
    expect(visibleToolLinks()[0]?.getAttribute('href')).toBe(hash)
    await user.click(screen.getByRole('searchbox', { name: 'Find a tool' }))
    await user.keyboard('{Enter}')
    await screen.findByRole('heading', { name, level: 1 })
    expect(window.location.hash).toBe(hash)
  })

  it.each([
    ['empty', ''],
    ['whitespace-only', '   '],
    ['unmatched', 'not-a-real-tool'],
    ['already-open tool', 'case converter'],
  ])('keeps the current draft for %s search queries when Enter is pressed', async (_name, query) => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#case')
    render(<App />)
    const input = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Input' })
    await user.type(input, 'keep this draft')
    const search = screen.getByRole('searchbox', { name: 'Find a tool' })
    await user.click(search)
    if (query) await user.type(search, query)
    await user.keyboard('{Enter}')
    expect(window.location.hash).toBe('#case')
    expect(screen.getByRole('heading', { name: 'Case converter', level: 1 })).toBeTruthy()
    expect(screen.getByRole('textbox', { name: 'Input' })).toBe(input)
    expect(input.value).toBe('keep this draft')
  })

  it('filters favorites with their real count and preserves the all-tools recovery', async () => {
    const user = userEvent.setup()
    window.localStorage.setItem(PREFERENCES_KEY, JSON.stringify({ theme: 'light', favorites: ['json', 'timestamp'] }))
    window.history.replaceState(null, '', '/#json')
    render(<App />)
    const favorites = screen.getByRole('button', { name: 'Favorites' })
    expect(favorites.textContent).toBe('Favorites2')
    await user.click(favorites)
    expect(favorites.getAttribute('aria-pressed')).toBe('true')
    const navigation = within(screen.getByRole('navigation', { name: 'Tool suites' }))
    expect(visibleToolLinks()).toHaveLength(2)
    expect(navigation.getByRole('button', { name: 'Time' }).getAttribute('aria-expanded')).toBe('true')
    expect(navigation.getByRole('link', { name: 'Timestamp converter' })).toBeTruthy()
    expect(navigation.queryByRole('button', { name: 'Text' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Remove JSON from favorites' }))
    expect(favorites.textContent).toBe('Favorites1')
    await user.type(screen.getByRole('searchbox', { name: 'Find a tool' }), 'not-a-real-tool')
    expect(screen.getByText('No matching tools')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Show all tools' }))
    expect(favorites.getAttribute('aria-pressed')).toBe('false')
    expect(navigation.getAllByRole('button')).toHaveLength(catalog.CATEGORIES.length)
    expect(navigation.getByRole('link', { name: 'JSON' })).toBeTruthy()
  })

  it('shows the empty favorites message and toggles back to all tools', async () => {
    const user = userEvent.setup()
    render(<App />)
    const favorites = screen.getByRole('button', { name: 'Favorites' })
    await user.click(favorites)
    expect(screen.getByText('No favorites yet')).toBeTruthy()
    expect(screen.getByText('Open a tool and select Favorite to keep it here.')).toBeTruthy()
    await user.click(favorites)
    expect(favorites.getAttribute('aria-pressed')).toBe('false')
    expect(screen.queryByText('No favorites yet')).toBeNull()
    expect(screen.getByRole('button', { name: 'All tools' }).getAttribute('aria-pressed')).toBe('true')
  })

  it('opens About directly with version, GitHub links, and the local and server privacy boundaries', () => {
    window.history.replaceState(null, '', '/#about')
    const request = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('About must not fetch metadata.'))
    render(<App />)
    const main = within(screen.getByRole('main'))
    expect(main.getByRole('heading', { name: 'About Jellybox', level: 1 }).getAttribute('tabindex')).toBe('-1')
    expect(document.title).toBe('About | Jellybox')
    expect(screen.getByRole('link', { name: 'About' }).getAttribute('aria-current')).toBe('page')
    expect(within(screen.getByRole('banner', { name: 'Workspace status' })).getByText('About')).toBeTruthy()
    expect(main.getByText(`Version ${version} · MIT licensed`)).toBeTruthy()
    expect(main.getByRole('link', { name: 'Third-party licenses' }).getAttribute('href')).toBe('./third-party-notices.txt')
    const github = within(main.getByRole('region', { name: 'GitHub' }))
    expect(github.getByRole('link', { name: 'Source code' }).getAttribute('href')).toBe('https://github.com/thirschel/JellyBox')
    expect(github.getByRole('link', { name: 'Releases' }).getAttribute('href')).toBe('https://github.com/thirschel/JellyBox/releases')
    expect(github.getByRole('link', { name: 'Report an issue' }).getAttribute('href')).toBe('https://github.com/thirschel/JellyBox/issues/new')
    const privacy = within(main.getByRole('region', { name: 'Data & privacy' }))
    expect(privacy.getByText(/Automatic file saving is off by default.*IndexedDB/)).toBeTruthy()
    expect(privacy.getByText(/fresh consent and an explicit server action.*file names or paths/)).toBeTruthy()
    expect(privacy.getByText(/cannot confirm cleanup.*Resetting local data does not delete server jobs/)).toBeTruthy()
    expect(privacy.getByText(/MCP cannot access browser inputs.*model provider/)).toBeTruthy()
    expect(privacy.getByText(/Deletion is not secure erasure/)).toBeTruthy()
    expect(privacy.getByRole('link', { name: 'Manage local data' }).getAttribute('href')).toBe('#settings/data')
    expect(screen.queryByRole('button', { name: /Air-Gap Audit/ })).toBeNull()
    expect(request).not.toHaveBeenCalled()
  })

  it('navigates from a workspace to About, focuses its heading, and does not retain the input on Back', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#json')
    render(<App />)
    await user.type(screen.getByRole('textbox', { name: 'Input' }), 'private draft')
    const recent = loadPreferences().preferences.recentTools
    await user.click(screen.getByRole('button', { name: 'Tools' }))
    await user.click(screen.getByRole('link', { name: 'About' }))
    const heading = await screen.findByRole('heading', { name: 'About Jellybox', level: 1 })
    await waitFor(() => expect(document.activeElement).toBe(heading))
    expect(screen.getByRole('button', { name: 'Tools' }).getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('textbox', { name: 'Input' })).toBeNull()
    expect(loadPreferences().preferences.recentTools).toEqual(recent)
    expect(window.localStorage.getItem(PREFERENCES_KEY)).not.toContain('private draft')
    act(() => { window.history.back() })
    expect((await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Input' })).value).toBe('')
    expect(window.location.hash).toBe('#json')
  })

  it('distinguishes About from unknown routes through navigation and browser history', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#unknown')
    render(<App />)
    expect(screen.getByRole('heading', { name: 'Tool not found', level: 1 })).toBeTruthy()
    await user.click(screen.getByRole('link', { name: 'About' }))
    await screen.findByRole('heading', { name: 'About Jellybox', level: 1 })
    act(() => { window.history.back() })
    await screen.findByRole('heading', { name: 'Tool not found', level: 1 })
    expect(screen.getByRole('link', { name: 'About' }).getAttribute('aria-current')).toBeNull()
    act(() => { window.history.forward() })
    await screen.findByRole('heading', { name: 'About Jellybox', level: 1 })
    expect(document.title).toBe('About | Jellybox')
  })

  it('shows the real suite breadcrumb and a collapsed local processing badge', () => {
    window.history.replaceState(null, '', '/#json')
    render(<App />)
    const banner = within(screen.getByRole('banner', { name: 'Workspace status' }))
    const count = catalog.TOOLS.filter((tool) => tool.category === 'Data').length
    expect(banner.getByText(`Data & formats · ${count} tools`)).toBeTruthy()
    expect(banner.getByRole('link', { name: 'Back to Home' }).getAttribute('href')).toBe('#home')
    expect(banner.getByRole('button', { name: 'Browser · Local only' }).getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.title).toBe('JSON | Jellybox')
  })

  it('opens local processing details with the keyboard and dismisses them without clearing the workspace', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#json')
    render(<App />)
    const input = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Input' })
    await user.type(input, 'keep this draft')
    const trigger = screen.getByRole('button', { name: 'Browser · Local only' })
    trigger.focus()
    await user.keyboard('{Enter}')
    const popover = screen.getByRole('dialog', { name: 'Processed in your browser' })
    expect(document.activeElement).toBe(popover)
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    expect(within(popover).getByText(/without uploading them/)).toBeTruthy()
    expect(within(popover).getByRole('link', { name: 'Local data settings' }).getAttribute('href')).toBe('#settings/data')
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(trigger)

    await user.click(trigger)
    await user.click(screen.getByRole('button', { name: 'Close local processing details' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(trigger)

    await user.click(trigger)
    const heading = screen.getByRole('heading', { name: 'JSON', level: 1 })
    await user.click(heading)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(heading)

    await user.click(trigger)
    await user.tab()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Close local processing details' }))
    await user.tab()
    expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Local data settings' }))
    await user.tab()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /Switch to .* theme/ }))
    expect(input.value).toBe('keep this draft')
    expect(window.location.hash).toBe('#json')
  })

  it.each(['json', RECIPE_ROUTE])('omits shared privacy footers on #%s', (route) => {
    window.history.replaceState(null, '', `/#${route}`)
    render(<App />)
    expect(document.querySelector('.workspace-footer, .sidebar-privacy')).toBeNull()
  })

  it('closes mobile navigation and focuses the new heading when moving between Home and a tool', async () => {
    const user = userEvent.setup()
    render(<App />)
    const toggle = screen.getByRole('button', { name: 'Tools' })
    expect(toggle.getAttribute('aria-controls')).toBe('tool-navigation')
    await user.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    await expandToolSuite(user, 'JSON')
    await user.click(within(screen.getByRole('navigation', { name: 'Tool suites' })).getByRole('link', { name: 'JSON' }))
    const toolHeading = await screen.findByRole('heading', { name: 'JSON', level: 1 })
    await waitFor(() => expect(document.activeElement).toBe(toolHeading))
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    await user.type(screen.getByRole('textbox', { name: 'Input' }), 'discard on Home navigation')
    await user.click(within(screen.getByRole('navigation', { name: 'Primary' })).getByRole('link', { name: 'Home' }))
    await waitFor(() => expect(document.title).toBe('Home | Jellybox'))
    const homeHeading = within(screen.getByRole('main')).getByRole('heading', { level: 1 })
    await waitFor(() => expect(document.activeElement).toBe(homeHeading))
    await expandToolSuite(user, 'JSON')
    await user.click(within(screen.getByRole('navigation', { name: 'Tool suites' })).getByRole('link', { name: 'JSON' }))
    await screen.findByRole('heading', { name: 'JSON', level: 1 })
    expect((screen.getByRole('textbox', { name: 'Input' }) as HTMLTextAreaElement).value).toBe('')
  })

  it('offers Home and a working JSON link for unknown routes', () => {
    window.history.replaceState(null, '', '/#missing-tool')
    render(<App />)
    const main = within(screen.getByRole('main'))
    expect(main.getByRole('heading', { name: 'Tool not found', level: 1 })).toBeTruthy()
    expect(main.getByRole('link', { name: 'Back to Home' }).getAttribute('href')).toBe('#home')
    expect(main.getByRole('link', { name: 'Open JSON workspace' }).getAttribute('href')).toBe('#json')
    expect(document.title).toBe('Tool not found | Jellybox')
  })
})

describe('recent tools', () => {
  it('navigates between Recent and category overviews without recording categories as tools', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', `/#${catalog.CATEGORY_ROUTES.Data}`)
    render(<App />)
    expect(screen.getByRole('heading', { name: 'Data & formats', level: 1 })).toBeTruthy()
    expect(loadPreferences().preferences.recentTools).toEqual([])
    await user.click(screen.getByRole('link', { name: 'Recent' }))
    await screen.findByRole('heading', { name: 'Recent tools', level: 1 })
    expect(screen.getByRole('heading', { name: 'No recent tools yet' })).toBeTruthy()
    const navigation = within(screen.getByRole('navigation', { name: 'Tool suites' }))
    await user.click(navigation.getByRole('link', { name: 'Text' }))
    await screen.findByRole('heading', { name: 'Text', level: 1 })
    expect(loadPreferences().preferences.recentTools).toEqual([])
    await user.click(navigation.getByRole('link', { name: 'Case converter' }))
    await screen.findByRole('heading', { name: 'Case converter', level: 1 })
    await user.click(screen.getByRole('link', { name: 'Recent' }))
    await screen.findByRole('heading', { name: 'Recent tools', level: 1 })
    expect(within(screen.getByRole('list', { name: 'Recently used tools' })).getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(['#case'])
  })

  it('opens the empty Recent page, with a working browse link and normal navigation focus', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#missing-tool')
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Tools' }))
    await user.click(within(screen.getByRole('navigation', { name: 'Primary' })).getByRole('link', { name: 'Recent' }))
    const heading = await screen.findByRole('heading', { name: 'Recent tools', level: 1 })
    await waitFor(() => expect(document.activeElement).toBe(heading))
    expect(screen.getByRole('button', { name: 'Tools' }).getAttribute('aria-expanded')).toBe('false')
    expect(document.title).toBe('Recent tools | Jellybox')
    expect(screen.getByRole('link', { name: 'Recent' }).getAttribute('aria-current')).toBe('page')
    expect(screen.getByRole('heading', { name: 'No recent tools yet' })).toBeTruthy()
    expect(loadPreferences().preferences.recentTools).toEqual([])
    await user.click(screen.getByRole('link', { name: 'Browse tools' }))
    await waitFor(() => expect(document.title).toBe('Home | Jellybox'))
    expect(loadPreferences().preferences.recentTools).toEqual([])
  })

  it('records opens, reorders repeated tools, reopens fresh workspaces, and persists across reloads', async () => {
    const user = userEvent.setup()
    const start = 1_800_000_000_000
    const clock = vi.spyOn(Date, 'now').mockReturnValue(start)
    window.history.replaceState(null, '', '/#json')
    render(<App />)
    expect(loadPreferences().preferences.recentTools).toEqual([{ id: 'json', lastUsed: start }])
    await user.type(screen.getByRole('textbox', { name: 'Input' }), 'private JSON draft')
    const navigation = within(screen.getByRole('navigation', { name: 'Tool suites' }))
    clock.mockReturnValue(start + 5 * 60_000)
    await user.click(navigation.getByRole('link', { name: 'Base64' }))
    await screen.findByRole('heading', { name: 'Base64', level: 1 })
    await user.type(screen.getByRole('textbox', { name: 'Input' }), 'private Base64 draft')
    clock.mockReturnValue(start + 10 * 60_000)
    await user.click(navigation.getByRole('link', { name: 'JSON' }))
    await screen.findByRole('heading', { name: 'JSON', level: 1 })
    clock.mockReturnValue(start + 15 * 60_000)
    await user.click(screen.getByRole('link', { name: 'Recent' }))
    await screen.findByRole('heading', { name: 'Recent tools', level: 1 })
    const list = screen.getByRole('list', { name: 'Recently used tools' })
    expect(within(list).getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(['#json', '#base64'])
    expect(within(list).getAllByRole('listitem')).toHaveLength(2)
    expect(within(list).getByText('5 minutes ago')).toBeTruthy()
    expect(within(list).getByText('10 minutes ago')).toBeTruthy()
    expect(window.localStorage.getItem(PREFERENCES_KEY)).not.toContain('private')
    await user.click(within(list).getByRole('link', { name: 'Open Base64' }))
    await screen.findByRole('heading', { name: 'Base64', level: 1 })
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Input' }).value).toBe('')
    await user.click(screen.getByRole('link', { name: 'Recent' }))
    await screen.findByRole('heading', { name: 'Recent tools', level: 1 })
    expect(loadPreferences().preferences.recentTools).toEqual([
      { id: 'base64', lastUsed: start + 15 * 60_000 },
      { id: 'json', lastUsed: start + 10 * 60_000 },
    ])
    cleanup()
    render(<App />)
    const restored = within(screen.getByRole('list', { name: 'Recently used tools' }))
    expect(restored.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(['#base64', '#json'])
    expect(restored.getByText('Just now')).toBeTruthy()
    expect(restored.getByText('5 minutes ago')).toBeTruthy()
  })

  it('does not refresh a visit when changing preferences or selecting the already-open tool', async () => {
    const user = userEvent.setup()
    const start = 1_800_000_000_000
    const clock = vi.spyOn(Date, 'now').mockReturnValue(start)
    window.history.replaceState(null, '', '/#json')
    render(<App />)
    clock.mockReturnValue(start + 5 * 60_000)
    await user.click(screen.getByRole('button', { name: 'Switch to dark theme' }))
    await user.click(screen.getByRole('button', { name: 'Add JSON to favorites' }))
    await user.click(within(screen.getByRole('navigation', { name: 'Tool suites' })).getByRole('link', { name: 'JSON' }))
    expect(loadPreferences().preferences.recentTools).toEqual([{ id: 'json', lastUsed: start }])
  })

  it('counts browser Back as a fresh open and ignores Forward to Home', async () => {
    const user = userEvent.setup()
    const start = 1_800_000_000_000
    const clock = vi.spyOn(Date, 'now').mockReturnValue(start)
    window.history.replaceState(null, '', '/#json')
    render(<App />)
    await user.click(within(screen.getByRole('navigation', { name: 'Primary' })).getByRole('link', { name: 'Home' }))
    await waitFor(() => expect(document.title).toBe('Home | Jellybox'))
    clock.mockReturnValue(start + 5 * 60_000)
    act(() => window.history.back())
    await screen.findByRole('heading', { name: 'JSON', level: 1 })
    await waitFor(() => expect(loadPreferences().preferences.recentTools).toEqual([{ id: 'json', lastUsed: start + 5 * 60_000 }]))
    clock.mockReturnValue(start + 10 * 60_000)
    act(() => window.history.forward())
    await waitFor(() => expect(document.title).toBe('Home | Jellybox'))
    expect(loadPreferences().preferences.recentTools).toEqual([{ id: 'json', lastUsed: start + 5 * 60_000 }])
  })

  it('keeps a corrupt-preferences warning visible when automatically recording the initial tool', async () => {
    const user = userEvent.setup()
    window.localStorage.setItem(PREFERENCES_KEY, 'broken')
    window.history.replaceState(null, '', '/#json')
    render(<App />)
    expect(loadPreferences().preferences.recentTools.map((item) => item.id)).toEqual(['json'])
    expect(screen.getByText(/Saved preferences could not be read/)).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Switch to dark theme' }))
    expect(screen.queryByText(/Saved preferences could not be read/)).toBeNull()
  })
})

describe('keyboard shortcuts', () => {
  it.each(['sidebar', '?'])('opens help from %s without replacing the current work', async (trigger) => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#json')
    render(<App />)
    const input = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Input' })
    const draft = '{"private":"keep this draft","count":1}'
    await user.click(input)
    await user.paste(draft)
    await user.click(screen.getByRole('button', { name: 'Run JSON' }))
    const result = await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })
    const output = result.value
    const dialog = screen.getByText('Keyboard shortcuts', { selector: 'h2' }).closest('dialog')!
    // jsdom does not implement showModal.
    dialog.showModal = () => { dialog.open = true }
    if (trigger === 'sidebar') await user.click(screen.getByRole('button', { name: 'Shortcuts' }))
    else await user.keyboard('?')
    const guide = within(screen.getByRole('dialog', { name: 'Keyboard shortcuts' }))
    expect(guide.getByText('Open the first visible match')).toBeTruthy()
    expect(guide.getByRole<HTMLButtonElement>('button', { name: 'Close' }).form?.method).toBe('dialog')
    expect(window.location.hash).toBe('#json')
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Input' }).value).toBe(draft)
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' }).value).toBe(output)
  })

  it.each(['search input', 'textarea', 'select', 'contenteditable'] as const)('does not steal shortcut keys from a focused %s', async (field) => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#json')
    render(<><App /><div role="textbox" aria-label="Editable note" contentEditable tabIndex={0} /></>)
    const search = screen.getByRole<HTMLInputElement>('searchbox', { name: 'Find a tool' })
    await user.type(search, 'number base')
    const input = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Input' })
    const editable = screen.getByRole('textbox', { name: 'Editable note' })
    if (typeof editable.isContentEditable !== 'boolean') {
      Object.defineProperty(editable, 'isContentEditable', { value: true })
    }
    const fields = {
      'search input': search,
      textarea: input,
      select: screen.getByRole('combobox', { name: 'Operation' }),
      contenteditable: editable,
    }
    const target = fields[field]
    await user.click(target)
    if (target === search) await user.keyboard('{End}')
    await user.keyboard('?/{Enter}')
    expect(screen.queryByRole('dialog', { name: 'Keyboard shortcuts' })).toBeNull()
    expect(document.activeElement).toBe(target)
    expect(window.location.hash).toBe('#json')
    expect(search.value).toBe(field === 'search input' ? 'number base?/' : 'number base')
    if (field === 'textarea') expect(input.value).toBe('?/\n')
    if (field === 'contenteditable') expect(editable.textContent).toContain('?/')
  })

  it('ignores modified search and help shortcuts outside editable controls', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#json')
    render(<App />)
    const heading = screen.getByRole('heading', { name: 'JSON', level: 1 })
    heading.focus()
    for (const modifier of ['Control', 'Meta', 'Alt']) {
      await user.keyboard(`{${modifier}>}?/{/${modifier}}`)
      expect(screen.queryByRole('dialog', { name: 'Keyboard shortcuts' })).toBeNull()
      expect(screen.getByRole('button', { name: 'Tools' }).getAttribute('aria-expanded')).toBe('false')
      expect(document.activeElement).toBe(heading)
    }
  })
})

describe('Home Smart Paste', () => {
  function paste(value: string) {
    fireEvent.paste(screen.getByRole('textbox', { name: 'Smart paste router' }), {
      clipboardData: { files: [], getData: (type: string) => type === 'text/plain' ? value : '' },
    })
  }

  it('hands off the original to JSON and its CSV alternative without running either tool or replaying the paste', async () => {
    const user = userEvent.setup()
    const value = '  [{"private":"Ada","n":-0}]  '
    render(<App />)
    paste(value)
    const input = await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Input' })
    expect(input.value).toBe(value)
    expect(window.location.hash).toBe('#json')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Open in JSON to CSV' }))
    await screen.findByRole('heading', { name: 'JSON to CSV', level: 1 })
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Input' }).value).toBe(value)
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect(window.location.hash).toBe('#json-csv')
    expect(JSON.stringify(window.history.state ?? null)).not.toContain('private')
    expect(JSON.stringify(window.localStorage)).not.toContain('private')
    expect(window.sessionStorage.length).toBe(0)
    act(() => window.history.back())
    await screen.findByRole('heading', { name: 'JSON', level: 1 })
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Input' }).value).toBe('')
  })

  it('shows a malformed JSON diagnostic and clears it when the user corrects the paste', async () => {
    render(<App />)
    paste('{"name":"Ada",}')
    expect((await screen.findByRole('alert')).textContent).toBeTruthy()
    const input = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Input' })
    expect(input.value).toBe('{"name":"Ada",}')
    fireEvent.change(input, { target: { value: '{"name":"Ada"}' } })
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('leaves normal paste alone and waits for a choice on ambiguous input', async () => {
    const user = userEvent.setup()
    render(<App />)
    const search = screen.getByRole<HTMLInputElement>('searchbox', { name: 'Find a tool' })
    await user.click(search)
    await user.paste('{"n":1}')
    expect(search.value).toBe('{"n":1}')
    paste('1700000000')
    const router = within(screen.getByRole('region', { name: 'Smart paste router' }))
    expect(router.getByRole('button', { name: 'Open JSON' })).toBeTruthy()
    await user.click(router.getByRole('button', { name: 'Open Timestamp converter' }))
    await screen.findByRole('heading', { name: 'Timestamp converter', level: 1 })
    const input = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Input' })
    expect(input.value).toBe('1700000000')
    await user.click(input)
    await user.paste('{"n":2}')
    expect(window.location.hash).toBe('#timestamp')
  })

  it.each(['a private note', 'x'.repeat(MAX_PASTE_INSPECTION_UNITS + 1)])('retains the entire unmatched or oversized input for manual handoff', async (value) => {
    render(<App />)
    paste(value)
    const router = within(screen.getByRole('region', { name: 'Smart paste router' }))
    expect(router.getByRole('status').textContent).toBeTruthy()
    expect(router.getByRole<HTMLTextAreaElement>('textbox').value).toBe(value)
    const picker = router.getByLabelText('Choose a local tool')
    expect(within(picker).queryByRole('option', { name: 'PDF merge' })).toBeNull()
    fireEvent.change(picker, { target: { value: 'counts' } })
    fireEvent.click(router.getByRole('button', { name: 'Open with paste' }))
    expect((await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Input' })).value).toBe(value)
    expect(window.location.hash).toBe('#counts')
  })
})

describe('workspace interactions and privacy', () => {
  beforeEach(() => window.history.replaceState(null, '', '/#json'))

  it.each([
    ['PDF merge', 'Merge PDFs on server'],
    ['PDF extract', 'Extract pages on server'],
    ['PDF reorder', 'Reorder pages on server'],
  ])('separately labels %s as a native server workspace while keeping the incumbent browser tools', async (name, action) => {
    const user = userEvent.setup()
    const fetch = vi.spyOn(globalThis, 'fetch')
    render(<App />)
    const navigation = within(screen.getByRole('navigation', { name: 'Tool suites' }))
    for (const suite of navigation.getAllByRole('button')) {
      if (suite.getAttribute('aria-expanded') === 'false') await user.click(suite)
    }
    const links = visibleToolLinks()
    expect(links.map((link) => link.getAttribute('href')?.slice(1)).sort()).toEqual(catalog.TOOLS.map((tool) => tool.id).sort())
    expect(screen.getByText('Browser · Local only')).toBeTruthy()
    await user.click(screen.getByRole('link', { name }))
    await screen.findByRole('heading', { name, level: 1 })
    expect(navigation.getByRole('button', { name: 'Native PDF (server)' }).getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByRole('region', { name: 'PDF source files' })).toBeTruthy()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: action }).disabled).toBe(true)
    expect(screen.getByText('Processed on this server')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Browser · Local only' })).toBeNull()
    expect(screen.getByRole('heading', { name: 'Before you upload' })).toBeTruthy()
    expect(fetch).not.toHaveBeenCalled()
    await expandToolSuite(user, 'JSON')
    await user.click(navigation.getByRole('link', { name: 'JSON' }))
    await screen.findByRole('heading', { name: 'JSON', level: 1 })
    expect(screen.getByText('Browser · Local only')).toBeTruthy()
    expect(screen.queryByText('Processed on this server')).toBeNull()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('runs a tool and clears stale output on input or option changes', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Run JSON' }))
    expect((await screen.findByRole('textbox', { name: 'Result text' }) as HTMLTextAreaElement).value).toContain('"project": "Jellybox"')
    await user.type(screen.getByRole('textbox', { name: 'Input' }), ' ')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Run JSON' }))
    await screen.findByRole('textbox', { name: 'Result text' })
    await user.selectOptions(screen.getByRole('combobox', { name: 'Operation' }), 'minify')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
  })

  it('reports invalid input, focuses the error, and does not show success output', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.type(screen.getByRole('textbox', { name: 'Input' }), 'not JSON')
    await user.click(screen.getByRole('button', { name: 'Run JSON' }))
    const error = await screen.findByRole('alert')
    expect(error.textContent).toContain('Invalid JSON')
    expect(document.activeElement).toBe(error)
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
  })

  it('persists favorites, theme, and recent tool metadata but never content or search terms', async () => {
    const user = userEvent.setup()
    render(<App />)
    const secret = 'private-input-4739'
    await user.type(screen.getByRole('textbox', { name: 'Input' }), secret)
    await user.click(screen.getByRole('button', { name: 'Add JSON to favorites' }))
    await user.type(screen.getByRole('searchbox', { name: 'Find a tool' }), 'JSON')
    await user.click(screen.getByRole('button', { name: /Switch to .* theme/ }))
    const saved = window.localStorage.getItem(PREFERENCES_KEY)
    expect(saved).not.toContain(secret)
    expect(saved).not.toContain('JSON')
    expect(Object.keys(JSON.parse(saved ?? '{}'))).toEqual(['theme', 'favorites', 'recentTools', 'explicitRunButton'])
    expect(JSON.parse(saved ?? '{}').favorites).toEqual(['json'])
    expect(JSON.parse(saved ?? '{}').recentTools).toEqual([{ id: 'json', lastUsed: expect.any(Number) }])
    expect(window.localStorage.length).toBe(1)
  })

  it('discovers real tools and discards input when navigating away and back', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.type(screen.getByRole('textbox', { name: 'Input' }), 'discard me')
    await user.type(screen.getByRole('searchbox', { name: 'Find a tool' }), 'timestamp')
    expect(screen.getByRole('link', { name: 'UUID generator' })).toBeTruthy()
    expect(screen.queryByRole('link', { name: 'JSON' })).toBeNull()
    await user.click(screen.getByRole('link', { name: 'Timestamp converter' }))
    await screen.findByRole('heading', { name: 'Timestamp converter', level: 1 })
    expect((screen.getByRole('textbox', { name: 'Input' }) as HTMLTextAreaElement).value).toBe('')
    await user.clear(screen.getByRole('searchbox', { name: 'Find a tool' }))
    await expandToolSuite(user, 'JSON')
    await user.click(screen.getByRole('link', { name: 'JSON' }))
    await screen.findByRole('heading', { name: 'JSON', level: 1 })
    expect((screen.getByRole('textbox', { name: 'Input' }) as HTMLTextAreaElement).value).toBe('')
  })

  it.each([
    ['Image resize', 'Image input'],
    ['Image convert', 'Image input'],
    ['Image compress', 'Image input'],
    ['Image crop', 'Image input'],
    ['Image rotate', 'Image input'],
    ['CSV workspace', 'CSV file input'],
    ['ZIP creator', 'ZIP source files'],
    ['ZIP extractor', 'ZIP file input'],
  ])('opens %s in its local-file workspace and discards prior text input', async (name, inputRegion) => {
    const user = userEvent.setup()
    render(<App />)
    await user.type(screen.getByRole('textbox', { name: 'Input' }), 'discard on file navigation')
    await expandToolSuite(user, name)
    await user.click(screen.getByRole('link', { name }))
    await screen.findByRole('heading', { name, level: 1 })
    expect(screen.getByRole('region', { name: inputRegion }).querySelector('input[type="file"]')).not.toBeNull()
    expect(screen.queryByRole('textbox', { name: 'Input' })).toBeNull()
    await expandToolSuite(user, 'JSON')
    await user.click(screen.getByRole('link', { name: 'JSON' }))
    await screen.findByRole('heading', { name: 'JSON', level: 1 })
    expect((screen.getByRole('textbox', { name: 'Input' }) as HTMLTextAreaElement).value).toBe('')
  })

  it.each([
    ['Regex tester', 'Test text'],
    ['Line diff', 'Before text'],
  ])('opens %s in its worker-backed text workspace and clears prior inputs', async (name, inputLabel) => {
    const user = userEvent.setup()
    render(<App />)
    await user.type(screen.getByRole('textbox', { name: 'Input' }), 'discard on text navigation')
    await expandToolSuite(user, name)
    await user.click(screen.getByRole('link', { name }))
    await screen.findByRole('heading', { name, level: 1 })
    expect(screen.queryByRole('textbox', { name: 'Input' })).toBeNull()
    await user.type(screen.getByRole('textbox', { name: inputLabel }), 'discard this input too')
    await expandToolSuite(user, 'JSON')
    await user.click(screen.getByRole('link', { name: 'JSON' }))
    await screen.findByRole('heading', { name: 'JSON', level: 1 })
    expect((screen.getByRole('textbox', { name: 'Input' }) as HTMLTextAreaElement).value).toBe('')
    await expandToolSuite(user, name)
    await user.click(screen.getByRole('link', { name }))
    await screen.findByRole('heading', { name, level: 1 })
    expect((screen.getByRole('textbox', { name: inputLabel }) as HTMLTextAreaElement).value).toBe('')
  })

  it('does not replace blank generation fields with defaults', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#uuid')
    render(<App />)
    await user.clear(screen.getByRole('spinbutton', { name: 'Quantity' }))
    await user.click(screen.getByRole('button', { name: 'Generate UUIDs' }))
    expect((await screen.findByRole('alert')).textContent).toContain('whole number')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
  })

  it('keeps the result available and explains manual copying when clipboard permission fails', async () => {
    const user = userEvent.setup()
    const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new DOMException('Permission denied.', 'NotAllowedError'))
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Run JSON' }))
    const output = await screen.findByRole('textbox', { name: 'Result text' })
    await user.click(screen.getByRole('button', { name: 'Copy' }))
    expect((await screen.findByRole('alert')).textContent).toContain('copy it with your keyboard')
    expect(screen.getByRole('textbox', { name: 'Result text' })).toBe(output)
    clipboard.mockResolvedValue()
    await user.click(screen.getByRole('button', { name: 'Copy' }))
    expect(clipboard).toHaveBeenLastCalledWith((output as HTMLTextAreaElement).value)
    expect(await screen.findByText('Result copied to your clipboard.')).toBeTruthy()
  })

  it('does not publish an async hash result for input that has changed', async () => {
    const user = userEvent.setup()
    let finish: ((result: catalog.ToolResult) => void) | undefined
    vi.spyOn(catalog, 'runTool').mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    const hashTool = catalog.TOOLS.find((tool) => tool.id === 'hash')
    if (!hashTool) throw new Error('Hash workspace is missing')
    render(<ToolWorkspace tool={hashTool} explicitRunButton />, { wrapper: WorkspaceNavigationProvider })
    await user.type(screen.getByRole('textbox', { name: 'Input' }), 'old input')
    await user.click(screen.getByRole('button', { name: 'Calculate hash' }))
    await user.type(screen.getByRole('textbox', { name: 'Input' }), ' changed')
    await act(async () => { finish?.({ text: 'stale hash', message: 'Old result' }) })
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect(screen.getByText('No result yet')).toBeTruthy()
  })

  it.each([false, true])('guards a pending HMAC result completed while navigating to native PDF (prevented: %s)', async (prevented) => {
    const user = userEvent.setup()
    let finish: ((result: catalog.ToolResult) => void) | undefined
    vi.spyOn(catalog, 'runTool').mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    const fetch = vi.spyOn(globalThis, 'fetch')
    window.history.replaceState(null, '', '/#hmac')
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Use public example' }))
    await user.click(screen.getByRole('button', { name: 'Generate HMAC' }))
    await expandToolSuite(user, 'PDF merge')
    const link = screen.getByRole('link', { name: 'PDF merge' })
    link.addEventListener('click', () => finish?.({ text: 'guarded MAC', message: 'HMAC complete' }), { once: true })
    if (prevented) window.addEventListener('click', (event) => event.preventDefault(), { once: true })
    fireEvent.click(link)
    if (prevented) {
      expect((await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })).value).toBe('guarded MAC')
      expect(window.location.hash).toBe('#hmac')
    } else {
      await screen.findByRole('heading', { name: 'PDF merge', level: 1 })
      expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
      expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Merge PDFs on server' }).disabled).toBe(true)
    }
    expect(fetch).not.toHaveBeenCalled()
  })

  it('shows a real QR preview, explains export failures, and clears it when the payload changes', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#qr')
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Generate QR code' }))
    expect(await screen.findByRole('img', { name: 'Generated QR code' })).toBeTruthy()
    vi.spyOn(qrTools, 'qrPngBlob').mockRejectedValueOnce(new Error('PNG canvas unavailable. Download SVG instead.'))
    await user.click(screen.getByRole('button', { name: 'PNG' }))
    expect((await screen.findByRole('alert')).textContent).toContain('Download SVG instead')
    expect(screen.getByRole('img', { name: 'Generated QR code' })).toBeTruthy()
    await user.selectOptions(screen.getByRole('combobox', { name: 'Export size' }), '256')
    expect(screen.queryByRole('img', { name: 'Generated QR code' })).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    expect((screen.getByRole('button', { name: 'SVG' }) as HTMLButtonElement).disabled).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Generate QR code' }))
    await screen.findByRole('img', { name: 'Generated QR code' })
    await user.type(screen.getByRole('textbox', { name: 'Input' }), 'changed')
    expect(screen.queryByRole('img', { name: 'Generated QR code' })).toBeNull()
  })

  it('resets units when switching measurements and preserves an explicit zero input', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#units')
    render(<App />)
    const from = screen.getByRole('combobox', { name: 'From unit' }) as HTMLSelectElement
    const lengthUnit = from.value
    await user.selectOptions(screen.getByRole('combobox', { name: 'Measurement' }), 'mass')
    expect(from.value).not.toBe(lengthUnit)
    await user.selectOptions(screen.getByRole('combobox', { name: 'To unit' }), from.value)
    await user.type(screen.getByRole('textbox', { name: 'Input' }), '0')
    await user.click(screen.getByRole('button', { name: 'Convert units' }))
    expect((await screen.findByRole('textbox', { name: 'Result text' }) as HTMLTextAreaElement).value).toMatch(/^0 /)
    await user.selectOptions(screen.getByRole('combobox', { name: 'Measurement' }), 'temperature')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
  })

  it('discovers and runs the signed number-base converter with exact copyable output', async () => {
    const user = userEvent.setup()
    const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    render(<App />)
    await user.type(screen.getByRole('searchbox', { name: 'Find a tool' }), 'number base')
    const link = screen.getByRole('link', { name: 'Number base converter' })
    const suite = within(link.closest('.nav-group') as HTMLElement).getByRole('button', { name: catalog.CATEGORY_META.Data.label })
    expect(suite.getAttribute('aria-expanded')).toBe('true')
    expect(document.getElementById(suite.getAttribute('aria-controls') ?? '')?.contains(link)).toBe(true)
    await user.click(link)
    await screen.findByRole('heading', { name: 'Number base converter', level: 1 })
    expect((screen.getByRole('spinbutton', { name: 'Source base' }) as HTMLInputElement).value).toBe('10')
    expect((screen.getByRole('spinbutton', { name: 'Target base' }) as HTMLInputElement).value).toBe('16')
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Convert integer' }))
    expect((await screen.findByRole('textbox', { name: 'Result text' }) as HTMLTextAreaElement).value).toBe('-3f2')
    await user.clear(screen.getByRole('textbox', { name: 'Input' }))
    await user.paste('-9007199254740993')
    await user.click(screen.getByRole('button', { name: 'Convert integer' }))
    expect((await screen.findByRole('textbox', { name: 'Result text' }) as HTMLTextAreaElement).value).toBe('-20000000000001')
    await user.click(screen.getByRole('button', { name: 'Copy' }))
    expect(clipboard).toHaveBeenLastCalledWith('-20000000000001')
    expect((screen.getByRole('button', { name: 'Download' }) as HTMLButtonElement).disabled).toBe(false)
    expect(window.location.hash).toBe('#number-base')
    expect(window.history.state ?? null).toBeNull()
    expect(window.localStorage.getItem(PREFERENCES_KEY)).not.toContain('9007199254740993')
    expect(window.localStorage.getItem(PREFERENCES_KEY)).not.toContain('20000000000001')
  })

  it('clears number-base output and export actions when either base or the input changes', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#number-base')
    render(<App />)
    await user.type(screen.getByRole('textbox', { name: 'Input' }), '255')
    await user.click(screen.getByRole('button', { name: 'Convert integer' }))
    expect((await screen.findByRole('textbox', { name: 'Result text' }) as HTMLTextAreaElement).value).toBe('ff')
    await user.clear(screen.getByRole('spinbutton', { name: 'Target base' }))
    await user.type(screen.getByRole('spinbutton', { name: 'Target base' }), '2')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect((screen.getByRole('button', { name: 'Copy' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: 'Download' }) as HTMLButtonElement).disabled).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Convert integer' }))
    expect((await screen.findByRole('textbox', { name: 'Result text' }) as HTMLTextAreaElement).value).toBe('11111111')
    await user.clear(screen.getByRole('spinbutton', { name: 'Source base' }))
    await user.type(screen.getByRole('spinbutton', { name: 'Source base' }), '16')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect((screen.getByRole('textbox', { name: 'Input' }) as HTMLTextAreaElement).value).toBe('255')
    await user.click(screen.getByRole('button', { name: 'Convert integer' }))
    expect((await screen.findByRole('textbox', { name: 'Result text' }) as HTMLTextAreaElement).value).toBe('1001010101')
    await user.type(screen.getByRole('textbox', { name: 'Input' }), '0')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
  })

  it('reports invalid number-base digits and blank or out-of-range base fields without a result', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#number-base')
    render(<App />)
    await user.type(screen.getByRole('textbox', { name: 'Input' }), '102')
    await user.clear(screen.getByRole('spinbutton', { name: 'Source base' }))
    await user.click(screen.getByRole('button', { name: 'Convert integer' }))
    expect((await screen.findByRole('alert')).textContent).toContain('Source base must be a whole number from 2 to 36')
    expect(document.activeElement).toBe(screen.getByRole('alert'))
    await user.type(screen.getByRole('spinbutton', { name: 'Source base' }), '2')
    expect(screen.queryByRole('alert')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Convert integer' }))
    expect((await screen.findByRole('alert')).textContent).toContain('Invalid digit for source base 2')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    await user.clear(screen.getByRole('spinbutton', { name: 'Target base' }))
    await user.click(screen.getByRole('button', { name: 'Convert integer' }))
    expect((await screen.findByRole('alert')).textContent).toContain('Target base must be a whole number from 2 to 36')
    await user.type(screen.getByRole('spinbutton', { name: 'Target base' }), '37')
    await user.click(screen.getByRole('button', { name: 'Convert integer' }))
    expect((await screen.findByRole('alert')).textContent).toContain('Target base must be a whole number from 2 to 36')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect((screen.getByRole('button', { name: 'Download' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('does not download a pending QR export after the payload has changed', async () => {
    const user = userEvent.setup()
    let finish: ((blob: Blob) => void) | undefined
    vi.spyOn(qrTools, 'qrPngBlob').mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    const original = URL.createObjectURL
    const createUrl = vi.fn(() => 'blob:stale-export')
    URL.createObjectURL = createUrl
    try {
      window.history.replaceState(null, '', '/#qr')
      render(<App />)
      await user.click(screen.getByRole('button', { name: 'Use example' }))
      await user.click(screen.getByRole('button', { name: 'Generate QR code' }))
      await screen.findByRole('img', { name: 'Generated QR code' })
      await user.click(screen.getByRole('button', { name: 'PNG' }))
      await user.type(screen.getByRole('textbox', { name: 'Input' }), 'changed')
      await act(async () => { finish?.(new Blob(['png'], { type: 'image/png' })) })
      expect(createUrl).not.toHaveBeenCalled()
      expect(screen.queryByText('Download requested. Check your browser downloads.')).toBeNull()
      expect(screen.queryByRole('img', { name: 'Generated QR code' })).toBeNull()
    } finally {
      if (original) URL.createObjectURL = original
      else Reflect.deleteProperty(URL, 'createObjectURL')
    }
  })

  it.each([false, true])('guards a pending QR export completed inside a navigation click (prevented: %s)', async (prevented) => {
    const user = userEvent.setup()
    let finish: ((blob: Blob) => void) | undefined
    vi.spyOn(qrTools, 'qrPngBlob').mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    const originalCreate = URL.createObjectURL
    const originalRevoke = URL.revokeObjectURL
    const createUrl = vi.fn(() => 'blob:navigation-qr')
    URL.createObjectURL = createUrl
    URL.revokeObjectURL = vi.fn()
    const nativeClick = HTMLAnchorElement.prototype.click
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      if (!this.download) nativeClick.call(this)
    })
    try {
      window.history.replaceState(null, '', '/#qr')
      render(<App />)
      await user.click(screen.getByRole('button', { name: 'Use example' }))
      await user.click(screen.getByRole('button', { name: 'Generate QR code' }))
      await screen.findByRole('img', { name: 'Generated QR code' })
      await user.click(screen.getByRole('button', { name: 'PNG' }))
      await expandToolSuite(user, 'JSON')
      const link = screen.getByRole('link', { name: 'JSON' })
      link.addEventListener('click', () => finish?.(new Blob(['png'], { type: 'image/png' })), { once: true })
      if (prevented) window.addEventListener('click', (event) => event.preventDefault(), { once: true })
      fireEvent.click(link)
      if (prevented) {
        await waitFor(() => expect(createUrl).toHaveBeenCalledOnce())
        expect(screen.getByRole('img', { name: 'Generated QR code' })).toBeTruthy()
        expect(window.location.hash).toBe('#qr')
      } else {
        await screen.findByRole('heading', { name: 'JSON', level: 1 })
        expect(createUrl).not.toHaveBeenCalled()
      }
    } finally {
      if (originalCreate) URL.createObjectURL = originalCreate
      else Reflect.deleteProperty(URL, 'createObjectURL')
      if (originalRevoke) URL.revokeObjectURL = originalRevoke
      else Reflect.deleteProperty(URL, 'revokeObjectURL')
    }
  })

  it('respects input invalidation before the shared result panel rerenders', async () => {
    const user = userEvent.setup()
    let finish: ((blob: Blob) => void) | undefined
    let current = true
    vi.spyOn(qrTools, 'qrPngBlob').mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    const original = URL.createObjectURL
    const createUrl = vi.fn(() => 'blob:invalidated-export')
    URL.createObjectURL = createUrl
    try {
      render(<ResultPanel
        result={{ text: '', message: 'Generated locally.', qr: qrTools.generateQr('pending result', 256) }}
        busy={false}
        glyph="QR"
        placeholder="Generate a QR code."
        downloadName="jellybox-qr.svg"
        outputKind="qr"
        isCurrentResult={() => current}
      />, { wrapper: WorkspaceNavigationProvider })
      await user.click(screen.getByRole('button', { name: 'PNG' }))
      expect(finish).toBeTypeOf('function')
      current = false
      await act(async () => { finish?.(new Blob(['png'], { type: 'image/png' })) })
      expect(createUrl).not.toHaveBeenCalled()
      expect(screen.queryByText('Download requested. Check your browser downloads.')).toBeNull()
    } finally {
      if (original) URL.createObjectURL = original
      else Reflect.deleteProperty(URL, 'createObjectURL')
    }
  })

  it('releases completed QR download URLs when the shared result panel unmounts', async () => {
    vi.spyOn(qrTools, 'qrPngBlob').mockResolvedValueOnce(new Blob(['png'], { type: 'image/png' }))
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const originalCreate = URL.createObjectURL
    const originalRevoke = URL.revokeObjectURL
    const createUrl = vi.fn(() => 'blob:owned-qr-export')
    const revokeUrl = vi.fn()
    URL.createObjectURL = createUrl
    URL.revokeObjectURL = revokeUrl
    try {
      const view = render(<ResultPanel
        result={{ text: '', message: 'Generated locally.', qr: qrTools.generateQr('owned download', 256) }}
        busy={false}
        glyph="QR"
        placeholder="Generate a QR code."
        downloadName="jellybox-qr.svg"
        outputKind="qr"
      />, { wrapper: WorkspaceNavigationProvider })
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'PNG' })) })
      expect(createUrl).toHaveBeenCalledOnce()
      expect(revokeUrl).not.toHaveBeenCalled()
      view.unmount()
      expect(revokeUrl).toHaveBeenCalledWith('blob:owned-qr-export')
    } finally {
      cleanup()
      if (originalCreate) URL.createObjectURL = originalCreate
      else Reflect.deleteProperty(URL, 'createObjectURL')
      if (originalRevoke) URL.revokeObjectURL = originalRevoke
      else Reflect.deleteProperty(URL, 'revokeObjectURL')
    }
  })

  it('labels JWT output unverified, preserves numeric spelling, and keeps token content inert and out of storage/routes', async () => {
    const user = userEvent.setup()
    const base64url = (text: string) => encodeBase64(text).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
    const token = `${base64url('{"alg":"none"}')}.${base64url('{"sub":"caf\u00e9","n":9007199254740993,"picture":"https://example.test/never-fetch","markup":"<img src=x onerror=alert(1)>"}')}.`
    window.history.replaceState(null, '', '/#jwt')
    render(<App />)
    await user.click(screen.getByRole('textbox', { name: 'Input' }))
    await user.paste(token)
    await user.click(screen.getByRole('button', { name: 'Decode JWT' }))
    const output = (await screen.findByRole('textbox', { name: 'Result text' }) as HTMLTextAreaElement).value
    expect(output).toContain('"unverified": true')
    expect(output).toContain('9007199254740993')
    expect(output).toContain('caf\u00e9')
    expect(JSON.parse(output).claims.markup).toBe('<img src=x onerror=alert(1)>')
    expect(document.querySelector('img, iframe')).toBeNull()
    expect(window.location.hash).toBe('#jwt')
    expect(window.localStorage.getItem(PREFERENCES_KEY)).not.toContain(token)
    expect(window.localStorage.getItem(PREFERENCES_KEY)).not.toContain('never-fetch')
    expect(window.history.state).toBeNull()
    expect(screen.getByText('Unverified content.')).toBeTruthy()
  })

  it('converts YAML in both directions and clears output on direction changes', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#yaml')
    render(<App />)
    await user.click(screen.getByRole('textbox', { name: 'Input' }))
    await user.paste('a: 1\na: 2')
    await user.click(screen.getByRole('button', { name: 'Convert document' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/unique|Duplicate/i)
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Convert document' }))
    expect(JSON.parse((await screen.findByRole('textbox', { name: 'Result text' }) as HTMLTextAreaElement).value).project).toBe('Jellybox')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Conversion' }), 'json-to-yaml')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Convert document' }))
    expect((await screen.findByRole('textbox', { name: 'Result text' }) as HTMLTextAreaElement).value).toContain('project: Jellybox')
  })

  it('recovers explicitly from unavailable or corrupt preference storage', async () => {
    window.localStorage.setItem(PREFERENCES_KEY, 'broken')
    expect(loadPreferences().notice).toContain('could not be read')
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('Denied', 'SecurityError') })
    expect(savePreferences({ theme: 'light', favorites: [], recentTools: [], explicitRunButton: false })).toContain('could not save')
    render(<App />)
    await waitFor(() => expect(screen.getByText(/This browser could not save preferences/)).toBeTruthy())
  })
})
