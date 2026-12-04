// @vitest-environment jsdom
import { createRef } from 'react'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CATEGORIES, CATEGORY_FEATURED_TOOL_IDS, CATEGORY_META, CATEGORY_ROUTES, FEATURED_TOOL_IDS, QUICK_LAUNCH_TOOL_IDS, TOOLS } from '../tools/catalog'
import { NATIVE_PDF_TOOLS } from '../native-pdf/catalog'
import { HomeScreen } from './HomeScreen'

afterEach(cleanup)

function directory() {
  return within(screen.getByRole('region', { name: 'All tools' }))
}

function directoryNames() {
  return directory().getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent)
}

describe('Home screen', () => {
  it('links every category from Home', () => {
    render(<HomeScreen favorites={[]} onToggleFavorite={vi.fn()} onOpenPaste={vi.fn()} />)
    const categories = within(screen.getByRole('region', { name: 'Browse categories' }))
    for (const category of CATEGORIES) {
      expect(categories.getByRole('link', { name: CATEGORY_META[category].label }).getAttribute('href'))
        .toBe(`#${CATEGORY_ROUTES[category]}`)
    }
  })

  it.each(CATEGORIES)('scopes the %s directory and featured selection to its category', (category) => {
    render(<HomeScreen category={category} favorites={[]} onToggleFavorite={vi.fn()} onOpenPaste={vi.fn()} />)
    const tools = TOOLS.filter((tool) => tool.category === category)
    expect(directoryNames()).toEqual(tools.map((tool) => tool.name))
    const featured = within(screen.getByRole('region', { name: 'Featured tools' }))
    const featuredIds = CATEGORY_FEATURED_TOOL_IDS[category]
    expect(featured.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(featuredIds.map((id) => `#${id}`))
    expect(featuredIds.every((id) => tools.some((tool) => tool.id === id))).toBe(true)
    expect(screen.getByText(CATEGORY_META[category].blurb)).toBeTruthy()
    expect(screen.queryByRole('group', { name: 'Filter by suite' })).toBeNull()
    expect(screen.queryByRole('region', { name: 'Quick launch' })).toBeNull()
  })

  it('keeps category search, sorting, empty-state recovery, and favorites within the category', async () => {
    const user = userEvent.setup()
    const onToggleFavorite = vi.fn()
    const tools = TOOLS.filter((tool) => tool.category === 'Text')
    render(<HomeScreen category="Text" favorites={['cleanup']} onToggleFavorite={onToggleFavorite} onOpenPaste={vi.fn()} />)
    await user.click(directory().getByRole('button', { name: 'Remove Text cleanup from favorites' }))
    expect(onToggleFavorite).toHaveBeenCalledExactlyOnceWith('cleanup')
    await user.click(directory().getByRole('button', { name: 'A–Z' }))
    expect(directoryNames()).toEqual(tools.map((tool) => tool.name).sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase(), 'en')))
    const filter = directory().getByRole('searchbox')
    await user.type(filter, '  CLEANUP  ')
    expect(directoryNames()).toEqual(['Text cleanup'])
    await user.clear(filter)
    await user.type(filter, 'no-such-tool')
    expect(directory().queryAllByRole('article')).toHaveLength(0)
    await user.click(directory().getByRole('button', { name: 'Clear filters' }))
    expect(directoryNames()).toEqual(tools.map((tool) => tool.name))
    expect(directory().getByRole('status').textContent).toBe(`Showing ${tools.length} of ${tools.length} tools`)
    expect(document.activeElement).toBe(filter)
  })

  it('renders one focusable page heading and every real tool in catalog order', () => {
    const headingRef = createRef<HTMLHeadingElement>()
    render(<HomeScreen favorites={[]} onToggleFavorite={vi.fn()} onOpenPaste={vi.fn()} headingRef={headingRef} />)

    const heading = screen.getByRole('heading', { level: 1, name: 'Browser workbench' })
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(heading.getAttribute('tabindex')).toBe('-1')
    expect(headingRef.current).toBe(heading)
    expect(directory().getAllByRole('article')).toHaveLength(TOOLS.length)
    expect(directoryNames()).toEqual(TOOLS.map((tool) => tool.name))
    expect(directory().getByRole('status').textContent).toBe(`Showing ${TOOLS.length} of ${TOOLS.length} tools`)
    expect(screen.getByText(`${TOOLS.length - NATIVE_PDF_TOOLS.length} browser tools process locally, with optional file copies in Settings. The ${NATIVE_PDF_TOOLS.length} native PDF tools send files to this Jellybox server only after consent.`)).toBeTruthy()
    expect(screen.queryByText('No network requests')).toBeNull()
  })

  it('links featured and quick-launch cards to their real workspaces', () => {
    render(<HomeScreen favorites={[]} onToggleFavorite={vi.fn()} onOpenPaste={vi.fn()} />)
    const featured = within(screen.getByRole('region', { name: 'Featured tools' }))
    const quick = within(screen.getByRole('region', { name: 'Quick launch' }))

    expect(featured.getAllByRole('link').map((link) => link.getAttribute('href')))
      .toEqual(FEATURED_TOOL_IDS.map((id) => `#${id}`))
    expect(quick.getAllByRole('link').map((link) => link.getAttribute('href')))
      .toEqual(QUICK_LAUNCH_TOOL_IDS.map((id) => `#${id}`))
    for (const tool of TOOLS) {
      if (FEATURED_TOOL_IDS.includes(tool.id)) {
        expect(featured.getByRole('link', { name: `Open ${tool.name}` }).getAttribute('href')).toBe(`#${tool.id}`)
      }
      if (QUICK_LAUNCH_TOOL_IDS.includes(tool.id)) {
        expect(quick.getByRole('link', { name: tool.name }).getAttribute('href')).toBe(`#${tool.id}`)
      }
      expect(directory().getByRole('link', { name: `Open ${tool.name}` }).getAttribute('href')).toBe(`#${tool.id}`)
    }
    for (const link of screen.getAllByRole('link')) expect(link.hasAttribute('data-workspace-navigation')).toBe(true)
  })

  it('filters by suite and restores all tools with the All chip', async () => {
    const user = userEvent.setup()
    render(<HomeScreen favorites={[]} onToggleFavorite={vi.fn()} onOpenPaste={vi.fn()} />)
    const images = directory().getByRole('button', { name: CATEGORY_META.Images.label })

    await user.click(images)
    expect(images.getAttribute('aria-pressed')).toBe('true')
    expect(directoryNames()).toEqual(TOOLS.filter((tool) => tool.category === 'Images').map((tool) => tool.name))
    expect(directory().getByRole('status').textContent).toBe(`Showing ${TOOLS.filter((tool) => tool.category === 'Images').length} of ${TOOLS.length} tools`)

    const all = directory().getByRole('button', { name: 'All' })
    await user.click(all)
    expect(all.getAttribute('aria-pressed')).toBe('true')
    expect(images.getAttribute('aria-pressed')).toBe('false')
    expect(directory().getAllByRole('article')).toHaveLength(TOOLS.length)
  })

  it('sorts A–Z without changing recommended catalog order', async () => {
    const user = userEvent.setup()
    render(<HomeScreen favorites={[]} onToggleFavorite={vi.fn()} onOpenPaste={vi.fn()} />)
    const alphabetical = directory().getByRole('button', { name: 'A–Z' })

    await user.click(alphabetical)
    expect(alphabetical.getAttribute('aria-pressed')).toBe('true')
    expect(directoryNames()).toEqual(TOOLS.map((tool) => tool.name).sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase(), 'en')))

    await user.click(directory().getByRole('button', { name: 'Recommended' }))
    expect(alphabetical.getAttribute('aria-pressed')).toBe('false')
    expect(directoryNames()).toEqual(TOOLS.map((tool) => tool.name))
  })

  it('matches text case-insensitively and clears it with Escape', async () => {
    const user = userEvent.setup()
    render(<HomeScreen favorites={[]} onToggleFavorite={vi.fn()} onOpenPaste={vi.fn()} />)
    const filter = directory().getByRole('searchbox', { name: `Filter ${TOOLS.length} tools` })

    await user.type(filter, '  jWt  ')
    expect(directoryNames()).toEqual(['JWT decoder'])
    expect(directory().getByRole('status').textContent).toBe(`Showing 1 of ${TOOLS.length} tools`)
    await user.keyboard('{Escape}')
    expect((filter as HTMLInputElement).value).toBe('')
    expect(document.activeElement).toBe(filter)
    expect(directory().getAllByRole('article')).toHaveLength(TOOLS.length)
  })

  it('offers an empty state and clears text, suite, and sorting together', async () => {
    const user = userEvent.setup()
    render(<HomeScreen favorites={[]} onToggleFavorite={vi.fn()} onOpenPaste={vi.fn()} />)
    const filter = directory().getByRole('searchbox', { name: `Filter ${TOOLS.length} tools` })

    await user.click(directory().getByRole('button', { name: 'A–Z' }))
    await user.click(directory().getByRole('button', { name: 'Images' }))
    await user.type(filter, 'no-such-tool')
    expect(directory().queryAllByRole('article')).toHaveLength(0)
    expect(directory().getByRole('heading', { name: 'No matching tools' })).toBeDefined()
    expect(directory().getByRole('status').textContent).toBe(`Showing 0 of ${TOOLS.length} tools`)

    await user.click(directory().getByRole('button', { name: 'Clear filters' }))
    expect((filter as HTMLInputElement).value).toBe('')
    expect(document.activeElement).toBe(filter)
    expect(directory().getByRole('button', { name: 'All' }).getAttribute('aria-pressed')).toBe('true')
    expect(directory().getByRole('button', { name: 'Recommended' }).getAttribute('aria-pressed')).toBe('true')
    expect(directoryNames()).toEqual(TOOLS.map((tool) => tool.name))
  })

  it('calls the favorite callback and reflects the controlled favorite state', async () => {
    const user = userEvent.setup()
    const onToggleFavorite = vi.fn()
    const { rerender } = render(<HomeScreen favorites={[]} onToggleFavorite={onToggleFavorite} onOpenPaste={vi.fn()} />)
    const add = directory().getByRole('button', { name: 'Add JSON to favorites' })

    expect(add.getAttribute('aria-pressed')).toBe('false')
    await user.click(add)
    expect(onToggleFavorite).toHaveBeenCalledExactlyOnceWith('json')

    rerender(<HomeScreen favorites={['json']} onToggleFavorite={onToggleFavorite} onOpenPaste={vi.fn()} />)
    const remove = directory().getByRole('button', { name: 'Remove JSON from favorites' })
    expect(remove.getAttribute('aria-pressed')).toBe('true')
    await user.click(remove)
    expect(onToggleFavorite).toHaveBeenNthCalledWith(2, 'json')
  })

  it('keeps the previous paste when the clipboard has a file instead of plain text', () => {
    const onOpenPaste = vi.fn()
    render(<HomeScreen favorites={[]} onToggleFavorite={vi.fn()} onOpenPaste={onOpenPaste} />)
    const box = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Smart paste router' })
    fireEvent.paste(box, { clipboardData: { files: [], getData: () => 'Ada,Grace' } })
    fireEvent.paste(box, { clipboardData: { files: [new File([''], 'note.txt')], getData: () => '' } })
    expect(screen.getByRole('alert').textContent).toContain('plain text')
    expect(box.value).toBe('Ada,Grace')
    expect(onOpenPaste).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Clear paste' }))
    expect(box.value).toBe('')
    expect(document.activeElement).toBe(box)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('keeps the Most used placeholder disabled', async () => {
    const user = userEvent.setup()
    render(<HomeScreen favorites={[]} onToggleFavorite={vi.fn()} onOpenPaste={vi.fn()} />)
    const mostUsed = directory().getByRole('button', { name: 'Most used, coming soon' })

    expect((mostUsed as HTMLButtonElement).disabled).toBe(true)
    await user.click(mostUsed)
    expect(mostUsed.getAttribute('aria-pressed')).toBe('false')
    expect(directory().getByRole('button', { name: 'Recommended' }).getAttribute('aria-pressed')).toBe('true')
    expect(directoryNames()).toEqual(TOOLS.map((tool) => tool.name))
  })
})
