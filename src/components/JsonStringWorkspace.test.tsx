// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { PREFERENCES_KEY } from '../preferences'

beforeEach(() => {
  window.history.replaceState(null, '', '/')
  window.localStorage.clear()
  window.localStorage.setItem(PREFERENCES_KEY, JSON.stringify({ theme: 'system', favorites: [], explicitRunButton: true }))
})
afterEach(() => cleanup())

describe('JSON string workspace', () => {
  it('discovers escape/unescape, copies a complete literal, and invalidates output when switching direction', async () => {
    const user = userEvent.setup()
    const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    render(<App />)
    await user.type(screen.getByRole('searchbox', { name: 'Find a tool' }), 'unescape')
    await user.click(screen.getByRole('link', { name: 'JSON string escapes' }))
    await screen.findByRole('heading', { name: 'JSON string escapes', level: 1 })

    const text = '\uFEFFjson-private-4739 "quote" / C:\\tools\n\u{1f34a}\n<img src=x onerror=alert(1)>'
    await user.click(screen.getByRole('textbox', { name: 'Input' }))
    await user.paste(text)
    await user.click(screen.getByRole('button', { name: 'Convert JSON string' }))
    expect((await screen.findByRole('textbox', { name: 'Result text' }) as HTMLTextAreaElement).value).toBe(JSON.stringify(text))
    await user.click(screen.getByRole('button', { name: 'Copy' }))
    expect(clipboard).toHaveBeenLastCalledWith(JSON.stringify(text))
    expect(document.querySelector('img, iframe')).toBeNull()
    expect(window.location.hash).toBe('#json-string')
    expect(window.history.state ?? null).toBeNull()
    expect(window.localStorage.getItem(PREFERENCES_KEY)).not.toContain('json-private-4739')

    await user.selectOptions(screen.getByRole('combobox', { name: 'Operation' }), 'decode')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect((screen.getByRole('button', { name: 'Copy' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: 'Download' }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.queryByText('Result copied to your clipboard.')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    const literal = (screen.getByRole('textbox', { name: 'Input' }) as HTMLTextAreaElement).value
    await user.click(screen.getByRole('button', { name: 'Convert JSON string' }))
    expect((await screen.findByRole('textbox', { name: 'Result text' }) as HTMLTextAreaElement).value).toBe(JSON.parse(literal))
    fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: '"changed"' } })
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
  })

  it.each([
    [String.raw`"\q"`, 'Invalid JSON string literal'],
    ['{"text":"not a string root"}', 'root must be a string'],
  ])('reports invalid decode input %s without success output', async (input, message) => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#json-string')
    render(<App />)
    await user.selectOptions(screen.getByRole('combobox', { name: 'Operation' }), 'decode')
    fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: input } })
    await user.click(screen.getByRole('button', { name: 'Convert JSON string' }))
    const error = await screen.findByRole('alert')
    expect(error.textContent).toContain(message)
    expect(document.activeElement).toBe(error)
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect((screen.getByRole('button', { name: 'Download' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('treats empty text encoding and empty-string decoding as successful runs', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#json-string')
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Convert JSON string' }))
    expect((await screen.findByRole('textbox', { name: 'Result text' }) as HTMLTextAreaElement).value).toBe('""')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Operation' }), 'decode')
    fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: '""' } })
    await user.click(screen.getByRole('button', { name: 'Convert JSON string' }))
    expect(await screen.findByText('The result is empty.')).toBeTruthy()
    expect(screen.getByText('Decoded a JSON string literal without changing its text.')).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
