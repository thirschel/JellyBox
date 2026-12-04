// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { PREFERENCES_KEY } from '../preferences'

beforeEach(() => {
  window.history.replaceState(null, '', '/#xml')
  window.localStorage.clear()
  window.localStorage.setItem(PREFERENCES_KEY, JSON.stringify({ theme: 'system', favorites: [], explicitRunButton: true }))
  window.sessionStorage.clear()
})
afterEach(() => cleanup())

describe('XML formatter / validator workspace', () => {
  it('formats the discoverable example, exports complete XML, and disables indentation for validate-only', async () => {
    const user = userEvent.setup()
    const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    const createUrl = vi.fn((_blob: Blob) => 'blob:xml-result')
    const revokeUrl = vi.fn()
    vi.stubGlobal('URL', class extends URL {
      static createObjectURL = createUrl
      static revokeObjectURL = revokeUrl
    })
    const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe('jellybox-xml.xml')
    })
    try {
      render(<App />)
      expect(screen.getByRole('link', { name: 'XML formatter / validator' }).closest('.nav-group')?.querySelector('.suite-button')?.getAttribute('aria-label')).toBe('Data & formats')
      expect(screen.getByText('Formatting changes structural whitespace.')).toBeTruthy()
      await user.click(screen.getByRole('button', { name: 'Use example' }))
      const input = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Input' }).value
      await user.click(screen.getByRole('button', { name: 'Run XML' }))
      const text = (await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })).value
      expect(text).toContain("\n  <tool name='XML'>Local only</tool>\n")
      expect(text).toContain('<![CDATA[<markup/>]]>')
      await user.click(screen.getByRole('button', { name: 'Copy' }))
      expect(clipboard).toHaveBeenLastCalledWith(text)
      await user.click(screen.getByRole('button', { name: 'Download' }))
      expect(download).toHaveBeenCalledOnce()
      const blob = createUrl.mock.calls[0]?.[0]
      if (!blob) throw new Error('Expected the XML download')
      expect(blob.type).toBe('application/xml;charset=utf-8')
      const downloaded = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result))
        reader.onerror = () => reject(reader.error)
        reader.readAsText(blob)
      })
      expect(downloaded).toBe(text)
      await user.selectOptions(screen.getByRole('combobox', { name: 'Indentation' }), '4')
      expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
      expect(revokeUrl).toHaveBeenCalledWith('blob:xml-result')
      await user.click(screen.getByRole('button', { name: 'Run XML' }))
      expect((await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })).value).toContain("\n    <tool name='XML'>Local only</tool>\n")
      await user.selectOptions(screen.getByRole('combobox', { name: 'Operation' }), 'validate')
      expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Indentation' }).disabled).toBe(true)
      expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
      await user.click(screen.getByRole('button', { name: 'Run XML' }))
      expect((await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })).value).toBe(input)
      expect(screen.getByText(/original text unchanged/)).toBeTruthy()
    } finally {
      cleanup()
      vi.unstubAllGlobals()
    }
  })

  it('focuses syntax/DTD/encoding/budget errors without stale results or exports', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'Run XML' }))
    await screen.findByRole('textbox', { name: 'Result text' })
    for (const [input, message] of [
      ['<r a="1" a="2"/>', 'Invalid XML'],
      ['<!DOCTYPE r SYSTEM "https://example.test/private.dtd"><r/>', 'DOCTYPE'],
      ['<?xml version="1.0" encoding="ISO-8859-1"?><r/>', 'Only absent or UTF-8'],
      ['<r>' + 'a'.repeat(99_994) + '</r>', '100,000 input'],
      ['<r>'.repeat(65) + '</r>'.repeat(65), '64 element'],
      ['', 'one root element'],
    ]) {
      fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: input } })
      await user.click(screen.getByRole('button', { name: 'Run XML' }))
      const error = await screen.findByRole('alert')
      expect(error.textContent).toContain(message)
      expect(document.activeElement).toBe(error)
      expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
      expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Copy' }).disabled).toBe(true)
      expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download' }).disabled).toBe(true)
    }
  })

  it('keeps script/image/XInclude/schema/stylesheet references inert and private and discards input on navigation', async () => {
    const user = userEvent.setup()
    const fetch = vi.spyOn(globalThis, 'fetch')
    const request = vi.spyOn(XMLHttpRequest.prototype, 'open')
    const parse = vi.spyOn(DOMParser.prototype, 'parseFromString')
    const input = '<?xml-stylesheet type="text/xsl" href="https://example.test/private-4739.xsl"?>'
      + '<r xmlns:xi="http://www.w3.org/2001/XInclude" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="https://example.test/private.xsd">'
      + '<script src="https://example.test/private.js">alert("data")</script>'
      + '<img src="https://example.test/private.png"/>'
      + '<xi:include href="https://example.test/private.xml"/>'
      + '</r>'
    render(<App />)
    fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: input } })
    await user.selectOptions(screen.getByRole('combobox', { name: 'Operation' }), 'validate')
    await user.click(screen.getByRole('button', { name: 'Run XML' }))
    const output = await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })
    expect(output.value).toBe(input)
    expect(output.readOnly).toBe(true)
    expect(parse).toHaveBeenCalledOnce()
    expect(parse.mock.calls[0]?.[1]).toBe('application/xml')
    expect(document.querySelector('img, iframe, script, include')).toBeNull()
    expect(fetch).not.toHaveBeenCalled()
    expect(request).not.toHaveBeenCalled()
    expect(window.location.hash).toBe('#xml')
    expect(window.history.state).toBeNull()
    expect(JSON.parse(window.localStorage.getItem(PREFERENCES_KEY) ?? '{}')).toEqual({ theme: 'system', favorites: [], recentTools: [{ id: 'xml', lastUsed: expect.any(Number) }], explicitRunButton: true })
    expect(window.sessionStorage.length).toBe(0)
    await user.click(screen.getByRole('link', { name: 'JSON' }))
    await screen.findByRole('heading', { name: 'JSON', level: 1 })
    await user.click(screen.getByRole('link', { name: 'XML formatter / validator' }))
    await screen.findByRole('heading', { name: 'XML formatter / validator', level: 1 })
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Input' }).value).toBe('')
  })
})
