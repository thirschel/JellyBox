// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { PREFERENCES_KEY } from '../preferences'
import { rot13 } from '../tools/rot13'

beforeEach(() => {
  window.history.replaceState(null, '', '/')
  window.localStorage.clear()
  window.localStorage.setItem(PREFERENCES_KEY, JSON.stringify({ theme: 'system', favorites: [], explicitRunButton: true }))
  window.sessionStorage.clear()
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('ROT13 workspace', () => {
  it('discovers the Data tool and uses one self-inverse action with input invalidation', async () => {
    const user = userEvent.setup()
    const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    render(<App />)
    await user.type(screen.getByRole('searchbox', { name: 'Find a tool' }), 'ROT13')
    const link = screen.getByRole('link', { name: 'ROT13' })
    expect(link.closest('.nav-group')?.querySelector('.suite-button')?.getAttribute('aria-label')).toBe('Data & formats')
    await user.click(link)
    await screen.findByRole('heading', { name: 'ROT13', level: 1 })
    expect(screen.getByText(/Obfuscation only, not encryption/)).toBeTruthy()
    expect(screen.queryByRole('combobox', { name: 'Operation' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Apply ROT13' }))
    expect((await screen.findByRole('textbox', { name: 'Result text' }) as HTMLTextAreaElement).value).toBe('Uryyb, Wryylobk!')
    await user.click(screen.getByRole('button', { name: 'Copy' }))
    expect(clipboard).toHaveBeenLastCalledWith('Uryyb, Wryylobk!')

    await user.clear(screen.getByRole('textbox', { name: 'Input' }))
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect(screen.queryByText('Result copied to your clipboard.')).toBeNull()
    expect((screen.getByRole('button', { name: 'Copy' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: 'Download' }) as HTMLButtonElement).disabled).toBe(true)
    await user.paste('Uryyb, Wryylobk!')
    await user.click(screen.getByRole('button', { name: 'Apply ROT13' }))
    expect((await screen.findByRole('textbox', { name: 'Result text' }) as HTMLTextAreaElement).value).toBe('Hello, Jellybox!')
  })

  it('accepts empty input without enabling empty exports', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#rot13')
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Apply ROT13' }))
    expect(await screen.findByText('The result is empty.')).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
    expect((screen.getByRole('button', { name: 'Copy' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: 'Download' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('focuses an error for malformed Unicode and clears it after editing', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#rot13')
    render(<App />)
    fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: '\ud800' } })
    await user.click(screen.getByRole('button', { name: 'Apply ROT13' }))
    const error = await screen.findByRole('alert')
    expect(error.textContent).toContain('unpaired Unicode surrogate')
    expect(document.activeElement).toBe(error)
    expect(screen.getByRole('textbox', { name: 'Input' }).getAttribute('aria-invalid')).toBe('true')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    await user.clear(screen.getByRole('textbox', { name: 'Input' }))
    await user.type(screen.getByRole('textbox', { name: 'Input' }), 'Hello')
    expect(screen.queryByRole('alert')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Apply ROT13' }))
    expect((await screen.findByRole('textbox', { name: 'Result text' }) as HTMLTextAreaElement).value).toBe('Uryyb')
  })

  it('keeps transformed markup inert and content outside network, storage, and routes', async () => {
    const user = userEvent.setup()
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const text = '<img src="https://example.test/rot13-private" onerror="alert(1)">caf\u00e9 \u{1f34a}'
    const encoded = rot13(text)
    window.history.replaceState(null, '', '/#rot13')
    render(<App />)
    await user.click(screen.getByRole('textbox', { name: 'Input' }))
    await user.paste(encoded)
    await user.click(screen.getByRole('button', { name: 'Apply ROT13' }))
    expect((await screen.findByRole('textbox', { name: 'Result text' }) as HTMLTextAreaElement).value).toBe(text)
    expect(document.querySelector('img, iframe')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Add ROT13 to favorites' }))
    expect(window.localStorage.getItem(PREFERENCES_KEY)).not.toContain(encoded)
    expect(window.localStorage.getItem(PREFERENCES_KEY)).not.toContain('rot13-private')
    expect(window.sessionStorage.length).toBe(0)
    expect(window.location.hash).toBe('#rot13')
    expect(window.history.state).toBeNull()
    expect(fetch).not.toHaveBeenCalled()
  })
})
