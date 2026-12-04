// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { PREFERENCES_KEY } from '../preferences'
import { encodeHex } from '../tools/hex'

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

describe('UTF-8 hex workspace', () => {
  it('discovers the Data tool, runs both operation examples, and invalidates results on option/input changes', async () => {
    const user = userEvent.setup()
    const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    render(<App />)
    await user.type(screen.getByRole('searchbox', { name: 'Find a tool' }), 'hex')
    const link = screen.getByRole('link', { name: 'UTF-8 hex' })
    expect(link.closest('.nav-group')?.querySelector('.suite-button')?.getAttribute('aria-label')).toBe('Data & formats')
    await user.click(link)
    await screen.findByRole('heading', { name: 'UTF-8 hex', level: 1 })
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Convert text' }))
    expect((await screen.findByRole('textbox', { name: 'Result text' }) as HTMLTextAreaElement).value).toBe('636166c3a920f09f8d8a')
    await user.click(screen.getByRole('button', { name: 'Copy' }))
    expect(clipboard).toHaveBeenLastCalledWith('636166c3a920f09f8d8a')

    await user.selectOptions(screen.getByRole('combobox', { name: 'Operation' }), 'decode')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect((screen.getByRole('button', { name: 'Copy' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: 'Download' }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.queryByText('Result copied to your clipboard.')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Convert text' }))
    expect((await screen.findByRole('textbox', { name: 'Result text' }) as HTMLTextAreaElement).value).toBe('caf\u00e9 \u{1f34a}')
    await user.type(screen.getByRole('textbox', { name: 'Input' }), '00')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect((screen.getByRole('button', { name: 'Copy' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('accepts empty input in both operations without an error or pretend export', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#hex')
    render(<App />)
    for (const direction of ['encode', 'decode']) {
      await user.selectOptions(screen.getByRole('combobox', { name: 'Operation' }), direction)
      await user.click(screen.getByRole('button', { name: 'Convert text' }))
      expect(await screen.findByText('The result is empty.')).toBeTruthy()
      expect(screen.queryByRole('alert')).toBeNull()
      expect((screen.getByRole('button', { name: 'Copy' }) as HTMLButtonElement).disabled).toBe(true)
      expect((screen.getByRole('button', { name: 'Download' }) as HTMLButtonElement).disabled).toBe(true)
    }
  })

  it.each([
    { input: '4', message: 'complete hex byte pairs' },
    { input: 'ff', message: 'not valid UTF-8' },
  ])('focuses an actionable error for $input and recovers when input changes', async ({ input, message }) => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#hex')
    render(<App />)
    await user.selectOptions(screen.getByRole('combobox', { name: 'Operation' }), 'decode')
    await user.type(screen.getByRole('textbox', { name: 'Input' }), input)
    await user.click(screen.getByRole('button', { name: 'Convert text' }))
    const error = await screen.findByRole('alert')
    expect(error.textContent).toContain(message)
    expect(document.activeElement).toBe(error)
    expect(screen.getByRole('textbox', { name: 'Input' }).getAttribute('aria-invalid')).toBe('true')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect((screen.getByRole('button', { name: 'Download' }) as HTMLButtonElement).disabled).toBe(true)
    await user.clear(screen.getByRole('textbox', { name: 'Input' }))
    await user.type(screen.getByRole('textbox', { name: 'Input' }), '41')
    expect(screen.queryByRole('alert')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Convert text' }))
    expect((await screen.findByRole('textbox', { name: 'Result text' }) as HTMLTextAreaElement).value).toBe('A')
  })

  it('keeps decoded markup inert and tool content outside network, storage, and routes', async () => {
    const user = userEvent.setup()
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const text = '<img src="https://example.test/hex-private" onerror="alert(1)">caf\u00e9 \u{1f34a}'
    const hex = encodeHex(text)
    window.history.replaceState(null, '', '/#hex')
    render(<App />)
    await user.selectOptions(screen.getByRole('combobox', { name: 'Operation' }), 'decode')
    await user.click(screen.getByRole('textbox', { name: 'Input' }))
    await user.paste(hex)
    await user.click(screen.getByRole('button', { name: 'Convert text' }))
    expect((await screen.findByRole('textbox', { name: 'Result text' }) as HTMLTextAreaElement).value).toBe(text)
    expect(document.querySelector('img, iframe')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Add UTF-8 hex to favorites' }))
    const saved = window.localStorage.getItem(PREFERENCES_KEY)
    expect(saved).not.toContain(hex)
    expect(saved).not.toContain('hex-private')
    expect(window.sessionStorage.length).toBe(0)
    expect(window.location.hash).toBe('#hex')
    expect(window.history.state).toBeNull()
    expect(fetch).not.toHaveBeenCalled()
  })
})
