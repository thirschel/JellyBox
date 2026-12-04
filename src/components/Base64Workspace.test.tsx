// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { PREFERENCES_KEY } from '../preferences'
import { encodeBase64Url } from '../tools/text'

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

describe('Base64 alphabet controls', () => {
  it('discovers Base64URL in the existing Data tool and invalidates results on alphabet, operation, and input changes', async () => {
    const user = userEvent.setup()
    const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    render(<App />)
    await user.type(screen.getByRole('searchbox', { name: 'Find a tool' }), 'Base64URL')
    const link = within(screen.getByRole('navigation', { name: 'Tool suites' })).getByRole('link', { name: 'Base64' })
    expect(link.closest('.nav-group')?.querySelector('.suite-button')?.getAttribute('aria-label')).toBe('Data & formats')
    await user.click(link)
    await screen.findByRole('heading', { name: 'Base64', level: 1 })
    expect((screen.getByRole('combobox', { name: 'Alphabet' }) as HTMLSelectElement).value).toBe('standard')
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Convert text' }))
    expect((await screen.findByRole('textbox', { name: 'Result text' }) as HTMLTextAreaElement).value).toBe('SGVsbG8sIEplbGx5Ym94IQ==')
    await user.click(screen.getByRole('button', { name: 'Copy' }))
    expect(clipboard).toHaveBeenLastCalledWith('SGVsbG8sIEplbGx5Ym94IQ==')

    await user.selectOptions(screen.getByRole('combobox', { name: 'Alphabet' }), 'url')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect(screen.queryByText('Result copied to your clipboard.')).toBeNull()
    expect((screen.getByRole('button', { name: 'Download' }) as HTMLButtonElement).disabled).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Convert text' }))
    expect((await screen.findByRole('textbox', { name: 'Result text' }) as HTMLTextAreaElement).value).toBe('Y2Fmw6kg8J-Nig')

    await user.selectOptions(screen.getByRole('combobox', { name: 'Operation' }), 'decode')
    expect((screen.getByRole('combobox', { name: 'Alphabet' }) as HTMLSelectElement).value).toBe('url')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Convert text' }))
    expect((await screen.findByRole('textbox', { name: 'Result text' }) as HTMLTextAreaElement).value).toBe('caf\u00e9 \u{1f34a}')
    await user.type(screen.getByRole('textbox', { name: 'Input' }), 'A')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect((screen.getByRole('button', { name: 'Copy' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('keeps empty results valid with the shared disabled exports in both alphabets and operations', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#base64')
    render(<App />)
    for (const variant of ['standard', 'url']) {
      await user.selectOptions(screen.getByRole('combobox', { name: 'Alphabet' }), variant)
      for (const direction of ['encode', 'decode']) {
        await user.selectOptions(screen.getByRole('combobox', { name: 'Operation' }), direction)
        await user.click(screen.getByRole('button', { name: 'Convert text' }))
        expect(await screen.findByText('The result is empty.')).toBeTruthy()
        expect(screen.queryByRole('alert')).toBeNull()
        expect((screen.getByRole('button', { name: 'Copy' }) as HTMLButtonElement).disabled).toBe(true)
        expect((screen.getByRole('button', { name: 'Download' }) as HTMLButtonElement).disabled).toBe(true)
      }
    }
  })

  it.each([
    { input: 'Zh', message: 'non-zero padding bits' },
    { input: '_w', message: 'not valid UTF-8' },
  ])('focuses an error for $input and recovers on input changes', async ({ input, message }) => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#base64')
    render(<App />)
    await user.selectOptions(screen.getByRole('combobox', { name: 'Alphabet' }), 'url')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Operation' }), 'decode')
    await user.type(screen.getByRole('textbox', { name: 'Input' }), input)
    await user.click(screen.getByRole('button', { name: 'Convert text' }))
    const error = await screen.findByRole('alert')
    expect(error.textContent).toContain(message)
    expect(document.activeElement).toBe(error)
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    await user.clear(screen.getByRole('textbox', { name: 'Input' }))
    await user.type(screen.getByRole('textbox', { name: 'Input' }), 'Zg==')
    expect(screen.queryByRole('alert')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Convert text' }))
    expect((await screen.findByRole('textbox', { name: 'Result text' }) as HTMLTextAreaElement).value).toBe('f')
  })

  it('keeps decoded markup inert and private', async () => {
    const user = userEvent.setup()
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const text = '<img src="https://example.test/base64-private" onerror="alert(1)">'
    const encoded = encodeBase64Url(text)
    window.history.replaceState(null, '', '/#base64')
    render(<App />)
    await user.selectOptions(screen.getByRole('combobox', { name: 'Alphabet' }), 'url')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Operation' }), 'decode')
    await user.click(screen.getByRole('textbox', { name: 'Input' }))
    await user.paste(encoded)
    await user.click(screen.getByRole('button', { name: 'Convert text' }))
    expect((await screen.findByRole('textbox', { name: 'Result text' }) as HTMLTextAreaElement).value).toBe(text)
    expect(document.querySelector('img, iframe')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Add Base64 to favorites' }))
    expect(window.localStorage.getItem(PREFERENCES_KEY)).not.toContain(encoded)
    expect(window.localStorage.getItem(PREFERENCES_KEY)).not.toContain('base64-private')
    expect(window.sessionStorage.length).toBe(0)
    expect(window.location.hash).toBe('#base64')
    expect(window.history.state).toBeNull()
    expect(fetch).not.toHaveBeenCalled()
  })
})
