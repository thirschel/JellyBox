// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { PREFERENCES_KEY } from '../preferences'

beforeEach(() => {
  window.history.replaceState(null, '', '/')
  window.localStorage.clear()
  window.localStorage.setItem(PREFERENCES_KEY, JSON.stringify({ theme: 'system', favorites: [], explicitRunButton: true }))
})
afterEach(cleanup)

describe('UTF-8 decimal workspace', () => {
  it('discovers the Data tool, runs both examples, and clears exports after option/input edits', async () => {
    const user = userEvent.setup()
    const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    render(<App />)
    await user.type(screen.getByRole('searchbox', { name: 'Find a tool' }), 'decimal')
    const link = screen.getByRole('link', { name: 'UTF-8 decimal' })
    expect(link.closest('.nav-group')?.querySelector('.suite-button')?.getAttribute('aria-label')).toBe('Data & formats')
    await user.click(link)
    await screen.findByRole('heading', { name: 'UTF-8 decimal', level: 1 })
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Convert text' }))
    const decimal = '99 97 102 195 169 32 240 159 141 138'
    expect((await screen.findByRole('textbox', { name: 'Result text' }) as HTMLTextAreaElement).value).toBe(decimal)
    await user.click(screen.getByRole('button', { name: 'Copy' }))
    expect(clipboard).toHaveBeenLastCalledWith(decimal)

    await user.selectOptions(screen.getByRole('combobox', { name: 'Operation' }), 'decode')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect((screen.getByRole('button', { name: 'Copy' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: 'Download' }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.queryByText('Result copied to your clipboard.')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Convert text' }))
    expect((await screen.findByRole('textbox', { name: 'Result text' }) as HTMLTextAreaElement).value).toBe('caf\u00e9 \u{1f34a}')
    await user.type(screen.getByRole('textbox', { name: 'Input' }), ' 65')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect((screen.getByRole('button', { name: 'Copy' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it.each([
    { input: '+65', message: 'decimal byte integers' },
    { input: '256', message: 'between 0 and 255 inclusive' },
    { input: '255', message: 'not valid UTF-8' },
  ])('shows a focused error for $input and recovers after editing', async ({ input, message }) => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#decimal')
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
    await user.type(screen.getByRole('textbox', { name: 'Input' }), '65 66')
    expect(screen.queryByRole('alert')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Convert text' }))
    expect((await screen.findByRole('textbox', { name: 'Result text' }) as HTMLTextAreaElement).value).toBe('AB')
  })

  it('uses the shared empty-result state for empty encode and whitespace-only decode', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#decimal')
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
})
