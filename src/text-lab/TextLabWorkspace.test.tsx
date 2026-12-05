// @vitest-environment jsdom
import { Blob as NodeBlob } from 'node:buffer'
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { PREFERENCES_KEY } from '../preferences'
import * as catalog from '../tools/catalog'
import { LOCAL_TASK_TIMEOUT_MS } from '../workers/useLocalWorker'
import { compareLines } from './diff'
import { MAX_REGEX_INPUT_UNITS } from './model'
import type { TextLabResult } from './model'
import type { TextLabWorkerRequest } from './protocol'
import { testRegex } from './regex'
import { useTextLabWorker } from './useTextLabWorker'

const race = vi.hoisted(() => ({ replaceBeforeEffects: false, currentAfterChange: true }))

vi.mock('../components/ResultPanel', async (importOriginal) => {
  const original = await importOriginal<typeof import('../components/ResultPanel')>()
  const { useLayoutEffect } = await import('react')
  return {
    ResultPanel(props: Parameters<typeof original.ResultPanel>[0]) {
      useLayoutEffect(() => {
        if (!race.replaceBeforeEffects || !props.result) return
        race.replaceBeforeEffects = false
        fireEvent.change(document.getElementById('text-lab-input')!, { target: { value: 'replacement before effects' } })
        race.currentAfterChange = props.isCurrentResult?.() ?? true
      })
      return <original.ResultPanel {...props} />
    },
  }
})

class TestWorker {
  static instances: TestWorker[] = []
  onmessage: ((event: MessageEvent<unknown>) => void) | null = null
  onerror: ((event: ErrorEvent) => void) | null = null
  onmessageerror: (() => void) | null = null
  terminate = vi.fn()
  postMessage = vi.fn<(request: TextLabWorkerRequest) => void>()

  constructor(readonly url: URL, readonly options: WorkerOptions) {
    TestWorker.instances.push(this)
  }

  get request() {
    const request = this.postMessage.mock.lastCall?.[0]
    if (!request) throw new Error('No text request was sent')
    return request
  }

  send(body: unknown) {
    this.onmessage?.(new MessageEvent('message', { data: body }))
  }

  finish(result: TextLabResult) {
    this.send({ id: this.request.id, tool: this.request.tool, kind: 'result', result })
  }
}

function lastWorker() {
  const worker = TestWorker.instances.at(-1)
  if (!worker) throw new Error('No text worker was created')
  return worker
}

const regexResult = () => testRegex({ tool: 'regex', pattern: '(?<word>.*)', input: 'private-value-4739', flags: '' })
const diffResult = () => compareLines({ tool: 'diff', before: 'old\n', after: 'new\n' })
const createUrl = vi.fn<(blob: Blob) => string>(() => 'blob:text-owned')
const revokeUrl = vi.fn()
const downloaded: { href: string; filename: string }[] = []

function open(tool = 'regex') {
  window.history.replaceState(null, '', `/#${tool}`)
  return render(<App />)
}

function toolLink(name: string) {
  screen.getByRole('navigation', { name: 'Tool suites' })
    .querySelectorAll<HTMLButtonElement>('button[aria-expanded="false"]').forEach((button) => fireEvent.click(button))
  return screen.getByRole<HTMLAnchorElement>('link', { name })
}

async function complete(user: ReturnType<typeof userEvent.setup>, tool: 'regex' | 'diff' = 'regex', result = tool === 'regex' ? regexResult() : diffResult()) {
  await user.click(screen.getByRole('button', { name: 'Use example' }))
  await user.click(screen.getByRole('button', { name: tool === 'regex' ? 'Test pattern' : 'Compare text' }))
  act(() => lastWorker().finish(result))
}

beforeEach(() => {
  vi.stubGlobal('Worker', TestWorker)
  vi.stubGlobal('Blob', NodeBlob)
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = createUrl
    static revokeObjectURL = revokeUrl
  })
  TestWorker.instances = []
  downloaded.length = 0
  createUrl.mockClear()
  revokeUrl.mockClear()
  race.replaceBeforeEffects = false
  race.currentAfterChange = true
  window.history.replaceState(null, '', '/')
  window.localStorage.clear()
  window.localStorage.setItem(PREFERENCES_KEY, JSON.stringify({ theme: 'system', favorites: [], explicitRunButton: true }))
  window.sessionStorage.clear()
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    downloaded.push({ href: this.href, filename: this.download })
  })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('text worker adapter and lifecycle', () => {
  it('uses the shared absolute deadline, not a progress-reset timeout', () => {
    vi.useFakeTimers()
    const { result } = renderHook(useTextLabWorker)
    act(() => result.current.run({ tool: 'regex', pattern: '(a+)+$', input: 'a!', flags: 'g' }))
    const worker = lastWorker()
    expect(worker.url.pathname).toContain('text-lab.worker.ts')
    expect(worker.options).toEqual({ type: 'module', name: 'jellybox-text-lab' })
    act(() => vi.advanceTimersByTime(LOCAL_TASK_TIMEOUT_MS - 1))
    act(() => worker.send({ id: worker.request.id, tool: 'regex', kind: 'stage', stage: 'matching' }))
    expect(result.current.state).toEqual({ status: 'running', stage: 'matching' })
    act(() => vi.advanceTimersByTime(1))
    expect(result.current.state).toMatchObject({ status: 'error', message: expect.stringContaining('30 seconds') })
    expect(worker.terminate).toHaveBeenCalledOnce()
  })

  it('rejects source bounds before creating a worker and rejects mismatched payload tools', () => {
    const { result } = renderHook(useTextLabWorker)
    act(() => result.current.run({ tool: 'regex', pattern: '', input: 'x'.repeat(MAX_REGEX_INPUT_UNITS + 1), flags: 'g' }))
    expect(result.current.state).toMatchObject({ status: 'error', message: expect.stringContaining('100,000') })
    expect(TestWorker.instances).toHaveLength(0)
    act(() => result.current.run({ tool: 'regex', pattern: '', input: '', flags: 'g' }))
    act(() => lastWorker().finish(diffResult()))
    expect(result.current.state).toMatchObject({ status: 'error', message: expect.stringContaining('invalid response') })
    expect(lastWorker().terminate).toHaveBeenCalledOnce()
  })

  it('cancels/resets, ignores queued replies and terminates on unmount', () => {
    const { result, unmount } = renderHook(useTextLabWorker)
    const operation = { tool: 'diff', before: '', after: '' } as const
    act(() => result.current.run(operation))
    const old = lastWorker()
    const queued = old.onmessage
    act(() => result.current.cancel())
    expect(result.current.state.status).toBe('cancelled')
    act(() => result.current.run(operation))
    act(() => queued?.(new MessageEvent('message', { data: { id: old.request.id, tool: 'diff', kind: 'result', result: diffResult() } })))
    expect(result.current.state.status).toBe('running')
    act(() => result.current.reset())
    expect(result.current.state.status).toBe('idle')
    act(() => result.current.run(operation))
    const current = lastWorker()
    unmount()
    expect(current.terminate).toHaveBeenCalledOnce()
  })
})

describe('regex/diff workspaces and export ownership', () => {
  it('highlights the editable pattern with capture colors, ignoring escaped and non-capturing parentheses', () => {
    open()
    const pattern = '\\([()](?:x)(?=y)(?<outer>(?<inner>a))'
    const editor = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Pattern (no / delimiters)' })
    fireEvent.change(editor, { target: { value: pattern } })
    const backdrop = document.querySelector('.regex-pattern-backdrop')!
    expect(backdrop.textContent).toBe(`${pattern}\n`)
    expect([...backdrop.querySelectorAll('mark')].map(mark => mark.getAttribute('data-group'))).toEqual(['1', '2', '1'])
    expect(backdrop.querySelector('[data-group="2"]')?.textContent).toBe('(?<inner>a)')
    expect(backdrop.querySelector('[data-group="2"]')?.classList.contains('regex-color-2')).toBe(true)
    expect(editor.value).toBe(pattern)
    editor.scrollLeft = 120
    editor.scrollTop = 18
    fireEvent.scroll(editor)
    expect(backdrop.scrollLeft).toBe(120)
    expect(backdrop.scrollTop).toBe(18)
    expect(TestWorker.instances).toHaveLength(0)
  })

  it('preserves incomplete and invalid pattern text while highlighting during edits', () => {
    open()
    const editor = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Pattern (no / delimiters)' })
    for (const pattern of ['(?<unfinished', '(?<\\u{ffffff}>x)', '[(', '\\(']) {
      fireEvent.change(editor, { target: { value: pattern } })
      expect(editor.value).toBe(pattern)
      expect(document.querySelector('.regex-pattern-backdrop')?.textContent).toBe(`${pattern}\n`)
    }
    expect(document.querySelectorAll('.regex-pattern-backdrop mark')).toHaveLength(0)
    expect(TestWorker.instances).toHaveLength(0)
  })

  it('bounds pattern highlighting without truncating oversized input', () => {
    open()
    const pattern = '('.repeat(2_001)
    const editor = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Pattern (no / delimiters)' })
    fireEvent.change(editor, { target: { value: pattern } })
    expect(editor.value).toBe(pattern)
    expect(document.querySelector('.regex-pattern-backdrop')?.textContent).toBe(`${pattern}\n`)
    expect(document.querySelectorAll('.regex-pattern-backdrop mark')).toHaveLength(0)
    expect(screen.getByText(/Pattern highlighting is paused above 2,000/)).toBeTruthy()
    fireEvent.change(editor, { target: { value: '(a)' } })
    expect(screen.queryByText(/Pattern highlighting is paused/)).toBeNull()
    expect(document.querySelector('.regex-pattern-backdrop mark')?.textContent).toBe('(a)')
  })

  it('highlights matches in the editable source and shows captures, empty matches and reference beside it', async () => {
    const user = userEvent.setup()
    open()
    const input = '😀 ada@example.com\nNext line'
    const pattern = '(?<user>ada)@(example)(\\.org)?|$'
    fireEvent.change(screen.getByRole('textbox', { name: 'Pattern (no / delimiters)' }), { target: { value: pattern } })
    fireEvent.change(screen.getByRole('textbox', { name: 'Test text' }), { target: { value: input } })
    await user.click(screen.getByRole('button', { name: 'Test pattern' }))
    act(() => lastWorker().finish(testRegex({ tool: 'regex', pattern, input, flags: 'g' })))
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Test text' }).value).toBe(input)
    expect(document.querySelector('.regex-highlight')?.textContent).toBe('ada@example')
    expect(document.querySelectorAll('.regex-zero-width')).toHaveLength(1)
    const match = screen.getByRole('region', { name: 'Match 1' })
    expect(match.textContent).toContain('3-14')
    expect(match.textContent).toContain('Group 3Unmatched')
    expect(match.textContent).toContain('Group <user>3-6ada')
    expect(match.querySelector('.regex-capture[data-group="1"]')?.classList.contains('regex-color-1')).toBe(true)
    expect(match.querySelector('.regex-capture[data-group="2"]')?.classList.contains('regex-color-2')).toBe(true)
    expect(document.querySelector('.regex-backdrop .regex-group-highlight[data-group="1"]')?.textContent).toBe('ada')
    expect(document.querySelector('.regex-backdrop .regex-group-highlight[data-group="2"]')?.textContent).toBe('example')
    expect(screen.getByRole('region', { name: 'Regex quick reference' }).textContent).toContain('Named capture')
    const editor = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Test text' })
    editor.scrollTop = 40
    editor.scrollLeft = 20
    fireEvent.scroll(editor)
    const backdrop = document.querySelector('.regex-backdrop')!
    expect(backdrop.scrollTop).toBe(40)
    expect(backdrop.scrollLeft).toBe(20)
    fireEvent.change(editor, { target: { value: 'changed' } })
    expect(document.querySelectorAll('.regex-highlight, .regex-zero-width')).toHaveLength(0)
    expect(screen.queryByRole('region', { name: 'Match 1' })).toBeNull()
  })

  it('lists lookaround captures outside a match without highlighting them as full matches', async () => {
    const user = userEvent.setup()
    open()
    const pattern = '(?<=(a))b(?=(c))'
    fireEvent.change(screen.getByRole('textbox', { name: 'Pattern (no / delimiters)' }), { target: { value: pattern } })
    fireEvent.change(screen.getByRole('textbox', { name: 'Test text' }), { target: { value: 'abc' } })
    await user.click(screen.getByRole('button', { name: 'Test pattern' }))
    act(() => lastWorker().finish(testRegex({ tool: 'regex', pattern, input: 'abc', flags: 'g' })))
    expect(document.querySelector('.regex-highlight')?.textContent).toBe('b')
    const match = screen.getByRole('region', { name: 'Match 1' })
    expect(match.textContent).toContain('Group 10-1a')
    expect(match.textContent).toContain('Group 22-3c')
  })

  it('keeps named aliases aligned with group numbers even for identical nested captures', async () => {
    const user = userEvent.setup()
    open()
    const pattern = '(?<=z)[()](?:\\()(?<outer>(?<inner>ab))(?<tail>c)?'
    const input = 'z((ab'
    fireEvent.change(screen.getByRole('textbox', { name: 'Pattern (no / delimiters)' }), { target: { value: pattern } })
    fireEvent.change(screen.getByRole('textbox', { name: 'Test text' }), { target: { value: input } })
    await user.click(screen.getByRole('button', { name: 'Test pattern' }))
    act(() => lastWorker().finish(testRegex({ tool: 'regex', pattern, input, flags: 'g' })))
    const match = screen.getByRole('region', { name: 'Match 1' })
    const alias = (name: string) => [...match.querySelectorAll('.regex-capture')].find(row => row.firstElementChild?.textContent === `Group <${name}>`)
    expect(alias('outer')?.classList.contains('regex-color-1')).toBe(true)
    expect(alias('inner')?.classList.contains('regex-color-2')).toBe(true)
    expect(alias('tail')?.classList.contains('regex-color-3')).toBe(true)
    expect(alias('tail')?.textContent).toContain('Unmatched')
    expect(document.querySelector('.regex-backdrop .regex-group-highlight')?.getAttribute('data-group')).toBe('2')
    expect(document.querySelector('.regex-highlight')?.textContent).toBe('((ab')
  })

  it('colors empty captures without inserting characters into the editable text', async () => {
    const user = userEvent.setup()
    open()
    const pattern = '()(a)'
    fireEvent.change(screen.getByRole('textbox', { name: 'Pattern (no / delimiters)' }), { target: { value: pattern } })
    fireEvent.change(screen.getByRole('textbox', { name: 'Test text' }), { target: { value: 'a' } })
    await user.click(screen.getByRole('button', { name: 'Test pattern' }))
    act(() => lastWorker().finish(testRegex({ tool: 'regex', pattern, input: 'a', flags: 'g' })))
    expect(document.querySelector('.regex-zero-width[data-group="1"]')?.classList.contains('regex-color-1')).toBe(true)
    expect(document.querySelector('.regex-backdrop .regex-group-highlight[data-group="2"]')?.textContent).toBe('a')
    expect(document.querySelector('.regex-highlight')?.textContent).toBe('a')
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Test text' }).value).toBe('a')
  })

  it('offers complete JSON download when copying the visual result fails', async () => {
    const user = userEvent.setup()
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('Clipboard denied.'))
    open()
    await complete(user)
    await user.click(screen.getByRole('button', { name: 'Copy' }))
    expect(screen.getByRole('alert').textContent).toContain('Download the complete result instead.')
    await user.click(screen.getByRole('button', { name: 'Download' }))
    expect(await createUrl.mock.lastCall?.[0].text()).toBe(regexResult().text)
  })

  it('retains all baseline IDs, adds distinct typed workspaces and never calls incumbent runTool', async () => {
    const user = userEvent.setup()
    const runTool = vi.spyOn(catalog, 'runTool')
    open()
    const links = screen.getAllByRole('link', { hidden: true }).filter((link) => link.classList.contains('tool-link')).map((link) => link.getAttribute('href'))
    expect(links).toEqual(expect.arrayContaining([
      '#json', '#base64', '#url', '#counts', '#case', '#cleanup', '#uuid', '#password', '#hash', '#timestamp',
      '#qr', '#units', '#jwt', '#yaml', '#csv', '#file-inspector', '#file-checksum',
      '#image-resize', '#image-convert', '#image-compress',
    ]))
    expect(links.filter((href) => href === '#regex')).toHaveLength(1)
    expect(links.filter((href) => href === '#diff')).toHaveLength(1)
    await complete(user)
    expect(lastWorker().request).toMatchObject({ tool: 'regex', pattern: '(?<word>[A-Za-z]+)', flags: 'g' })
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect(screen.getByRole('region', { name: 'Match 1' }).textContent).toContain('private-value-4739')
    expect(lastWorker().terminate).toHaveBeenCalledOnce()
    await user.click(toolLink('Line diff'))
    await screen.findByRole('heading', { name: 'Line diff', level: 1 })
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Before text' }).value).toBe('')
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'After text' }).value).toBe('')
    await complete(user, 'diff')
    expect(lastWorker().request).toMatchObject({ tool: 'diff', before: 'Hello, Jellybox!\nKeep this line.\n' })
    expect(runTool).not.toHaveBeenCalled()
  })

  it('invalidates results and active work on pattern, flags and input changes, ignoring old replies', async () => {
    const user = userEvent.setup()
    open()
    await complete(user)
    fireEvent.change(screen.getByRole('textbox', { name: 'Pattern (no / delimiters)' }), { target: { value: 'changed' } })
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Test pattern' }))
    const old = lastWorker()
    const queued = old.onmessage
    fireEvent.change(screen.getByRole('textbox', { name: 'Flags' }), { target: { value: 'i' } })
    expect(old.terminate).toHaveBeenCalledOnce()
    act(() => queued?.(new MessageEvent('message', { data: { id: old.request.id, tool: 'regex', kind: 'result', result: regexResult() } })))
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Test pattern' }))
    const current = lastWorker()
    fireEvent.change(screen.getByRole('textbox', { name: 'Test text' }), { target: { value: 'new text' } })
    expect(current.terminate).toHaveBeenCalledOnce()
    await complete(user)
    await user.click(screen.getByRole('button', { name: 'Clear inputs' }))
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Pattern (no / delimiters)' }).value).toBe('')
  })

  it('synchronously closes the export guard even before a completed render runs passive effects', async () => {
    const user = userEvent.setup()
    open()
    await user.click(screen.getByRole('button', { name: 'Test pattern' }))
    race.replaceBeforeEffects = true
    act(() => lastWorker().finish(regexResult()))
    expect(race.currentAfterChange).toBe(false)
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect(createUrl).not.toHaveBeenCalled()
  })

  it.each(['regex', 'diff'] as const)('copies/downloads complete %s output with fixed MIME/name and revokes owned URLs on changes', async (tool) => {
    const user = userEvent.setup()
    const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    const result = tool === 'regex' ? regexResult() : diffResult()
    open(tool)
    await complete(user, tool, result)
    expect(createUrl).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Copy' }))
    expect(clipboard).toHaveBeenLastCalledWith(result.text)
    await user.click(screen.getByRole('button', { name: 'Download' }))
    const blob = createUrl.mock.lastCall?.[0]
    expect(await blob?.text()).toBe(result.text)
    expect(blob?.type).toBe(tool === 'regex' ? 'application/json;charset=utf-8' : 'text/x-patch;charset=utf-8')
    expect(downloaded).toEqual([{ href: 'blob:text-owned', filename: tool === 'regex' ? 'jellybox-regex.json' : 'jellybox-diff.patch' }])
    fireEvent.change(screen.getByRole('textbox', { name: tool === 'regex' ? 'Flags' : 'After text' }), { target: { value: 'changed' } })
    expect(revokeUrl).toHaveBeenCalledWith('blob:text-owned')
    expect(screen.queryByText('Download requested. Check your browser downloads.')).toBeNull()
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
  })

  it('exports a complete large patch, not a display-only excerpt', async () => {
    const user = userEvent.setup()
    open('diff')
    const result = compareLines({ tool: 'diff', before: 'x'.repeat(150_000), after: 'y'.repeat(150_000) })
    await complete(user, 'diff', result)
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' }).value).toBe(result.text)
    await user.click(screen.getByRole('button', { name: 'Download' }))
    expect(await createUrl.mock.lastCall?.[0].text()).toBe(result.text)
  })

  it('ignores pending copy feedback after input changes or navigation, without clearing current input', async () => {
    const user = userEvent.setup()
    let finish: (() => void) | undefined
    vi.spyOn(navigator.clipboard, 'writeText').mockImplementation(() => new Promise((resolve) => { finish = resolve }))
    open()
    await complete(user)
    await user.click(screen.getByRole('button', { name: 'Copy' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Test text' }), { target: { value: 'current input' } })
    await act(async () => finish?.())
    expect(screen.queryByText('Result copied to your clipboard.')).toBeNull()
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Test text' }).value).toBe('current input')
    await complete(user)
    await user.click(screen.getByRole('button', { name: 'Copy' }))
    await user.click(toolLink('JSON'))
    await screen.findByRole('heading', { name: 'JSON', level: 1 })
    await act(async () => finish?.())
    expect(screen.queryByText('Result copied to your clipboard.')).toBeNull()
    expect(createUrl).not.toHaveBeenCalled()
  })

  it('blocks export immediately when the fragment changes, before hashchange rerenders the old workspace', async () => {
    const user = userEvent.setup()
    const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    open()
    await complete(user)
    window.history.replaceState(null, '', '/#diff')
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }))
    fireEvent.click(screen.getByRole('button', { name: 'Download' }))
    expect(clipboard).not.toHaveBeenCalled()
    expect(createUrl).not.toHaveBeenCalled()
  })

  it('shows no-match and no-difference states and permits empty inputs', async () => {
    const user = userEvent.setup()
    open()
    await user.click(screen.getByRole('button', { name: 'Test pattern' }))
    expect(lastWorker().request).toMatchObject({ pattern: '', input: '' })
    act(() => lastWorker().finish(testRegex({ tool: 'regex', pattern: 'x', input: '', flags: '' })))
    expect(screen.getByText(/No matches. The complete search finished/)).toBeTruthy()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download' }).disabled).toBe(false)
    await user.click(toolLink('Line diff'))
    await screen.findByRole('heading', { name: 'Line diff', level: 1 })
    await user.click(screen.getByRole('button', { name: 'Compare text' }))
    expect(lastWorker().request).toMatchObject({ before: '', after: '' })
    act(() => lastWorker().finish(compareLines({ tool: 'diff', before: '', after: '' })))
    expect(screen.getByText(/No differences in LF-normalized text/)).toBeTruthy()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download' }).disabled).toBe(true)
  })

  it('cancels with visible guidance, clears errors on edits and terminates on navigation', async () => {
    const user = userEvent.setup()
    open()
    await user.click(screen.getByRole('button', { name: 'Test pattern' }))
    const worker = lastWorker()
    act(() => worker.send({ id: worker.request.id, tool: 'regex', kind: 'stage', stage: 'matching' }))
    expect(screen.getByText('Finding matches and bounded captures...')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(worker.terminate).toHaveBeenCalledOnce()
    expect(screen.getByText(/Cancelled. The worker stopped/)).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Test pattern' }))
    act(() => lastWorker().send({ id: lastWorker().request.id, tool: 'regex', kind: 'error', message: 'Invalid ECMAScript pattern.' }))
    const error = screen.getByRole('alert')
    expect(document.activeElement).toBe(error)
    fireEvent.change(screen.getByRole('textbox', { name: 'Flags' }), { target: { value: 'i' } })
    expect(screen.queryByRole('alert')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Test pattern' }))
    const current = lastWorker()
    await user.click(toolLink('Line diff'))
    await screen.findByRole('heading', { name: 'Line diff', level: 1 })
    expect(current.terminate).toHaveBeenCalledOnce()
  })

  it('keeps content and pattern data inert and out of routes, requests and storage', async () => {
    const user = userEvent.setup()
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const xhr = vi.spyOn(XMLHttpRequest.prototype, 'open')
    open()
    const pattern = '(?<private4739>.*)'
    const input = '<img src="https://invalid.example/private4739" onerror="alert(1)">'
    fireEvent.change(screen.getByRole('textbox', { name: 'Pattern (no / delimiters)' }), { target: { value: pattern } })
    fireEvent.change(screen.getByRole('textbox', { name: 'Test text' }), { target: { value: input } })
    await user.click(screen.getByRole('button', { name: 'Test pattern' }))
    act(() => lastWorker().finish(testRegex({ tool: 'regex', pattern, input, flags: 'g' })))
    expect(screen.getByRole('region', { name: 'Result' }).querySelector('img,script,iframe,a')).toBeNull()
    expect(screen.getByRole('region', { name: 'Match 1' }).querySelector('code')?.textContent).toBe(input)
    expect(document.querySelector('.regex-highlight')?.textContent).toBe(input)
    expect(window.location.hash).toBe('#regex')
    expect(window.history.state).toBeNull()
    expect(window.localStorage.length).toBe(1)
    expect(window.sessionStorage.length).toBe(0)
    expect(window.localStorage.getItem(PREFERENCES_KEY)).not.toContain('private4739')
    expect(fetch).not.toHaveBeenCalled()
    expect(xhr).not.toHaveBeenCalled()
  })

  it('reports missing workers without a fallback and keeps run disabled', () => {
    vi.stubGlobal('Worker', undefined)
    open()
    expect(screen.getByRole('alert').textContent).toContain('no main-thread or upload fallback')
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Test pattern' }).disabled).toBe(true)
    expect(TestWorker.instances).toHaveLength(0)
  })
})

describe('automatic regex and diff execution', () => {
  beforeEach(() => {
    window.localStorage.clear()
    vi.useFakeTimers()
  })

  async function advance(milliseconds = 300) {
    await act(async () => { vi.advanceTimersByTime(milliseconds) })
  }

  it.each(['regex', 'diff'] as const)('debounces %s edits and replaces obsolete workers without publishing their replies', async (tool) => {
    open(tool)
    expect(screen.queryByRole('button', { name: tool === 'regex' ? 'Test pattern' : 'Compare text' })).toBeNull()
    const first = screen.getByRole('textbox', { name: tool === 'regex' ? 'Pattern (no / delimiters)' : 'Before text' })
    const second = screen.getByRole('textbox', { name: tool === 'regex' ? 'Test text' : 'After text' })
    fireEvent.change(first, { target: { value: tool === 'regex' ? 'hi' : 'before\n' } })
    await advance(200)
    fireEvent.change(second, { target: { value: 'hi\n' } })
    await advance(299)
    expect(TestWorker.instances).toHaveLength(0)
    await advance(1)
    expect(TestWorker.instances).toHaveLength(1)
    const old = lastWorker()
    const queued = old.onmessage
    fireEvent.change(second, { target: { value: 'hi again\n' } })
    expect(old.terminate).toHaveBeenCalledOnce()
    act(() => queued?.(new MessageEvent('message', { data: {
      id: old.request.id, tool, kind: 'result', result: tool === 'regex' ? regexResult() : diffResult(),
    } })))
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    await advance()
    expect(TestWorker.instances).toHaveLength(2)
    const request = lastWorker().request
    const result = request.tool === 'regex' ? testRegex(request) : compareLines(request)
    act(() => lastWorker().finish(result))
    if (tool === 'diff') expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' }).value).toBe(result.text)
    else {
      expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
      expect(screen.getByRole('region', { name: 'Match 1' }).textContent).toContain('hi')
    }
    await advance(1000)
    expect(TestWorker.instances).toHaveLength(2)
  })

  it('does not steal focus for automatic regex errors and recovers when the pattern changes', async () => {
    open()
    const pattern = screen.getByRole('textbox', { name: 'Pattern (no / delimiters)' })
    pattern.focus()
    fireEvent.change(pattern, { target: { value: '[' } })
    await advance()
    const worker = lastWorker()
    act(() => worker.send({ id: worker.request.id, tool: 'regex', kind: 'error', message: 'Invalid ECMAScript pattern.' }))
    expect(screen.getByRole('alert').textContent).toBe('Invalid ECMAScript pattern.')
    expect(document.activeElement).toBe(pattern)
    fireEvent.change(pattern, { target: { value: '^' } })
    expect(screen.queryByRole('alert')).toBeNull()
    await advance()
    const request = lastWorker().request
    if (request.tool !== 'regex') throw new Error('Expected a regex request')
    act(() => lastWorker().finish(testRegex(request)))
    expect(screen.getByRole('region', { name: 'Match 1' })).toBeTruthy()
    expect(document.activeElement).toBe(pattern)
  })

  it('requires an explicit comparison above 50,000 combined input units', async () => {
    open('diff')
    fireEvent.change(screen.getByRole('textbox', { name: 'Before text' }), { target: { value: 'a'.repeat(25_000) } })
    fireEvent.change(screen.getByRole('textbox', { name: 'After text' }), { target: { value: 'b'.repeat(25_000) } })
    await advance()
    expect(TestWorker.instances).toHaveLength(1)
    fireEvent.change(screen.getByRole('textbox', { name: 'After text' }), { target: { value: 'b'.repeat(25_001) } })
    expect(lastWorker().terminate).toHaveBeenCalledOnce()
    await advance(1000)
    expect(TestWorker.instances).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Compare text' }))
    expect(TestWorker.instances).toHaveLength(2)
  })

  it('focuses repeated explicit synchronous validation errors after an automatic failure', async () => {
    open()
    const flags = screen.getByRole('textbox', { name: 'Flags' })
    flags.focus()
    fireEvent.change(flags, { target: { value: 'z' } })
    await advance()
    expect(screen.getByRole('alert').textContent).toContain('Supported flags')
    expect(document.activeElement).toBe(flags)
    fireEvent.keyDown(flags, { key: 'Enter', ctrlKey: true })
    expect(document.activeElement).toBe(screen.getByRole('alert'))
    flags.focus()
    fireEvent.keyDown(flags, { key: 'Enter', ctrlKey: true })
    expect(document.activeElement).toBe(screen.getByRole('alert'))
    expect(TestWorker.instances).toHaveLength(0)
  })

  it('keeps cancelled work stopped until another edit and clears pending automatic work on Clear', async () => {
    open()
    fireEvent.change(screen.getByRole('textbox', { name: 'Test text' }), { target: { value: 'search me' } })
    await advance()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(lastWorker().terminate).toHaveBeenCalledOnce()
    await advance(1000)
    expect(TestWorker.instances).toHaveLength(1)
    const input = screen.getByRole('textbox', { name: 'Test text' })
    fireEvent.compositionStart(input)
    fireEvent.compositionEnd(input)
    await advance(1000)
    expect(TestWorker.instances).toHaveLength(1)
    fireEvent.change(screen.getByRole('textbox', { name: 'Flags' }), { target: { value: 'i' } })
    fireEvent.click(screen.getByRole('button', { name: 'Clear inputs' }))
    await advance(1000)
    expect(TestWorker.instances).toHaveLength(1)
  })
})
