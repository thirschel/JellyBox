// @vitest-environment jsdom
import { Blob as NodeBlob, File as NodeFile } from 'node:buffer'
import { IDBFactory } from 'fake-indexeddb'
import { StrictMode } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { loadPreferences, PREFERENCES_KEY } from '../preferences'
import { RECIPE_STORAGE_KEY, saveRecipe } from '../recipes/store'
import { readSavedFiles, saveRecentFiles, setFileSaving } from '../saved-files/store'
import * as fileStorage from '../saved-files/store'

beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory())
  vi.stubGlobal('File', NodeFile)
  vi.stubGlobal('Blob', NodeBlob)
  vi.stubGlobal('BroadcastChannel', undefined)
  vi.stubGlobal('Worker', vi.fn())
  vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 404 })))
  window.history.replaceState(null, '', '/#settings')
  window.localStorage.clear()
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function ready() {
  const toggle = screen.getByRole<HTMLInputElement>('switch', { name: 'Automatically keep file copies' })
  await waitFor(() => expect(toggle.disabled).toBe(false))
  return toggle
}

async function navigate(hash: string) {
  await act(async () => { window.location.hash = hash })
  await waitFor(() => expect(document.title).not.toBe('Tool not found | Jellybox'))
}

describe('settings', () => {
  it('defaults to automatic execution, persists Explicit run button, and applies both modes after navigation', async () => {
    const user = userEvent.setup()
    const view = render(<App />)
    const toggle = screen.getByRole<HTMLInputElement>('switch', { name: 'Explicit run button' })
    expect(toggle.checked).toBe(false)
    await user.click(toggle)
    expect(loadPreferences().preferences.explicitRunButton).toBe(true)
    view.unmount()
    render(<App />)
    expect(screen.getByRole<HTMLInputElement>('switch', { name: 'Explicit run button' }).checked).toBe(true)
    await navigate('base64')
    await screen.findByRole('heading', { name: 'Base64', level: 1 })
    fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: 'Hello' } })
    await user.click(screen.getByRole('button', { name: 'Convert text' }))
    expect((await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })).value).toBe('SGVsbG8=')
    await user.click(screen.getByRole('link', { name: 'Settings' }))
    await user.click(await screen.findByRole('switch', { name: 'Explicit run button' }))
    expect(loadPreferences().preferences.explicitRunButton).toBe(false)
    await navigate('base64')
    await screen.findByRole('heading', { name: 'Base64', level: 1 })
    expect(screen.queryByRole('button', { name: 'Convert text' })).toBeNull()
    fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: 'Hello' } })
    expect((await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })).value).toBe('SGVsbG8=')
  })

  it('routes from a workspace, focuses the heading, and clears text when returning', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#json')
    render(<App />)
    await user.type(screen.getByRole('textbox', { name: 'Input' }), 'not retained')
    await user.click(screen.getByRole('link', { name: 'Settings' }))
    const heading = await screen.findByRole('heading', { name: 'Settings', level: 1 })
    await waitFor(() => expect(document.activeElement).toBe(heading))
    expect(document.title).toBe('Settings | Jellybox')
    expect(screen.getByRole('link', { name: 'Settings' }).getAttribute('aria-current')).toBe('page')
    expect(screen.getByRole('link', { name: 'Open About' }).getAttribute('href')).toBe('#about')
    await navigate('json')
    const input = await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Input' })
    expect(input.value).toBe('')
    expect(window.localStorage.getItem(PREFERENCES_KEY)).not.toContain('not retained')
  })

  it('links Settings to About and returns to the focused Local data controls', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('link', { name: 'Open About' }))
    const heading = await screen.findByRole('heading', { name: 'About Jellybox', level: 1 })
    await waitFor(() => expect(document.activeElement).toBe(heading))
    expect(screen.queryByRole('switch', { name: 'Automatically keep file copies' })).toBeNull()
    expect(screen.getByRole('link', { name: 'Third-party licenses' }).getAttribute('href')).toBe('./third-party-notices.txt')
    await user.click(screen.getByRole('link', { name: 'Manage local data' }))
    const data = await screen.findByRole('heading', { name: 'Local data', level: 2 })
    await waitFor(() => expect(document.activeElement).toBe(data))
    expect(window.location.hash).toBe('#settings/data')
    expect(screen.getByRole('link', { name: 'Settings' }).getAttribute('aria-current')).toBe('page')
  })

  it('links the processing popover to Local data and preserves normal Settings and history navigation', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#json')
    render(<App />)
    await user.type(screen.getByRole('textbox', { name: 'Input' }), 'not retained')
    await user.click(screen.getByRole('button', { name: 'Browser · Local only' }))
    await user.click(screen.getByRole('link', { name: 'Local data settings' }))
    const heading = await screen.findByRole('heading', { name: 'Local data', level: 2 })
    await waitFor(() => expect(document.activeElement).toBe(heading))
    expect(window.location.hash).toBe('#settings/data')
    expect(document.title).toBe('Settings | Jellybox')
    expect(screen.getByRole('link', { name: 'Settings' }).getAttribute('aria-current')).toBe('page')
    expect(screen.queryByRole('dialog')).toBeNull()
    const data = within(screen.getByRole('region', { name: 'Local data' }))
    expect(data.getByRole('heading', { name: 'Browser tools' })).toBeTruthy()
    expect(data.getByRole('heading', { name: 'Saved copies and tools' })).toBeTruthy()
    expect(data.getByRole('heading', { name: 'Native PDF tools' })).toBeTruthy()

    act(() => { window.history.back() })
    expect((await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Input' })).value).toBe('')
    act(() => { window.history.forward() })
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Local data', level: 2 })))
    await user.click(screen.getByRole('link', { name: 'Settings' }))
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Settings', level: 1 })))
    expect(window.location.hash).toBe('#settings')
  })

  it('focuses Local data on a direct link and when its popover link is selected again', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#settings/data')
    render(<App />)
    const heading = screen.getByRole('heading', { name: 'Local data', level: 2 })
    await waitFor(() => expect(document.activeElement).toBe(heading))
    await user.click(screen.getByRole('button', { name: 'Browser · Local only' }))
    await user.click(screen.getByRole('link', { name: 'Local data settings' }))
    expect(document.activeElement).toBe(heading)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(window.location.hash).toBe('#settings/data')
  })

  it('follows device theme changes only in System mode and preserves existing explicit choices', async () => {
    const user = userEvent.setup()
    let matches = false
    const events = new EventTarget()
    const media = {
      get matches() { return matches },
      addEventListener: events.addEventListener.bind(events),
      removeEventListener: events.removeEventListener.bind(events),
    }
    vi.stubGlobal('matchMedia', vi.fn(() => media))
    window.localStorage.setItem(PREFERENCES_KEY, JSON.stringify({ theme: 'dark', favorites: ['json'] }))
    render(<App />)
    expect(screen.getByRole<HTMLInputElement>('radio', { name: 'Dark' }).checked).toBe(true)
    expect(document.documentElement.dataset.theme).toBe('dark')
    await user.click(screen.getByRole('radio', { name: 'System' }))
    expect(document.documentElement.dataset.theme).toBe('light')
    act(() => { matches = true; events.dispatchEvent(new Event('change')) })
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(loadPreferences().preferences).toEqual({ theme: 'system', favorites: ['json'], recentTools: [], explicitRunButton: false })
    await user.click(screen.getByRole('radio', { name: 'Light' }))
    act(() => { events.dispatchEvent(new Event('change')) })
    expect(document.documentElement.dataset.theme).toBe('light')
    await user.click(screen.getByRole('button', { name: 'Switch to dark theme' }))
    expect(loadPreferences().preferences.theme).toBe('dark')
    expect(screen.getByRole<HTMLInputElement>('radio', { name: 'Dark' }).checked).toBe(true)
  })

  it('saves only new file selections after opt-in and reopens without processing or resaving', async () => {
    const user = userEvent.setup()
    const saving = vi.spyOn(fileStorage, 'saveRecentFiles')
    render(<App />)
    const toggle = await ready()
    expect(toggle.checked).toBe(false)
    await navigate('file-inspector')
    const file = new File([new Uint8Array([0, 255, 128])], 'before.bin', { type: 'application/octet-stream' })
    await user.upload(await screen.findByLabelText('Open local file'), file)
    expect(saving).not.toHaveBeenCalled()
    expect((await readSavedFiles()).files).toHaveLength(0)
    await user.click(screen.getByRole('link', { name: 'Settings' }))
    await user.click(await ready())
    await waitFor(async () => expect((await readSavedFiles()).enabled).toBe(true))
    expect((await readSavedFiles()).files).toHaveLength(0)
    await navigate('file-inspector')
    const next = new File([new Uint8Array([0, 255, 128])], 'after.bin', { type: 'application/octet-stream', lastModified: 123 })
    await user.upload(await screen.findByLabelText('Open local file'), next)
    await waitFor(async () => expect((await readSavedFiles()).files.map((item) => item.name)).toEqual(['after.bin']))
    await user.click(screen.getByRole('link', { name: 'Settings' }))
    await user.click(await screen.findByRole('button', { name: 'Reopen after.bin' }))
    await screen.findByRole('heading', { name: 'File inspector', level: 1 })
    expect(screen.getByText('after.bin')).toBeTruthy()
    expect(Worker).not.toHaveBeenCalled()
    expect((await readSavedFiles()).files).toHaveLength(1)
  })

  it('confirms disable and reset, preserves unrelated data, and supports cancellation', async () => {
    const user = userEvent.setup()
    const epoch = await setFileSaving(true)
    await saveRecentFiles('file-inspector', [new File(['original'], 'keep.txt')], epoch)
    window.localStorage.setItem('another-app', 'untouched')
    saveRecipe('Sort JSON', [{ operation: 'json-sort' }], null)
    window.localStorage.setItem(PREFERENCES_KEY, JSON.stringify({
      theme: 'dark', favorites: ['json'], recentTools: [{ id: 'json', lastUsed: 1000 }], explicitRunButton: true,
    }))
    render(<App />)
    await user.click(await ready())
    const confirmation = within(screen.getByRole('group', { name: 'Confirm deletion' }))
    expect(document.activeElement).toBe(confirmation.getByRole('button', { name: 'Cancel' }))
    await user.click(confirmation.getByRole('button', { name: 'Cancel' }))
    expect((await readSavedFiles()).files).toHaveLength(1)
    expect((await readSavedFiles()).enabled).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Reset Jellybox data' }))
    expect(screen.getByText(/clear recent tools/)).toBeTruthy()
    await user.click(within(screen.getByRole('group', { name: 'Confirm deletion' })).getByRole('button', { name: 'Reset Jellybox data' }))
    await screen.findByText('Jellybox preferences reset. Saved tools and file copies deleted. Automatic saving is off.')
    expect(await readSavedFiles()).toMatchObject({ enabled: false, files: [] })
    expect(loadPreferences().preferences).toEqual({ theme: 'system', favorites: [], recentTools: [], explicitRunButton: false })
    expect(window.localStorage.getItem(RECIPE_STORAGE_KEY)).toBeNull()
    expect(window.localStorage.getItem('another-app')).toBe('untouched')
  })

  it.each([
    ['image-crop', 'Image crop'],
    ['csv', 'CSV workspace'],
    ['zip-create', 'ZIP creator'],
    ['zip-extract', 'ZIP extractor'],
  ] as const)('restores a saved original in %s without running the tool', async (tool, title) => {
    const user = userEvent.setup()
    const epoch = await setFileSaving(true)
    await saveRecentFiles(tool, [new File(['original bytes'], 'original.dat')], epoch)
    render(<App />)
    await ready()
    await user.click(await screen.findByRole('button', { name: 'Reopen original.dat' }))
    await screen.findByRole('heading', { name: title, level: 1 })
    expect(screen.getByText('original.dat')).toBeTruthy()
    expect(Worker).not.toHaveBeenCalled()
    expect((await readSavedFiles()).files).toHaveLength(1)
  })

  it('clears or deletes saved copies without disabling automatic saving', async () => {
    const user = userEvent.setup()
    const epoch = await setFileSaving(true)
    await saveRecentFiles('file-inspector', [new File(['a'], 'first.txt'), new File(['b'], 'second.txt')], epoch)
    render(<App />)
    await ready()
    await user.click(await screen.findByRole('button', { name: 'Delete first.txt' }))
    await user.click(within(screen.getByRole('group', { name: 'Confirm deletion' })).getByRole('button', { name: 'Delete saved copy' }))
    await waitFor(async () => expect((await readSavedFiles()).files.map((file) => file.name)).toEqual(['second.txt']))
    await user.click(screen.getByRole('button', { name: 'Clear saved files' }))
    await user.click(within(screen.getByRole('group', { name: 'Confirm deletion' })).getByRole('button', { name: 'Delete all saved copies' }))
    await screen.findByText('All saved copies were deleted.')
    expect(await readSavedFiles()).toMatchObject({ enabled: true, files: [] })
    await user.click(await ready())
    await user.click(within(screen.getByRole('group', { name: 'Confirm deletion' })).getByRole('button', { name: 'Stop saving and delete copies' }))
    await screen.findByText('Automatic saving is off. Saved copies were deleted.')
    expect(await readSavedFiles()).toMatchObject({ enabled: false, files: [] })
  })

  it('never stores native PDF selections or CSV created by Smart Paste', async () => {
    const user = userEvent.setup()
    await setFileSaving(true)
    render(<App />)
    await ready()
    await navigate('pdf-extract')
    await user.upload(await screen.findByLabelText('Open local file'), new File(['%PDF-1.7'], 'native-only.pdf', { type: 'application/pdf' }))
    expect((await readSavedFiles()).files).toHaveLength(0)
    await navigate('home')
    const paste = await screen.findByRole('textbox', { name: 'Smart paste router' })
    fireEvent.paste(paste, { clipboardData: { files: [], getData: () => 'id,name\n1,Ada\n2,Lin' } })
    await screen.findByRole('heading', { name: 'CSV workspace', level: 1 })
    expect((await readSavedFiles()).files).toHaveLength(0)
  })

  it('reports unavailable saved-file storage without preventing theme selection', async () => {
    const user = userEvent.setup()
    vi.stubGlobal('indexedDB', undefined)
    render(<App />)
    const errors = await screen.findAllByRole('alert')
    expect(errors.map((error) => error.textContent).join(' ')).toMatch(/storage|IndexedDB/i)
    expect(screen.getByRole<HTMLInputElement>('switch', { name: 'Automatically keep file copies' }).disabled).toBe(true)
    await user.click(screen.getByRole('radio', { name: 'Dark' }))
    expect(document.documentElement.dataset.theme).toBe('dark')
  })

  it('does not show saving as off when the consent write succeeds but reloading its list fails', async () => {
    const user = userEvent.setup()
    render(<App />)
    const toggle = await ready()
    vi.spyOn(fileStorage, 'readSavedFiles').mockRejectedValueOnce(new Error('Storage read blocked.'))
    await user.click(toggle)
    expect((await screen.findByRole('alert')).textContent).toContain('Browser storage was updated')
    expect(toggle.checked).toBe(true)
    expect((await readSavedFiles()).enabled).toBe(true)
    await navigate('file-inspector')
    expect((await screen.findByRole('alert')).textContent).toContain('Browser storage was updated')
    expect(screen.getByText('File-copy status could not be confirmed. Check Settings.')).toBeTruthy()
  })

  it('requires verified opt-in and rejects stale consent when another tab changes it', async () => {
    const user = userEvent.setup()
    render(<App />)
    expect((await ready()).checked).toBe(false)
    await setFileSaving(true)
    await navigate('file-inspector')
    await user.upload(await screen.findByLabelText('Open local file'), new File(['before'], 'before-consent-refresh.txt'))
    expect((await readSavedFiles()).files).toHaveLength(0)
    fireEvent(window, new Event('focus'))
    await screen.findByText('Auto-save on. Manage copies in Settings.')
    await user.upload(await screen.findByLabelText('Open local file'), new File(['a'], 'other-tab-enabled.txt'))
    await waitFor(async () => expect((await readSavedFiles()).files.map((file) => file.name)).toEqual(['other-tab-enabled.txt']))
    await setFileSaving(false)
    await user.upload(screen.getByLabelText('Open local file'), new File(['b'], 'other-tab-disabled.txt'))
    await waitFor(() => expect(screen.getByText('Auto-save off.')).toBeTruthy())
    expect(await readSavedFiles()).toMatchObject({ enabled: false, files: [] })
  })

  it('lets an explicit disable recover when saved-file metadata cannot be loaded', async () => {
    const user = userEvent.setup()
    const epoch = await setFileSaving(true)
    await saveRecentFiles('file-inspector', [new File(['original'], 'keep.txt')], epoch)
    const reading = vi.spyOn(fileStorage, 'readSavedFiles').mockRejectedValue(new Error('Saved-file data is invalid or corrupted.'))
    render(<App />)
    expect((await screen.findByRole('alert')).textContent).toContain('invalid or corrupted')
    expect(screen.getByText('Not loaded')).toBeTruthy()
    const recovery = screen.getByRole('button', { name: 'Turn off saving and clear copies' })
    expect(recovery.hasAttribute('disabled')).toBe(false)
    await user.click(recovery)
    reading.mockRestore()
    await user.click(within(screen.getByRole('group', { name: 'Confirm deletion' })).getByRole('button', { name: 'Stop saving and delete copies' }))
    await screen.findByText('Automatic saving is off. Saved copies were deleted.')
    expect(await readSavedFiles()).toMatchObject({ enabled: false, files: [] })
    expect((await ready()).checked).toBe(false)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('resets preferences even when file storage is unavailable and reports incomplete deletion', async () => {
    const user = userEvent.setup()
    vi.stubGlobal('indexedDB', undefined)
    window.localStorage.setItem(PREFERENCES_KEY, JSON.stringify({ theme: 'dark', favorites: ['json'] }))
    window.localStorage.setItem('another-app', 'untouched')
    render(<App />)
    await screen.findByRole('alert')
    await user.click(screen.getByRole('button', { name: 'Reset Jellybox data' }))
    await user.click(within(screen.getByRole('group', { name: 'Confirm deletion' })).getByRole('button', { name: 'Reset Jellybox data' }))
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Preferences were reset and saved tools deleted. Saved-file deletion and disabling could not be confirmed.'))
    expect(loadPreferences().preferences).toEqual({ theme: 'system', favorites: [], recentTools: [], explicitRunButton: false })
    expect(window.localStorage.getItem('another-app')).toBe('untouched')
    expect(screen.queryByText('Jellybox preferences reset. Saved tools and file copies deleted. Automatic saving is off.')).toBeNull()
  })

  it('shows current preference usage after the initial save and subsequent changes', async () => {
    const user = userEvent.setup()
    render(<App />)
    await ready()
    function expectCurrentUsage() {
      const saved = window.localStorage.getItem(PREFERENCES_KEY)!
      const size = (saved.length + PREFERENCES_KEY.length) * 2
      expect(screen.getByText(`${size} bytes of preference data (estimated) and 0 bytes of saved file contents.`)).toBeTruthy()
    }
    expectCurrentUsage()
    await user.click(screen.getByRole('radio', { name: 'Dark' }))
    expectCurrentUsage()
  })

  it('preserves the initial invalid-preferences warning until a successful preference change', async () => {
    const user = userEvent.setup()
    window.localStorage.setItem(PREFERENCES_KEY, 'broken')
    render(<StrictMode><App /></StrictMode>)
    await ready()
    expect(screen.getByText(/Saved preferences could not be read/)).toBeTruthy()
    await user.click(screen.getByRole('switch', { name: 'Explicit run button' }))
    expect(screen.queryByText(/Saved preferences could not be read/)).toBeNull()
    expect(loadPreferences().preferences.explicitRunButton).toBe(true)
  })

  it('clears a preference-write error when a later change is persisted', async () => {
    const user = userEvent.setup()
    const writing = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('Denied', 'SecurityError') })
    render(<App />)
    await ready()
    expect(screen.getByText(/This browser could not save preferences/)).toBeTruthy()
    writing.mockRestore()
    await user.click(screen.getByRole('radio', { name: 'Dark' }))
    expect(screen.queryByText(/This browser could not save preferences/)).toBeNull()
    expect(loadPreferences().preferences.theme).toBe('dark')
  })

  it('does not let an older read failure overwrite a newer successful refresh', async () => {
    render(<App />)
    const toggle = await ready()
    let rejectOlder!: (failure: Error) => void
    const older = new Promise<Awaited<ReturnType<typeof readSavedFiles>>>((_, reject) => { rejectOlder = reject })
    vi.spyOn(fileStorage, 'readSavedFiles').mockReturnValueOnce(older)
    fireEvent(window, new Event('focus'))
    await setFileSaving(true)
    fireEvent(window, new Event('focus'))
    await waitFor(() => expect(toggle.checked).toBe(true))
    await act(async () => { rejectOlder(new Error('Older read failed.')) })
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('reports a failed initial storage read instead of leaving the file status loading', async () => {
    window.history.replaceState(null, '', '/#file-inspector')
    vi.spyOn(fileStorage, 'readSavedFiles').mockRejectedValue(new Error('Storage read blocked.'))
    render(<App />)
    await screen.findByText('File-copy status could not be confirmed. Check Settings.')
    expect(screen.queryByText(/File-copy status is loading/)).toBeNull()
  })
})
