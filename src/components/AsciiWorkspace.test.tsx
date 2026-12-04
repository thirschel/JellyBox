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

describe('ASCII reference workspace', () => {
  it('discovers decimal lookup, copies the complete result, and clears stale output before showing the full table', async () => {
    const user = userEvent.setup()
    const copy = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    render(<App />)
    await user.type(screen.getByRole('searchbox', { name: 'Find a tool' }), 'ASCII')
    await user.click(screen.getByRole('link', { name: 'ASCII reference' }))
    await screen.findByRole('heading', { name: 'ASCII reference', level: 1 })
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Look up ASCII' }))
    const output = (await screen.findByRole('textbox', { name: 'Result text' }) as HTMLTextAreaElement).value
    expect(output).toContain(' 65  41   101  01000001  "A"')
    await user.click(screen.getByRole('button', { name: 'Copy' }))
    expect(copy).toHaveBeenLastCalledWith(output)
    fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: '' } })
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Look up ASCII' }))
    expect((await screen.findByRole('textbox', { name: 'Result text' }) as HTMLTextAreaElement).value.split('\n')).toHaveLength(129)
    expect(window.location.hash).toBe('#ascii')
    expect(Object.keys(JSON.parse(window.localStorage.getItem(PREFERENCES_KEY) ?? '{}'))).toEqual(['theme', 'favorites', 'recentTools', 'explicitRunButton'])
    expect(JSON.parse(window.localStorage.getItem(PREFERENCES_KEY) ?? '{}').recentTools).toEqual([{ id: 'ascii', lastUsed: expect.any(Number) }])
  })

  it('focuses invalid-range errors without exposing a result, and recovers after editing', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#ascii')
    render(<App />)
    fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: '128' } })
    await user.click(screen.getByRole('button', { name: 'Look up ASCII' }))
    const error = await screen.findByRole('alert')
    expect(error.textContent).toContain('0 to 127')
    expect(document.activeElement).toBe(error)
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: '127' } })
    await user.click(screen.getByRole('button', { name: 'Look up ASCII' }))
    expect((await screen.findByRole('textbox', { name: 'Result text' }) as HTMLTextAreaElement).value).toContain('DEL')
  })
})
