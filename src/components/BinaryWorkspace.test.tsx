// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { PREFERENCES_KEY } from '../preferences'
import { encodeBinary } from '../tools/binary'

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

describe('UTF-8 binary workspace', () => {
  it('discovers the Data tool, runs both examples, and invalidates copyable results on edits', async () => {
    const user = userEvent.setup()
    const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    render(<App />)
    await user.type(screen.getByRole('searchbox', { name: 'Find a tool' }), 'binary')
    const link = screen.getByRole('link', { name: 'UTF-8 binary' })
    expect(link.closest('.nav-group')?.querySelector('.suite-button')?.getAttribute('aria-label')).toBe('Data & formats')
    await user.click(link)
    await screen.findByRole('heading', { name: 'UTF-8 binary', level: 1 })
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Convert text' }))
    const binary = '01100011 01100001 01100110 11000011 10101001 00100000 11110000 10011111 10001101 10001010'
    expect((await screen.findByRole('textbox', { name: 'Result text' }) as HTMLTextAreaElement).value).toBe(binary)
    await user.click(screen.getByRole('button', { name: 'Copy' }))
    expect(clipboard).toHaveBeenLastCalledWith(binary)

    await user.selectOptions(screen.getByRole('combobox', { name: 'Operation' }), 'decode')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect((screen.getByRole('button', { name: 'Copy' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: 'Download' }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.queryByText('Result copied to your clipboard.')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Convert text' }))
    expect((await screen.findByRole('textbox', { name: 'Result text' }) as HTMLTextAreaElement).value).toBe('caf\u00e9 \u{1f34a}')
    await user.type(screen.getByRole('textbox', { name: 'Input' }), '0')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect((screen.getByRole('button', { name: 'Copy' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('uses the shared empty-result state for empty encode and whitespace-only decode', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#binary')
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Convert text' }))
    expect(await screen.findByText('The result is empty.')).toBeTruthy()
    await user.selectOptions(screen.getByRole('combobox', { name: 'Operation' }), 'decode')
    await user.click(screen.getByRole('textbox', { name: 'Input' }))
    await user.paste(' \t\r\n\v\f')
    await user.click(screen.getByRole('button', { name: 'Convert text' }))
    expect(await screen.findByText('The result is empty.')).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
    expect((screen.getByRole('button', { name: 'Copy' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: 'Download' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it.each([
    { input: '0100 0001', message: 'complete eight-bit byte groups' },
    { input: '11111111', message: 'not valid UTF-8' },
  ])('focuses an actionable error for $input and recovers after editing', async ({ input, message }) => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#binary')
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
    await user.type(screen.getByRole('textbox', { name: 'Input' }), '01000001')
    expect(screen.queryByRole('alert')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Convert text' }))
    expect((await screen.findByRole('textbox', { name: 'Result text' }) as HTMLTextAreaElement).value).toBe('A')
  })

  it('keeps decoded markup inert and content outside network, storage, and routes', async () => {
    const user = userEvent.setup()
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const text = '\uFEFF<img src="https://example.test/binary-private">caf\u00e9 \u{1f34a}'
    const binary = encodeBinary(text)
    window.history.replaceState(null, '', '/#binary')
    render(<App />)
    await user.selectOptions(screen.getByRole('combobox', { name: 'Operation' }), 'decode')
    await user.click(screen.getByRole('textbox', { name: 'Input' }))
    await user.paste(binary)
    await user.click(screen.getByRole('button', { name: 'Convert text' }))
    expect((await screen.findByRole('textbox', { name: 'Result text' }) as HTMLTextAreaElement).value).toBe(text)
    expect(document.querySelector('img, iframe')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Add UTF-8 binary to favorites' }))
    const saved = window.localStorage.getItem(PREFERENCES_KEY)
    expect(saved).not.toContain(binary)
    expect(saved).not.toContain('binary-private')
    expect(window.sessionStorage.length).toBe(0)
    expect(window.location.hash).toBe('#binary')
    expect(window.history.state).toBeNull()
    expect(fetch).not.toHaveBeenCalled()
  })
})
