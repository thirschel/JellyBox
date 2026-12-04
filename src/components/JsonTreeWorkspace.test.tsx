// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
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
afterEach(cleanup)

describe('JSON tree viewer workspace', () => {
  it('discovers the Data tool and expands/collapses real nested lists with exact primitive tokens', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.type(screen.getByRole('searchbox', { name: 'Find a tool' }), 'JSON tree viewer')
    const link = screen.getByRole('link', { name: 'JSON tree viewer' })
    expect(link.closest('.nav-group')?.querySelector('.suite-button')?.getAttribute('aria-label')).toBe('Data & formats')
    await user.click(link)
    await screen.findByRole('heading', { name: 'JSON tree viewer', level: 1 })
    await user.click(screen.getByRole('button', { name: 'Use example' }))
    await user.click(screen.getByRole('button', { name: 'View JSON tree' }))
    const tree = await screen.findByRole('region', { name: 'JSON tree' })
    expect(tree.querySelectorAll('li')).toHaveLength(8)
    expect(tree.querySelector('details')?.open).toBe(true)
    const nested = within(tree).getByText('"nested"')
    expect(nested.closest('details')?.hasAttribute('open')).toBe(false)
    await user.click(nested)
    expect(nested.closest('details')?.hasAttribute('open')).toBe(true)
    const items = within(tree).getByText('"items"')
    await user.click(items)
    expect(items.closest('details')?.hasAttribute('open')).toBe(true)
    expect(within(tree).getByText('9007199254740993')).toBeTruthy()
    expect(within(tree).getByText('1e400')).toBeTruthy()
    expect(within(tree).getByText('-0')).toBeTruthy()
    await user.click(items)
    expect(items.closest('details')?.hasAttribute('open')).toBe(false)
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    const sourceSummary = screen.getByText('Original JSON', { selector: 'summary' })
    expect(sourceSummary.closest('details')?.hasAttribute('open')).toBe(false)
    await user.click(sourceSummary)
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Original JSON' }).readOnly).toBe(true)
    fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: '{}' } })
    expect(screen.queryByRole('region', { name: 'JSON tree' })).toBeNull()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Copy' }).disabled).toBe(true)
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download' }).disabled).toBe(true)
  })

  it('copies/downloads the complete original JSON and offers manual selection if clipboard access fails', async () => {
    const user = userEvent.setup()
    const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValueOnce(new Error('Clipboard permission denied.')).mockResolvedValue()
    const originalCreate = URL.createObjectURL
    const originalRevoke = URL.revokeObjectURL
    const createUrl = vi.fn((_blob: Blob) => 'blob:json-tree-result')
    URL.createObjectURL = createUrl
    URL.revokeObjectURL = vi.fn()
    const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe('jellybox-json-tree.json')
    })
    try {
      window.history.replaceState(null, '', '/#json-tree')
      render(<App />)
      const input = ' \n{"z":9007199254740993,"a":"\\u0061","b":1e400}\t '
      fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: input } })
      await user.click(screen.getByRole('button', { name: 'View JSON tree' }))
      await screen.findByRole('region', { name: 'JSON tree' })
      await user.click(screen.getByRole('button', { name: 'Copy' }))
      expect((await screen.findByRole('alert')).textContent).toContain('copy it with your keyboard')
      await user.click(screen.getByText('Original JSON', { selector: 'summary' }))
      expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Original JSON' }).value).toBe(input)
      await user.click(screen.getByRole('button', { name: 'Copy' }))
      expect(clipboard).toHaveBeenLastCalledWith(input)
      await user.click(screen.getByRole('button', { name: 'Download' }))
      expect(download).toHaveBeenCalledOnce()
      const blob = createUrl.mock.calls[0]?.[0]
      if (!blob) throw new Error('Expected original JSON download')
      expect(blob.type).toBe('application/json;charset=utf-8')
      const downloaded = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result))
        reader.onerror = () => reject(reader.error)
        reader.readAsText(blob)
      })
      expect(downloaded).toBe(input)
    } finally {
      cleanup()
      if (originalCreate) URL.createObjectURL = originalCreate
      else Reflect.deleteProperty(URL, 'createObjectURL')
      if (originalRevoke) URL.revokeObjectURL = originalRevoke
      else Reflect.deleteProperty(URL, 'revokeObjectURL')
    }
  })

  it('renders exactly 2,000 value nodes and rejects oversized/deep/duplicate-key trees with focused errors', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#json-tree')
    render(<App />)
    const max = '[' + '0,'.repeat(1_998) + '0]'
    fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: max } })
    await user.click(screen.getByRole('button', { name: 'View JSON tree' }))
    expect((await screen.findByRole('region', { name: 'JSON tree' })).querySelectorAll('li')).toHaveLength(2_000)
    for (const [input, message] of [
      [max.slice(0, -1) + ',0]', '2,000 value nodes'],
      ['['.repeat(21) + ']'.repeat(21), '20 nested containers'],
      ['{"a":1,"\\u0061":2}', 'duplicate decoded'],
    ]) {
      fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: input } })
      await user.click(screen.getByRole('button', { name: 'View JSON tree' }))
      const error = await screen.findByRole('alert')
      expect(error.textContent).toContain(message)
      expect(document.activeElement).toBe(error)
      expect(screen.queryByRole('region', { name: 'JSON tree' })).toBeNull()
      expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download' }).disabled).toBe(true)
    }
    fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: 'null' } })
    expect(screen.queryByRole('alert')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'View JSON tree' }))
    expect((await screen.findByRole('region', { name: 'JSON tree' })).textContent).toBe('Root: null')
  })

  it('renders markup and prototype-like names as inert private text and clears it on navigation', async () => {
    const user = userEvent.setup()
    const fetch = vi.spyOn(globalThis, 'fetch')
    const request = vi.spyOn(XMLHttpRequest.prototype, 'open')
    window.history.replaceState(null, '', '/#json-tree')
    render(<App />)
    const input = '{"__proto__":{"polluted":true},"<img>":"<img src=https://example.test/json-tree-private-4739>"}'
    fireEvent.change(screen.getByRole('textbox', { name: 'Input' }), { target: { value: input } })
    await user.click(screen.getByRole('button', { name: 'View JSON tree' }))
    const tree = await screen.findByRole('region', { name: 'JSON tree' })
    expect(tree.textContent).toContain('json-tree-private-4739')
    expect(document.querySelector('img, iframe, script')).toBeNull()
    expect(Object.hasOwn(Object.prototype, 'polluted')).toBe(false)
    expect(fetch).not.toHaveBeenCalled()
    expect(request).not.toHaveBeenCalled()
    expect(window.location.hash).toBe('#json-tree')
    expect(window.history.state).toBeNull()
    expect(JSON.parse(window.localStorage.getItem(PREFERENCES_KEY) ?? '{}')).toEqual({ theme: 'system', favorites: [], recentTools: [{ id: 'json-tree', lastUsed: expect.any(Number) }], explicitRunButton: true })
    expect(window.sessionStorage.length).toBe(0)
    await user.click(screen.getByRole('link', { name: 'JSON' }))
    await screen.findByRole('heading', { name: 'JSON', level: 1 })
    await user.click(screen.getByRole('link', { name: 'JSON tree viewer' }))
    await screen.findByRole('heading', { name: 'JSON tree viewer', level: 1 })
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Input' }).value).toBe('')
    expect(screen.queryByRole('region', { name: 'JSON tree' })).toBeNull()
  })
})
