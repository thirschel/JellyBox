// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { PREFERENCES_KEY } from '../preferences'
import * as catalog from '../tools/catalog'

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

describe('case converter presets', () => {
  it.each([
    ['constant', 'CONSTANT_CASE', 'XML_HTTP_REQUEST_FOO_BAR2'],
    ['dot', 'dot.case', 'xml.http.request.foo.bar2'],
    ['pascal', 'PascalCase', 'XmlHttpRequestFooBar2'],
    ['path', 'path/case', 'xml/http/request/foo/bar2'],
  ] as const)('discovers and runs %s inside the existing Text tool', async (mode, label, expected) => {
    const user = userEvent.setup()
    const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    render(<App />)
    await user.type(screen.getByRole('searchbox', { name: 'Find a tool' }), label)
    const link = within(screen.getByRole('navigation', { name: 'Tool suites' })).getByRole('link', { name: 'Case converter' })
    expect(link.closest('.nav-group')?.querySelector('.suite-button')?.getAttribute('aria-label')).toBe('Text')
    await user.click(link)
    await screen.findByRole('heading', { name: 'Case converter', level: 1 })
    const select = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Convert to' })
    expect(select.value).toBe('lower')
    await user.selectOptions(select, mode)
    await user.click(screen.getByRole('textbox', { name: 'Input' }))
    await user.paste('XMLHttpRequest / foo-bar2')
    await user.click(screen.getByRole('button', { name: 'Convert case' }))
    expect((await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })).value).toBe(expected)
    await user.click(screen.getByRole('button', { name: 'Copy' }))
    expect(clipboard).toHaveBeenLastCalledWith(expected)
    await user.selectOptions(select, 'upper')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect(screen.queryByText('Result copied to your clipboard.')).toBeNull()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download' }).disabled).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Convert case' }))
    await screen.findByRole('textbox', { name: 'Result text' })
    fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: 'changed' } })
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Copy' }).disabled).toBe(true)
  })

  it('accepts empty and punctuation-only identifiers without enabling empty exports', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#case')
    render(<App />)
    for (const mode of ['constant', 'dot', 'pascal', 'path']) {
      await user.selectOptions(screen.getByRole('combobox', { name: 'Convert to' }), mode)
      for (const input of ['', ' /._-!\u{1f34a}']) {
        fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: input } })
        await user.click(screen.getByRole('button', { name: 'Convert case' }))
        expect(await screen.findByText('The result is empty.')).toBeTruthy()
        expect(screen.queryByRole('alert')).toBeNull()
        expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Copy' }).disabled).toBe(true)
        expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download' }).disabled).toBe(true)
      }
    }
  })

  it('keeps markup inert and path text outside storage, routes, and requests', async () => {
    const user = userEvent.setup()
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const input = '<img src="https://example.test/case-private" onerror="alert(1)">'
    window.history.replaceState(null, '', '/#case')
    render(<App />)
    fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: input } })
    await user.click(screen.getByRole('button', { name: 'Convert case' }))
    expect((await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })).value).toBe(input)
    expect(document.querySelector('img, iframe')).toBeNull()
    await user.selectOptions(screen.getByRole('combobox', { name: 'Convert to' }), 'path')
    expect(screen.getByText(/not a filesystem-safe path/)).toBeTruthy()
    fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: '../CON\\NUL case-private' } })
    await user.click(screen.getByRole('button', { name: 'Convert case' }))
    expect((await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })).value).toBe('con/nul/case/private')
    expect(screen.queryByRole('link', { name: 'con/nul/case/private' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Add Case converter to favorites' }))
    expect(window.localStorage.getItem(PREFERENCES_KEY)).not.toContain('case-private')
    expect(window.localStorage.getItem(PREFERENCES_KEY)).not.toContain('con/nul')
    expect(window.sessionStorage.length).toBe(0)
    expect(window.location.hash).toBe('#case')
    expect(window.history.state).toBeNull()
    expect(fetch).not.toHaveBeenCalled()
  })

  it.each([false, true])('preserves navigation ownership for a pending path result (prevented: %s)', async (prevented) => {
    const user = userEvent.setup()
    let finish: ((result: catalog.ToolResult) => void) | undefined
    vi.spyOn(catalog, 'runTool').mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    window.history.replaceState(null, '', '/#case')
    render(<App />)
    await user.selectOptions(screen.getByRole('combobox', { name: 'Convert to' }), 'path')
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Convert case' }))
    const link = screen.getByRole('link', { name: 'Text counts' })
    link.addEventListener('click', () => finish?.({ text: 'make/useful/things', message: 'Converted text.' }), { once: true })
    if (prevented) window.addEventListener('click', (event) => event.preventDefault(), { once: true })
    fireEvent.click(link)
    if (prevented) {
      expect((await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })).value).toBe('make/useful/things')
      expect(window.location.hash).toBe('#case')
      expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Input' }).value).toBe('make UsefulThings')
    } else {
      await screen.findByRole('heading', { name: 'Text counts', level: 1 })
      expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
      expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Input' }).value).toBe('')
    }
  })
})
