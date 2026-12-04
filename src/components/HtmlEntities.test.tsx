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
  window.sessionStorage.clear()
})
afterEach(() => cleanup())

describe('HTML entities workspace', () => {
  it('discovers the Data tool, runs both examples, and invalidates results on input and option changes', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.type(screen.getByRole('searchbox', { name: 'Find a tool' }), 'HTML entities')
    const link = screen.getByRole('link', { name: 'HTML entities' })
    expect(link.closest('.nav-group')?.querySelector('.suite-button')?.getAttribute('aria-label')).toBe('Data & formats')
    await user.click(link)
    await screen.findByRole('heading', { name: 'HTML entities', level: 1 })
    expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Operation' }).value).toBe('encode')
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Convert entities' }))
    expect((await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })).value).toBe('&lt;strong title=&quot;Jellybox&#39;s tools&quot;&gt;Tea &amp; coffee&lt;/strong&gt;')
    await user.type(screen.getByRole('textbox', { name: 'Input' }), ' ')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Copy' }).disabled).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Convert entities' }))
    await screen.findByRole('textbox', { name: 'Result text' })
    await user.selectOptions(screen.getByRole('combobox', { name: 'Operation' }), 'decode')
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download' }).disabled).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Convert entities' }))
    expect((await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })).value).toBe('<strong>Tea & coffee</strong> \u00a9 \u{1f34a}')
  })

  it('keeps decoded markup inert and private, and copies/downloads the complete result as plain text', async () => {
    const user = userEvent.setup()
    const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    const fetch = vi.spyOn(globalThis, 'fetch')
    const request = vi.spyOn(XMLHttpRequest.prototype, 'open')
    const parse = vi.spyOn(DOMParser.prototype, 'parseFromString')
    const alert = vi.spyOn(window, 'alert').mockImplementation(() => {})
    const originalCreate = URL.createObjectURL
    const originalRevoke = URL.revokeObjectURL
    const createUrl = vi.fn((_blob: Blob) => 'blob:html-entities-result')
    const revokeUrl = vi.fn()
    URL.createObjectURL = createUrl
    URL.revokeObjectURL = revokeUrl
    let downloadName = ''
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      downloadName = this.download
    })
    try {
      window.history.replaceState(null, '', '/#html-entities')
      render(<App />)
      await user.selectOptions(screen.getByRole('combobox', { name: 'Operation' }), 'decode')
      const input = '&lt;/textarea&gt;&lt;img src="https://example.test/private-4739" onerror="alert(1)"&gt;&lt;script&gt;alert(1)&lt;/script&gt;<iframe src="https://example.test/never-fetch"></iframe>&amp;lt; &#x1F34A;'
      const expected = '</textarea><img src="https://example.test/private-4739" onerror="alert(1)"><script>alert(1)</script><iframe src="https://example.test/never-fetch"></iframe>&lt; \u{1f34a}'
      await user.click(screen.getByRole('textbox', { name: 'Input' }))
      await user.paste(input)
      await user.click(screen.getByRole('button', { name: 'Convert entities' }))
      const output = await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })
      expect(output.tagName).toBe('TEXTAREA')
      expect(output.readOnly).toBe(true)
      expect(output.value).toBe(expected)
      expect(document.querySelector('img, iframe, script')).toBeNull()
      expect(parse).not.toHaveBeenCalled()
      expect(fetch).not.toHaveBeenCalled()
      expect(request).not.toHaveBeenCalled()
      expect(alert).not.toHaveBeenCalled()
      expect(window.location.hash).toBe('#html-entities')
      expect(window.history.state).toBeNull()
      expect(window.localStorage.length).toBe(1)
      expect(window.localStorage.getItem(PREFERENCES_KEY)).not.toContain('private-4739')
      expect(window.sessionStorage.length).toBe(0)
      await user.click(screen.getByRole('button', { name: 'Copy' }))
      expect(clipboard).toHaveBeenLastCalledWith(expected)
      await user.click(screen.getByRole('button', { name: 'Download' }))
      expect(createUrl).toHaveBeenCalledOnce()
      expect(downloadName).toBe('jellybox-html-entities.txt')
      const blob = createUrl.mock.calls[0]?.[0]
      if (!blob) throw new Error('Expected the complete result download')
      expect(blob.type).toBe('text/plain;charset=utf-8')
      const downloaded = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result))
        reader.onerror = () => reject(reader.error)
        reader.readAsText(blob)
      })
      expect(downloaded).toBe(expected)
      await user.selectOptions(screen.getByRole('combobox', { name: 'Operation' }), 'encode')
      expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
      expect(revokeUrl).toHaveBeenCalledWith('blob:html-entities-result')
      expect(screen.queryByText('Result copied to your clipboard.')).toBeNull()
      expect(screen.queryByText('Download requested. Check your browser downloads.')).toBeNull()
    } finally {
      cleanup()
      if (originalCreate) URL.createObjectURL = originalCreate
      else Reflect.deleteProperty(URL, 'createObjectURL')
      if (originalRevoke) URL.revokeObjectURL = originalRevoke
      else Reflect.deleteProperty(URL, 'revokeObjectURL')
    }
  })

  it('focuses Unicode errors without exporting stale results, clears errors on option changes, and accepts empty input', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#html-entities')
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Convert entities' }))
    await screen.findByRole('textbox', { name: 'Result text' })
    fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: '\ud800' } })
    await user.click(screen.getByRole('button', { name: 'Convert entities' }))
    const error = await screen.findByRole('alert')
    expect(error.textContent).toContain('unpaired Unicode surrogate')
    expect(document.activeElement).toBe(error)
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Copy' }).disabled).toBe(true)
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download' }).disabled).toBe(true)
    await user.selectOptions(screen.getByRole('combobox', { name: 'Operation' }), 'decode')
    expect(screen.queryByRole('alert')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Clear' }))
    await user.click(screen.getByRole('button', { name: 'Convert entities' }))
    expect(await screen.findByText('The result is empty.')).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
