// @vitest-environment jsdom
import { StrictMode } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WorkspaceNavigationProvider } from '../navigation'
import * as catalog from '../tools/catalog'
import type { TextToolId, ToolResult } from '../tools/catalog'
import type { TextPaste } from '../smart-paste/SmartPaste'
import { ToolWorkspace } from './ToolWorkspace'
import { ToolControls } from './ToolControls'

beforeEach(() => {
  vi.useFakeTimers()
  window.history.replaceState(null, '', '/')
  window.localStorage.clear()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

function open(id: TextToolId = 'base64', options: { explicitRunButton?: boolean; initialPaste?: TextPaste } = {}) {
  const tool = catalog.TEXT_TOOLS.find((item) => item.id === id)
  if (!tool) throw new Error(`Missing tool: ${id}`)
  return render(<StrictMode><WorkspaceNavigationProvider>
    <ToolWorkspace tool={tool} explicitRunButton={options.explicitRunButton ?? false} initialPaste={options.initialPaste} />
  </WorkspaceNavigationProvider></StrictMode>)
}

async function advance(milliseconds = 300) {
  await act(async () => { vi.advanceTimersByTime(milliseconds) })
}

function input() { return screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Input' }) }
function output() { return screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' }).value }
function edit(value: string) { fireEvent.change(input(), { target: { value } }) }

describe('concise tool guidance', () => {
  it.each(catalog.TEXT_TOOLS)('keeps $id guidance short and detailed rules collapsed', (tool) => {
    const { container } = render(<ToolControls id={tool.id} settings={catalog.DEFAULT_SETTINGS} update={() => {}} />)
    const notes = container.querySelector('.options-notes')
    const summary = notes?.querySelector(':scope > p')
    const help = notes?.querySelector('details')
    expect(summary).toBeTruthy()
    const sentences = Array.from(new Intl.Segmenter('en', { granularity: 'sentence' }).segment(summary!.textContent!))
    expect(sentences.length).toBeLessThanOrEqual(3)
    for (const sentence of sentences) expect(sentence.segment.trim().split(/\s+/).length).toBeLessThanOrEqual(24)
    expect(help?.open).toBe(false)
    expect(help?.querySelector('summary')?.textContent).toBe('Limits and format rules')
    if (tool.hasInput) {
      expect(help?.textContent).toContain('inputHint' in tool ? tool.inputHint : 'Up to 2 million code units.')
    }
  })

  it('keeps JSON-to-CSV controls above input and its full rules available on demand', () => {
    const { container } = open('json-csv')
    const options = screen.getByRole('region', { name: 'Tool options' })
    expect(options.compareDocumentPosition(input()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByRole('checkbox', { name: 'Prefix formula-like fields with an apostrophe' })).toBeTruthy()
    const help = container.querySelector<HTMLDetailsElement>('.tool-details')!
    expect(help.open).toBe(false)
    expect(help.textContent).toContain('leading whitespace can still be risky')
    expect(help.textContent).toContain('20,000 aligned cells/nodes')
    fireEvent.click(help.querySelector('summary')!)
    expect(help.open).toBe(true)
    expect(container.querySelector('#input-hint')?.textContent).not.toContain('20,000')
  })
})

describe('automatic text tool execution', () => {
  it('coalesces typing into one run 300 ms after the last edit and reruns for option changes', async () => {
    const run = vi.spyOn(catalog, 'runTool')
    open()
    expect(screen.queryByRole('button', { name: 'Convert text' })).toBeNull()
    edit('H')
    await advance(200)
    edit('Hello')
    await advance(299)
    expect(run).not.toHaveBeenCalled()
    await advance(1)
    expect(run).toHaveBeenCalledOnce()
    expect(output()).toBe('SGVsbG8=')
    edit('SGVsbG8=')
    fireEvent.change(screen.getByRole('combobox', { name: 'Operation' }), { target: { value: 'decode' } })
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    await advance()
    expect(output()).toBe('Hello')
    expect(run).toHaveBeenCalledTimes(2)
    await advance(1000)
    expect(run).toHaveBeenCalledTimes(2)
  })

  it('shows automatic errors without moving focus and recovers on the next edit', async () => {
    open('json')
    input().focus()
    edit('{')
    await advance()
    expect(screen.getByRole('alert').textContent).toContain('Invalid JSON')
    expect(document.activeElement).toBe(input())
    edit('{"valid":true}')
    expect(screen.queryByRole('alert')).toBeNull()
    await advance()
    expect(output()).toContain('"valid": true')
    expect(document.activeElement).toBe(input())
  })

  it('runs immediately with the shortcut, focuses explicit errors, and cancels the pending automatic run', async () => {
    const run = vi.spyOn(catalog, 'runTool')
    open('json')
    input().focus()
    edit('invalid')
    await advance(150)
    await act(async () => { fireEvent.keyDown(input(), { key: 'Enter', ctrlKey: true }) })
    expect(run).toHaveBeenCalledOnce()
    expect(document.activeElement).toBe(screen.getByRole('alert'))
    await advance(1000)
    expect(run).toHaveBeenCalledOnce()
  })

  it('does not run until an IME composition finishes', async () => {
    const run = vi.spyOn(catalog, 'runTool')
    open()
    fireEvent.compositionStart(input())
    edit('composing')
    await advance(1000)
    expect(run).not.toHaveBeenCalled()
    fireEvent.keyDown(input(), { key: 'Enter', ctrlKey: true, isComposing: true })
    expect(run).not.toHaveBeenCalled()
    fireEvent.compositionEnd(input())
    await advance(299)
    expect(run).not.toHaveBeenCalled()
    await advance(1)
    expect(run).toHaveBeenCalledOnce()
  })

  it.each(['clear', 'navigation', 'unmount'] as const)('cancels a pending run on %s', async (action) => {
    const run = vi.spyOn(catalog, 'runTool')
    const view = open()
    edit('discard me')
    await advance(299)
    if (action === 'clear') fireEvent.click(screen.getByRole('button', { name: 'Clear' }))
    else if (action === 'navigation') fireEvent(window, new Event('pagehide'))
    else view.unmount()
    await advance(1000)
    expect(run).not.toHaveBeenCalled()
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
  })

  it('discards an old asynchronous completion after a newer automatic result', async () => {
    let finish!: (result: ToolResult) => void
    const run = vi.spyOn(catalog, 'runTool')
      .mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
      .mockResolvedValue({ text: 'current digest', message: 'Current result.' })
    open('hash')
    edit('old')
    await advance()
    edit('new')
    await advance()
    expect(output()).toBe('current digest')
    await act(async () => { finish({ text: 'stale digest', message: 'Old result.' }) })
    expect(output()).toBe('current digest')
    expect(run).toHaveBeenCalledTimes(2)
  })

  it('automatically processes Smart Paste input without persisting it', async () => {
    open('base64', { initialPaste: { tool: 'base64', text: 'private-paste-4739' } })
    await advance()
    expect(output()).toBe('cHJpdmF0ZS1wYXN0ZS00NzM5')
    expect(window.localStorage.length).toBe(0)
    expect(window.location.hash).toBe('')
  })

  it('clears a Smart Paste error and runs again when options change', async () => {
    const run = vi.spyOn(catalog, 'runTool')
    open('json', { initialPaste: { tool: 'json', text: '{"bad":}', error: 'Initial paste rejected.' } })
    expect(screen.getByRole('alert').textContent).toBe('Initial paste rejected.')
    fireEvent.change(screen.getByRole('combobox', { name: 'Operation' }), { target: { value: 'minify' } })
    expect(screen.queryByText('Initial paste rejected.')).toBeNull()
    await advance()
    expect(run).toHaveBeenCalledOnce()
    expect(screen.getByRole('alert').textContent).toContain('Invalid JSON')
  })

  it('does not schedule a duplicate run after an explicit Smart Paste retry', async () => {
    const run = vi.spyOn(catalog, 'runTool')
    open('json', { initialPaste: { tool: 'json', text: '{"bad":}', error: 'Initial paste rejected.' } })
    await act(async () => { fireEvent.keyDown(input(), { key: 'Enter', ctrlKey: true }) })
    expect(run).toHaveBeenCalledOnce()
    await advance(1000)
    expect(run).toHaveBeenCalledOnce()
  })

  it('focuses an unchanged automatic validation error when explicitly retried', async () => {
    open('json')
    input().focus()
    edit('invalid')
    await advance()
    expect(document.activeElement).toBe(input())
    await act(async () => { fireEvent.keyDown(input(), { key: 'Enter', ctrlKey: true }) })
    expect(document.activeElement).toBe(screen.getByRole('alert'))
  })

  it('keeps empty input valid after editing but leaves Clear empty', async () => {
    open()
    edit('a')
    await advance()
    edit('')
    await advance()
    expect(screen.getByText('The result is empty.')).toBeTruthy()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Copy' }).disabled).toBe(true)
    edit('another')
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }))
    await advance()
    expect(screen.queryByText('The result is empty.')).toBeNull()
  })

  it('runs at the 50,000-unit boundary and requires an explicit action above it', async () => {
    const run = vi.spyOn(catalog, 'runTool').mockResolvedValue({ text: 'complete output', message: 'Complete.' })
    open()
    edit('a'.repeat(50_000))
    await advance()
    expect(run).toHaveBeenCalledOnce()
    edit('a'.repeat(50_001))
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    await advance(1000)
    expect(run).toHaveBeenCalledOnce()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Convert text' })) })
    expect(run).toHaveBeenCalledTimes(2)
    edit('small again')
    expect(screen.queryByRole('button', { name: 'Convert text' })).toBeNull()
    await advance()
    expect(run).toHaveBeenCalledTimes(3)
  })

  it('counts secondary text fields toward the automatic-run limit', async () => {
    const run = vi.spyOn(catalog, 'runTool').mockResolvedValue({ text: 'complete output', message: 'Complete.' })
    open('json-path')
    fireEvent.change(screen.getByRole('textbox', { name: 'JSON document' }), { target: { value: ' '.repeat(49_999) } })
    fireEvent.change(screen.getByRole('textbox', { name: 'JSONPath expression' }), { target: { value: '$.' } })
    await advance()
    expect(run).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Run JSONPath' })).toBeTruthy()
  })

  it('does not run automatically when Explicit run button is on', async () => {
    const run = vi.spyOn(catalog, 'runTool')
    open('base64', { explicitRunButton: true })
    edit('Hello')
    await advance(1000)
    expect(run).not.toHaveBeenCalled()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Convert text' })) })
    expect(output()).toBe('SGVsbG8=')
    await advance(1000)
    expect(run).toHaveBeenCalledOnce()
  })
})

describe('automatic generators', () => {
  it('honors explicit-run mode and supports the shortcut from generator options', async () => {
    const run = vi.spyOn(catalog, 'runTool').mockResolvedValue({ text: 'generated values', message: 'Generated.' })
    open('uuid', { explicitRunButton: true })
    await advance(1000)
    expect(run).not.toHaveBeenCalled()
    await act(async () => { fireEvent.keyDown(screen.getByRole('spinbutton', { name: 'Quantity' }), { key: 'Enter', ctrlKey: true }) })
    expect(run).toHaveBeenCalledOnce()
  })

  it.each(['uuid', 'password', 'random-string'] as const)('generates %s on open and option changes, retaining Generate for fresh values', async (id) => {
    const run = vi.spyOn(catalog, 'runTool').mockResolvedValue({ text: 'generated values', message: 'Generated.' })
    open(id)
    const tool = catalog.TEXT_TOOLS.find((item) => item.id === id)!
    expect(screen.getByRole('button', { name: tool.action })).toBeTruthy()
    await advance()
    expect(run).toHaveBeenCalledOnce()
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Quantity' }), { target: { value: '2' } })
    await advance()
    expect(run).toHaveBeenCalledTimes(2)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: tool.action })) })
    expect(run).toHaveBeenCalledTimes(3)
    await advance(1000)
    expect(run).toHaveBeenCalledTimes(3)
    const quantity = screen.getByRole('spinbutton', { name: 'Quantity' })
    fireEvent.compositionStart(quantity)
    fireEvent.compositionEnd(quantity)
    await advance(1000)
    expect(run).toHaveBeenCalledTimes(3)
  })

  it('keeps large generation batches manual', async () => {
    const run = vi.spyOn(catalog, 'runTool').mockResolvedValue({ text: 'generated values', message: 'Generated.' })
    open('password')
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Length' }), { target: { value: '1000' } })
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Quantity' }), { target: { value: '51' } })
    await advance(1000)
    expect(run).not.toHaveBeenCalled()
    expect(screen.getByText('Large generation batch. Choose Generate when ready.')).toBeTruthy()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Generate passwords' })) })
    expect(run).toHaveBeenCalledOnce()
  })
})
