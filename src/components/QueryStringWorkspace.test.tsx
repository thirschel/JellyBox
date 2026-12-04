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
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('query string workspace', () => {
  it('discovers and runs the tool while keeping input and decoded markup out of routes, storage, and the DOM', async () => {
    const user = userEvent.setup()
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    render(<App />)
    await user.type(screen.getByRole('searchbox', { name: 'Find a tool' }), 'query string')
    expect(screen.getAllByRole('link').filter((link) => link.classList.contains('tool-link'))).toHaveLength(1)
    await user.click(screen.getByRole('link', { name: 'Query string' }))
    await screen.findByRole('heading', { name: 'Query string', level: 1 })
    const input = 'tag=one&flag&tag=two&=value&markup=%3Cimg+src%3Dx+onerror%3Dalert(1)%3E&next=https%3A%2F%2Fexample.test%2Fprivate-query-4739'
    await user.click(screen.getByRole('textbox', { name: 'Input' }))
    await user.paste(input)
    await user.click(screen.getByRole('button', { name: 'Convert query' }))
    expect(JSON.parse((await screen.findByRole('textbox', { name: 'Result text' }) as HTMLTextAreaElement).value)).toEqual([
      ['tag', 'one'], ['flag', ''], ['tag', 'two'], ['', 'value'],
      ['markup', '<img src=x onerror=alert(1)>'], ['next', 'https://example.test/private-query-4739'],
    ])
    expect(document.querySelector('img, iframe')).toBeNull()
    expect(fetch).not.toHaveBeenCalled()
    expect(window.location.hash).toBe('#query-string')
    expect(window.history.state ?? null).toBeNull()
    expect(window.localStorage.getItem(PREFERENCES_KEY)).not.toContain(input)
    expect(window.localStorage.getItem(PREFERENCES_KEY)).not.toContain('private-query-4739')
    await user.clear(screen.getByRole('searchbox', { name: 'Find a tool' }))
    await user.click(screen.getByRole('link', { name: 'JSON' }))
    await screen.findByRole('heading', { name: 'JSON', level: 1 })
    await user.click(screen.getByRole('link', { name: 'Query string' }))
    await screen.findByRole('heading', { name: 'Query string', level: 1 })
    expect((screen.getByRole('textbox', { name: 'Input' }) as HTMLTextAreaElement).value).toBe('')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
  })

  it('copies and downloads the correct formats and invalidates results on mode or input changes', async () => {
    const user = userEvent.setup()
    const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    const createUrl = vi.fn((_blob: Blob) => 'blob:query-export')
    const revokeUrl = vi.fn()
    vi.stubGlobal('URL', class extends URL {
      static createObjectURL = createUrl
      static revokeObjectURL = revokeUrl
    })
    const downloads: string[] = []
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      downloads.push(this.download)
    })
    window.history.replaceState(null, '', '/#query-string')
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Convert query' }))
    const parsed = (await screen.findByRole('textbox', { name: 'Result text' }) as HTMLTextAreaElement).value
    await user.click(screen.getByRole('button', { name: 'Copy' }))
    expect(clipboard).toHaveBeenLastCalledWith(parsed)
    await user.click(screen.getByRole('button', { name: 'Download' }))
    expect(downloads).toEqual(['jellybox-query-string.json'])
    expect(createUrl.mock.calls[0]?.[0].type).toBe('application/json;charset=utf-8')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Operation' }), 'build')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect(screen.queryByText('Result copied to your clipboard.')).toBeNull()
    expect(screen.queryByText('Download requested. Check your browser downloads.')).toBeNull()
    expect((screen.getByRole('button', { name: 'Copy' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: 'Download' }) as HTMLButtonElement).disabled).toBe(true)
    expect(revokeUrl).toHaveBeenCalledWith('blob:query-export')
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Convert query' }))
    const built = (await screen.findByRole('textbox', { name: 'Result text' }) as HTMLTextAreaElement).value
    expect(built).toBe('tag=tea+%26+coffee&tag=Jellybox&empty=')
    await user.click(screen.getByRole('button', { name: 'Copy' }))
    expect(clipboard).toHaveBeenLastCalledWith(built)
    await user.click(screen.getByRole('button', { name: 'Download' }))
    expect(downloads).toEqual(['jellybox-query-string.json', 'jellybox-query-string.txt'])
    expect(createUrl.mock.calls[1]?.[0].type).toBe('text/plain;charset=utf-8')
    await user.type(screen.getByRole('textbox', { name: 'Input' }), ' ')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect((screen.getByRole('button', { name: 'Download' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('focuses strict decoding and builder-shape errors and clears them when options change', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#query-string')
    render(<App />)
    await user.click(screen.getByRole('textbox', { name: 'Input' }))
    await user.paste('key=%ED%A0%80')
    await user.click(screen.getByRole('button', { name: 'Convert query' }))
    const error = await screen.findByRole('alert')
    expect(error.textContent).toContain('percent escapes or UTF-8')
    expect(document.activeElement).toBe(error)
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    await user.selectOptions(screen.getByRole('combobox', { name: 'Operation' }), 'build')
    expect(screen.queryByRole('alert')).toBeNull()
    await user.clear(screen.getByRole('textbox', { name: 'Input' }))
    await user.paste('[["key",123]]')
    await user.click(screen.getByRole('button', { name: 'Convert query' }))
    expect((await screen.findByRole('alert')).textContent).toContain('exactly two strings')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('shows empty parse/build results without inventing query pairs or output characters', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#query-string')
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Convert query' }))
    expect((await screen.findByRole('textbox', { name: 'Result text' }) as HTMLTextAreaElement).value).toBe('[]')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Operation' }), 'build')
    await user.click(screen.getByRole('textbox', { name: 'Input' }))
    await user.paste('[]')
    await user.click(screen.getByRole('button', { name: 'Convert query' }))
    expect(await screen.findByText('The result is empty.')).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
  })
})
