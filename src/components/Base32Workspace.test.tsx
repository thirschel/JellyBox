// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { PREFERENCES_KEY } from '../preferences'
import { encodeBase32 } from '../tools/base32'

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

describe('Base32 workspace', () => {
  it('discovers the Data tool, runs operation examples, and invalidates results on option/input changes', async () => {
    const user = userEvent.setup()
    const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    render(<App />)
    await user.type(screen.getByRole('searchbox', { name: 'Find a tool' }), 'Base32')
    const link = screen.getByRole('link', { name: 'Base32' })
    expect(link.closest('.nav-group')?.querySelector('.suite-button')?.getAttribute('aria-label')).toBe('Data & formats')
    await user.click(link)
    await screen.findByRole('heading', { name: 'Base32', level: 1 })
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Convert text' }))
    expect((await screen.findByRole('textbox', { name: 'Result text' }) as HTMLTextAreaElement).value).toBe('MZXW6YTBOI======')
    await user.click(screen.getByRole('button', { name: 'Copy' }))
    expect(clipboard).toHaveBeenLastCalledWith('MZXW6YTBOI======')

    await user.selectOptions(screen.getByRole('combobox', { name: 'Operation' }), 'decode')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect(screen.queryByText('Result copied to your clipboard.')).toBeNull()
    expect((screen.getByRole('button', { name: 'Download' }) as HTMLButtonElement).disabled).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Convert text' }))
    expect((await screen.findByRole('textbox', { name: 'Result text' }) as HTMLTextAreaElement).value).toBe('foobar')
    await user.type(screen.getByRole('textbox', { name: 'Input' }), 'A')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect((screen.getByRole('button', { name: 'Copy' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('accepts empty input in both operations without enabling empty exports', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#base32')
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
    { input: 'MY', message: 'correct "=" padding' },
    { input: 'MZ======', message: 'non-zero padding bits' },
    { input: '74======', message: 'not valid UTF-8' },
  ])('focuses an actionable decode error for $input and recovers after editing', async ({ input, message }) => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#base32')
    render(<App />)
    await user.selectOptions(screen.getByRole('combobox', { name: 'Operation' }), 'decode')
    await user.type(screen.getByRole('textbox', { name: 'Input' }), input)
    await user.click(screen.getByRole('button', { name: 'Convert text' }))
    const error = await screen.findByRole('alert')
    expect(error.textContent).toContain(message)
    expect(document.activeElement).toBe(error)
    expect(screen.getByRole('textbox', { name: 'Input' }).getAttribute('aria-invalid')).toBe('true')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    await user.clear(screen.getByRole('textbox', { name: 'Input' }))
    await user.type(screen.getByRole('textbox', { name: 'Input' }), 'my======')
    expect(screen.queryByRole('alert')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Convert text' }))
    expect((await screen.findByRole('textbox', { name: 'Result text' }) as HTMLTextAreaElement).value).toBe('f')
  })

  it('keeps decoded markup inert and content outside network, storage, and routes', async () => {
    const user = userEvent.setup()
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const text = '<img src="https://example.test/base32-private" onerror="alert(1)">caf\u00e9'
    const encoded = encodeBase32(text)
    window.history.replaceState(null, '', '/#base32')
    render(<App />)
    await user.selectOptions(screen.getByRole('combobox', { name: 'Operation' }), 'decode')
    await user.click(screen.getByRole('textbox', { name: 'Input' }))
    await user.paste(encoded)
    await user.click(screen.getByRole('button', { name: 'Convert text' }))
    expect((await screen.findByRole('textbox', { name: 'Result text' }) as HTMLTextAreaElement).value).toBe(text)
    expect(document.querySelector('img, iframe')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Add Base32 to favorites' }))
    expect(window.localStorage.getItem(PREFERENCES_KEY)).not.toContain(encoded)
    expect(window.localStorage.getItem(PREFERENCES_KEY)).not.toContain('base32-private')
    expect(window.sessionStorage.length).toBe(0)
    expect(window.location.hash).toBe('#base32')
    expect(window.history.state).toBeNull()
    expect(fetch).not.toHaveBeenCalled()
  })
})
