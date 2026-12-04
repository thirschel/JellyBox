// @vitest-environment jsdom
import { Blob as NodeBlob, File as NodeFile } from 'node:buffer'
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { WorkspaceNavigationProvider } from '../navigation'
import { useLocalDownload } from '../components/useLocalDownload'
import { PREFERENCES_KEY } from '../preferences'
import { LOCAL_TASK_TIMEOUT_MS } from '../workers/useLocalWorker'
import type { CsvResult } from './model'
import { DEFAULT_CSV_SETTINGS } from './model'
import type { CsvWorkerRequest } from './protocol'
import { useCsvWorker } from './useCsvWorker'

const race = vi.hoisted(() => ({
  replaceBeforeEffects: false, navigateBeforeEffects: false, cancelNavigation: false, replaceOnCancel: false,
}))

vi.mock('../components/FileIntake', async (importOriginal) => {
  const original = await importOriginal<typeof import('../components/FileIntake')>()
  const { useLayoutEffect } = await import('react')
  return {
    FileIntake(props: Parameters<typeof original.FileIntake>[0]) {
      useLayoutEffect(() => {
        if (!document.querySelector('.csv-table')) return
        if (race.replaceBeforeEffects) {
          race.replaceBeforeEffects = false
          props.select([new File(['replacement\n0009'], 'replacement.csv', { type: 'text/csv' })])
        }
        if (race.navigateBeforeEffects) {
          race.navigateBeforeEffects = false
          if (race.cancelNavigation) {
            race.cancelNavigation = false
            window.addEventListener('click', (event) => {
              event.preventDefault()
              if (race.replaceOnCancel) {
                race.replaceOnCancel = false
                props.select([new File(['replacement\n0009'], 'replacement.csv', { type: 'text/csv' })])
              }
            }, { once: true })
          }
          const link = document.querySelector('a.tool-link[href="#json"]')
          if (!link) throw new Error('Missing JSON link')
          fireEvent.click(link)
        }
      })
      return <original.FileIntake {...props} />
    },
  }
})

function preview(headers = ['id', 'value'], rows = [['001', 'private-value-4739']]): CsvResult {
  return {
    kind: 'preview',
    counts: { sourceRows: rows.length, matchedRows: rows.length, duplicatesRemoved: 0, outputRows: rows.length },
    sourceProfile: headers.map((_, index) => ({
      empty: rows.filter((row) => row[index] === '').length,
      nonempty: rows.filter((row) => row[index] !== '').length,
      whitespaceOnly: rows.filter((row) => row[index] !== '' && row[index]!.trim().length === 0).length,
    })),
    preview: { headers, rows, renderedCells: (rows.length + 1) * headers.length, truncatedCells: 0 },
  }
}

class TestWorker {
  static instances: TestWorker[] = []
  onmessage: ((event: MessageEvent<unknown>) => void) | null = null
  onerror: ((event: ErrorEvent) => void) | null = null
  onmessageerror: (() => void) | null = null
  terminate = vi.fn()
  postMessage = vi.fn<(request: CsvWorkerRequest) => void>()

  constructor(readonly url: URL, readonly options: WorkerOptions) {
    TestWorker.instances.push(this)
  }

  get request() {
    const request = this.postMessage.mock.lastCall?.[0]
    if (!request) throw new Error('No CSV request was sent')
    return request
  }

  send(body: unknown) {
    this.onmessage?.(new MessageEvent('message', { data: body }))
  }

  finish(result: CsvResult = preview()) {
    this.send({ id: this.request.id, tool: 'csv', kind: 'result', result })
  }
}

function lastWorker() {
  const worker = TestWorker.instances.at(-1)
  if (!worker) throw new Error('No CSV worker was created')
  return worker
}

const csvFile = () => new File(['id,value\n001,private-value-4739'], 'private-csv-4739.csv', { type: 'text/csv' })

function delimitedExport(format: 'csv' | 'tsv'): CsvResult {
  const delimiter = format === 'tsv' ? '\t' : ','
  return {
    ...preview(), kind: 'export', format, filename: `jellybox-csv.${format}`,
    blob: new Blob([`"id"${delimiter}"value"\r\n"001"${delimiter}"old"\r\n`], {
      type: format === 'tsv' ? 'text/tab-separated-values;charset=utf-8' : 'text/csv;charset=utf-8',
    }),
  }
}

function duplicateResult(download = false): CsvResult {
  const metadata = {
    ...preview(['id', 'value'], [['001', 'private-value-4739'], ['1', 'private-value-4739'], ['001', 'private-value-4739']]),
    duplicates: {
      groupCount: 1, repeatedRows: 2, extraOccurrences: 1, renderedCells: 8, truncatedCells: 0,
      groups: [{ values: ['001', 'private-value-4739'], count: 2, records: [2, 4] }],
    },
  }
  return download ? {
    ...metadata, kind: 'duplicate-export', format: 'json', filename: 'jellybox-csv-duplicates.json',
    blob: new Blob(['{"groups":[{"values":["001","private-value-4739"],"count":2,"records":[2,4]}]}'], { type: 'application/json;charset=utf-8' }),
  } : { ...metadata, kind: 'duplicates' }
}

function openCsv() {
  window.history.replaceState(null, '', '/#csv')
  return render(<App />)
}

it('stages pasted CSV as exact UTF-8 bytes and waits for Preview before starting a worker', async () => {
  const text = 'name,score\r\n"Lovelace, Ada",09\r\n'
  window.history.replaceState(null, '', '/#home')
  render(<App />)
  fireEvent.paste(screen.getByRole('textbox', { name: 'Smart paste router' }), {
    clipboardData: { files: [], getData: () => text },
  })
  expect(await screen.findByText('pasted.csv')).toBeTruthy()
  expect(TestWorker.instances).toHaveLength(0)
  fireEvent.click(screen.getByRole('button', { name: 'Preview' }))
  const request = lastWorker().request
  expect(await request.file.text()).toBe(text)
})

function toolLink(name: string) {
  screen.getByRole('navigation', { name: 'Tool suites' })
    .querySelectorAll<HTMLButtonElement>('button[aria-expanded="false"]').forEach((button) => fireEvent.click(button))
  return screen.getByRole<HTMLAnchorElement>('link', { name })
}

async function showPreview(user: ReturnType<typeof userEvent.setup>, result = preview()) {
  await user.upload(screen.getByLabelText('Open local file'), csvFile())
  await user.click(screen.getByRole('button', { name: 'Preview' }))
  act(() => lastWorker().finish(result))
}

const createUrl = vi.fn<(blob: Blob) => string>(() => 'blob:csv-owned')
const revokeUrl = vi.fn()

beforeEach(() => {
  vi.stubGlobal('File', NodeFile)
  vi.stubGlobal('Blob', NodeBlob)
  vi.stubGlobal('Worker', TestWorker)
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = createUrl
    static revokeObjectURL = revokeUrl
  })
  TestWorker.instances = []
  race.replaceBeforeEffects = false
  race.navigateBeforeEffects = false
  race.cancelNavigation = false
  race.replaceOnCancel = false
  createUrl.mockClear()
  revokeUrl.mockClear()
  window.history.replaceState(null, '', '/')
  window.localStorage.clear()
  window.sessionStorage.clear()
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('CSV adapter and shared worker lifecycle', () => {
  it.each(['preview', 'find-duplicates', 'export-duplicates'] as const)('uses the shared module worker and an absolute 30-second deadline for %s across stages', (action) => {
    vi.useFakeTimers()
    const { result } = renderHook(useCsvWorker)
    act(() => result.current.run({ tool: 'csv', file: csvFile(), action, settings: DEFAULT_CSV_SETTINGS }))
    const worker = lastWorker()
    expect(worker.url.pathname).toContain('csv.worker.ts')
    expect(worker.options).toMatchObject({ type: 'module', name: 'jellybox-csv' })
    expect(worker.request.settings).toEqual(DEFAULT_CSV_SETTINGS)
    act(() => vi.advanceTimersByTime(LOCAL_TASK_TIMEOUT_MS - 1))
    const stage = action === 'preview' ? 'parsing' : 'finding'
    act(() => worker.send({ id: worker.request.id, tool: 'csv', kind: 'stage', stage }))
    expect(result.current.state).toEqual({ status: 'running', stage })
    act(() => vi.advanceTimersByTime(1))
    expect(result.current.state).toMatchObject({ status: 'error', message: expect.stringContaining('30 seconds') })
    expect(worker.terminate).toHaveBeenCalledOnce()
  })

  it('cancels, resets, and ignores queued replies from old requests, including pending exports', () => {
    const { result, unmount } = renderHook(useCsvWorker)
    const operation = { tool: 'csv', file: csvFile(), action: 'export-json', settings: DEFAULT_CSV_SETTINGS } as const
    act(() => result.current.run(operation))
    const old = lastWorker()
    const queued = old.onmessage
    act(() => result.current.cancel())
    expect(result.current.state.status).toBe('cancelled')
    act(() => result.current.run(operation))
    act(() => queued?.(new MessageEvent('message', { data: { id: old.request.id, tool: 'csv', kind: 'result', result: preview() } })))
    expect(result.current.state.status).toBe('running')
    act(() => result.current.reset())
    expect(result.current.state.status).toBe('idle')
    expect(lastWorker().terminate).toHaveBeenCalledOnce()
    act(() => result.current.run(operation))
    const current = lastWorker()
    unmount()
    expect(current.terminate).toHaveBeenCalledOnce()
  })

  it('validates input before starting a worker and rejects unsafe preview messages', () => {
    const { result } = renderHook(useCsvWorker)
    const file = csvFile()
    Object.defineProperty(file, 'size', { value: 16 * 1024 * 1024 + 1 })
    act(() => result.current.run({ tool: 'csv', file, action: 'preview', settings: DEFAULT_CSV_SETTINGS }))
    expect(result.current.state).toMatchObject({ status: 'error', message: expect.stringContaining('16 MiB') })
    expect(TestWorker.instances).toHaveLength(0)
    act(() => result.current.run({ tool: 'csv', file: csvFile(), action: 'preview', settings: DEFAULT_CSV_SETTINGS }))
    const invalid = { ...preview(), preview: { headers: ['id'], rows: [['x'.repeat(257)]], renderedCells: 2, truncatedCells: 1 } }
    act(() => lastWorker().send({ id: lastWorker().request.id, tool: 'csv', kind: 'result', result: invalid }))
    expect(result.current.state).toMatchObject({ status: 'error', message: expect.stringContaining('invalid response') })
  })
})

describe('CSV workspace controls, downloads and privacy', () => {
  it('finds original source records only on explicit action, without changing filters, removal, or saved data', async () => {
    const user = userEvent.setup()
    openCsv()
    const reportButton = screen.getByRole<HTMLButtonElement>('button', { name: 'Download complete report (JSON)' })
    expect(reportButton.disabled).toBe(true)
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Find duplicate rows' }).disabled).toBe(true)
    await user.upload(screen.getByLabelText('Open local file'), csvFile())
    await user.type(screen.getByRole('textbox', { name: 'Contains substring' }), 'absent')
    await user.click(screen.getByRole('checkbox', { name: /Remove exact duplicate rows/ }))
    expect(TestWorker.instances).toHaveLength(0)
    await user.click(screen.getByRole('button', { name: 'Find duplicate rows' }))
    expect(lastWorker().request.action).toBe('find-duplicates')
    expect(lastWorker().request.settings).toMatchObject({ deduplicate: true, filter: { query: 'absent' } })
    const result = duplicateResult()
    result.counts = { sourceRows: 3, matchedRows: 0, duplicatesRemoved: 0, outputRows: 0 }
    result.preview = { headers: ['id', 'value'], rows: [], renderedCells: 2, truncatedCells: 0 }
    act(() => lastWorker().finish(result))
    const finder = screen.getByRole('region', { name: 'CSV duplicate row finder' })
    expect(within(finder).getByText(/header, so data starts at record 2/)).toBeTruthy()
    expect(within(finder).getByText(/Showing 1 of 1 duplicate groups in first-occurrence source order/)).toBeTruthy()
    expect(within(finder).getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['2', '2, 4', '001', 'private-value-4739'])
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Contains substring' }).value).toBe('absent')
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: /Remove exact duplicate rows/ }).checked).toBe(true)
    expect(screen.getByText(/No output rows/)).toBeTruthy()
    expect(reportButton.disabled).toBe(false)
    expect(createUrl).not.toHaveBeenCalled()
    expect(localStorage.getItem(PREFERENCES_KEY)).not.toContain('private-value-4739')
    expect(sessionStorage.length).toBe(0)
  })

  it.each([true, false])('distinguishes an empty duplicate result for header-only=%s from worker errors', async (headerOnly) => {
    const user = userEvent.setup()
    openCsv()
    await user.upload(screen.getByLabelText('Open local file'), csvFile())
    await user.click(screen.getByRole('button', { name: 'Find duplicate rows' }))
    act(() => lastWorker().finish({
      ...preview(['id'], headerOnly ? [] : [['001']]), kind: 'duplicates',
      duplicates: { groupCount: 0, repeatedRows: 0, extraOccurrences: 0, groups: [], renderedCells: 3, truncatedCells: 0 },
    }))
    expect(screen.getByText(headerOnly ? /Header-only file: no source data records/ : /No exact duplicate source rows found/)).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Find duplicate rows' }))
    const worker = lastWorker()
    act(() => worker.send({ id: worker.request.id, tool: 'csv', kind: 'error', message: 'Row 2, column 1: malformed quoted field.' }))
    expect(screen.getByRole('alert').textContent).toContain('malformed quoted field')
    expect(screen.queryByText(/No exact duplicate source rows found|Header-only file: no source data records/)).toBeNull()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download complete report (JSON)' }).disabled).toBe(true)
  })

  it('downloads the typed complete report only on request, and releases its owned URL and report on option changes', async () => {
    const user = userEvent.setup()
    const filenames: string[] = []
    vi.mocked(HTMLAnchorElement.prototype.click).mockImplementation(function (this: HTMLAnchorElement) {
      filenames.push(this.download)
    })
    openCsv()
    await user.upload(screen.getByLabelText('Open local file'), csvFile())
    await user.click(screen.getByRole('button', { name: 'Find duplicate rows' }))
    act(() => lastWorker().finish(duplicateResult()))
    expect(createUrl).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Download complete report (JSON)' }))
    expect(lastWorker().request.action).toBe('export-duplicates')
    const result = duplicateResult(true)
    if (result.kind !== 'duplicate-export') throw new Error('Expected duplicate report Blob')
    act(() => lastWorker().finish(result))
    expect(createUrl).toHaveBeenCalledExactlyOnceWith(result.blob)
    expect(filenames).toEqual(['jellybox-csv-duplicates.json'])
    expect(screen.getByText(/Download requested for the complete report: 1 duplicate groups/)).toBeTruthy()
    await user.click(screen.getByRole('checkbox', { name: /Prefix formula-like fields/ }))
    expect(revokeUrl).toHaveBeenCalledWith('blob:csv-owned')
    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download complete report (JSON)' }).disabled).toBe(true)
  })

  it.each(['report-for-data', 'data-for-report'])('rejects a mismatched typed download: %s', async (kind) => {
    const user = userEvent.setup()
    openCsv()
    await user.upload(screen.getByLabelText('Open local file'), csvFile())
    await user.click(screen.getByRole('button', { name: 'Find duplicate rows' }))
    act(() => lastWorker().finish(duplicateResult()))
    await user.click(screen.getByRole('button', { name: kind === 'report-for-data' ? 'Download JSON' : 'Download complete report (JSON)' }))
    act(() => lastWorker().finish(kind === 'report-for-data' ? duplicateResult(true) : delimitedExport('csv')))
    expect(screen.getByRole('alert').textContent).toContain('wrong download format')
    expect(createUrl).not.toHaveBeenCalled()
  })

  it.each((['find', 'download'] as const).flatMap((action) => (['cancel', 'replace', 'navigate'] as const).map((change) => ({
    action, change,
  }))))('discards late duplicate $action replies after $change', async ({ action, change }) => {
    const user = userEvent.setup()
    openCsv()
    await user.upload(screen.getByLabelText('Open local file'), csvFile())
    await user.click(screen.getByRole('button', { name: 'Find duplicate rows' }))
    if (action === 'download') {
      act(() => lastWorker().finish(duplicateResult()))
      await user.click(screen.getByRole('button', { name: 'Download complete report (JSON)' }))
    }
    const old = lastWorker()
    const queued = old.onmessage
    if (change === 'cancel') await user.click(screen.getByRole('button', { name: 'Cancel' }))
    else if (change === 'replace') await user.upload(screen.getByLabelText('Open local file'), csvFile())
    else {
      await user.click(toolLink('JSON'))
      await screen.findByRole('heading', { name: 'JSON', level: 1 })
    }
    expect(old.terminate).toHaveBeenCalledOnce()
    act(() => queued?.(new MessageEvent('message', { data: {
      id: old.request.id, tool: 'csv', kind: 'result', result: duplicateResult(action === 'download'),
    } })))
    expect(createUrl).not.toHaveBeenCalled()
    expect(screen.queryByRole('table', { name: 'Duplicate source rows' })).toBeNull()
  })

  it.each(['replace', 'navigate', 'prevent', 'prevent-and-replace'] as const)('preserves duplicate report revision/ownership barriers when a layout effect triggers %s', async (kind) => {
    const user = userEvent.setup()
    openCsv()
    await user.upload(screen.getByLabelText('Open local file'), csvFile())
    await user.click(screen.getByRole('button', { name: 'Find duplicate rows' }))
    act(() => lastWorker().finish(duplicateResult()))
    await user.click(screen.getByRole('button', { name: 'Download complete report (JSON)' }))
    race.replaceBeforeEffects = kind === 'replace'
    race.navigateBeforeEffects = kind !== 'replace'
    race.cancelNavigation = kind === 'prevent' || kind === 'prevent-and-replace'
    race.replaceOnCancel = kind === 'prevent-and-replace'
    const result = duplicateResult(true)
    if (result.kind !== 'duplicate-export') throw new Error('Expected duplicate report Blob')
    act(() => lastWorker().finish(result))
    expect(createUrl).not.toHaveBeenCalled()
    if (kind === 'navigate') {
      await screen.findByRole('heading', { name: 'JSON', level: 1 })
      expect(createUrl).not.toHaveBeenCalled()
    } else if (kind === 'prevent') {
      await waitFor(() => expect(createUrl).toHaveBeenCalledExactlyOnceWith(result.blob))
      expect(screen.getByRole('table', { name: 'Duplicate source rows' })).toBeTruthy()
      expect(window.location.hash).toBe('#csv')
    } else {
      await act(async () => { await new Promise((resolve) => window.setTimeout(resolve, 0)) })
      expect(createUrl).not.toHaveBeenCalled()
      expect(screen.getByText('replacement.csv')).toBeTruthy()
      expect(screen.queryByRole('table')).toBeNull()
      expect(screen.queryAllByRole('option', { name: '2: value' })).toHaveLength(0)
    }
  })

  it('adds one typed workspace without losing existing tools and renders cells/headers as inert text', async () => {
    const user = userEvent.setup()
    openCsv()
    const links = screen.getAllByRole('link', { hidden: true }).filter((link) => link.classList.contains('tool-link')).map((link) => link.getAttribute('href'))
    expect(links).toEqual(expect.arrayContaining([
      '#json', '#base64', '#url', '#counts', '#case', '#cleanup', '#uuid', '#password',
      '#hash', '#timestamp', '#qr', '#units', '#jwt', '#yaml', '#file-inspector', '#file-checksum', '#csv',
    ]))
    expect(links.filter((href) => href === '#csv')).toHaveLength(1)
    expect(toolLink('File inspector')).toBeTruthy()
    expect(toolLink('File checksum')).toBeTruthy()
    expect(screen.getByLabelText('Open local file').getAttribute('accept')).toContain('.tsv')
    await showPreview(user, preview(['__proto__', '<img src="https://invalid.example/pixel">'], [['00001', '<script>private</script>']]))
    expect(screen.getByRole('table', { name: 'Transformed CSV preview' }).querySelector('script,img,a')).toBeNull()
    expect(screen.getByRole('table', { name: 'Source column counts' }).querySelector('script,img,a')).toBeNull()
    expect(screen.getByText('00001')).toBeTruthy()
    expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
    expect(screen.getByText(/Showing 1 of 1 output rows.*4 rendered cells/)).toBeTruthy()
    expect(lastWorker().terminate).toHaveBeenCalledOnce()
    expect(screen.getByText(/Spreadsheet apps may run CSV\/TSV values as formulas/)).toBeTruthy()
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: /Prefix formula-like fields/ }).checked).toBe(false)
  })

  it('labels full-source column counts separately from filtered output and the preview', async () => {
    const user = userEvent.setup()
    openCsv()
    await user.upload(screen.getByLabelText('Open local file'), csvFile())
    await user.type(screen.getByRole('textbox', { name: 'Contains substring' }), '001')
    await user.click(screen.getByRole('checkbox', { name: /Remove exact duplicate rows/ }))
    await user.click(screen.getByRole('button', { name: 'Preview' }))
    const result = preview()
    result.counts = { sourceRows: 150, matchedRows: 3, duplicatesRemoved: 2, outputRows: 1 }
    result.sourceProfile = [
      { empty: 0, nonempty: 150, whitespaceOnly: 0 },
      { empty: 25, nonempty: 125, whitespaceOnly: 75 },
    ]
    act(() => lastWorker().finish(result))
    const profile = screen.getByRole('region', { name: 'CSV source profile' })
    expect(within(profile).getByText(/All 150 source data rows, 2 columns, excluding the header/)).toBeTruthy()
    expect(within(profile).getByText(/Whitespace-only values count as nonempty/)).toBeTruthy()
    const rows = within(profile).getAllByRole<HTMLTableRowElement>('row').slice(1)
    expect(rows.map((row) => [...row.cells].map((cell) => cell.textContent))).toEqual([
      ['id', '0', '150', '0'], ['value', '25', '125', '75'],
    ])
    expect(screen.getByText('Filter matches').nextElementSibling?.textContent).toBe('3')
    expect(screen.getByText(/Showing 1 of 1 output rows/)).toBeTruthy()
    expect(createUrl).not.toHaveBeenCalled()
  })

  it('shows zero source counts for header-only files without manufacturing preview rows', async () => {
    const user = userEvent.setup()
    openCsv()
    await user.upload(screen.getByLabelText('Open local file'), new File(['id,value\r\n'], 'headers.csv'))
    await user.click(screen.getByRole('button', { name: 'Preview' }))
    act(() => lastWorker().finish(preview(['id', 'value'], [])))
    const profile = screen.getByRole('table', { name: 'Source column counts' })
    expect(within(profile).getAllByRole('cell').map((cell) => cell.textContent)).toEqual(Array<string>(6).fill('0'))
    expect(screen.getByText(/All 0 source data rows, 2 columns/)).toBeTruthy()
    expect(screen.getByRole('table', { name: 'Transformed CSV preview' }).querySelectorAll('tbody tr')).toHaveLength(0)
    expect(screen.getByText(/No output rows/)).toBeTruthy()
  })

  it('clears stale preview/options on re-selection and cancels work when column, filter or separator changes', async () => {
    const user = userEvent.setup()
    openCsv()
    await showPreview(user)
    await user.selectOptions(screen.getByRole('combobox', { name: 'Filter column' }), '1')
    expect(screen.queryByRole('table')).toBeNull()
    await user.type(screen.getByRole('textbox', { name: 'Contains substring' }), 'private')
    await user.click(screen.getByRole('button', { name: 'Preview' }))
    const old = lastWorker()
    const queued = old.onmessage
    expect(old.request.settings.filter).toEqual({ column: 1, query: 'private', caseSensitive: false })
    await user.selectOptions(screen.getByRole('combobox', { name: 'Sort column' }), '0')
    expect(old.terminate).toHaveBeenCalledOnce()
    act(() => queued?.(new MessageEvent('message', { data: { id: old.request.id, tool: 'csv', kind: 'result', result: preview() } })))
    expect(screen.queryByRole('table')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Preview' }))
    const changing = lastWorker()
    await user.selectOptions(screen.getByRole('combobox', { name: 'Input separator' }), '\t')
    expect(changing.terminate).toHaveBeenCalledOnce()
    expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Sort column' }).value).toBe('')
    expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Filter column' }).disabled).toBe(true)
    await user.upload(screen.getByLabelText('Open local file'), csvFile())
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Contains substring' }).value).toBe('')
    expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Input separator' }).value).toBe('\t')
    expect(screen.getByLabelText<HTMLInputElement>('Open local file').value).toBe('')
  })

  it('resets invalid column choices and old header metadata when a replacement file has different headers', async () => {
    const user = userEvent.setup()
    openCsv()
    await showPreview(user)
    await user.selectOptions(screen.getByRole('combobox', { name: 'Sort column' }), '1')
    await user.upload(screen.getByLabelText('Open local file'), new File(['other\nv'], 'other.csv'))
    expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Sort column' }).value).toBe('')
    expect(screen.queryByRole('option', { name: '2: value' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Preview' }))
    act(() => lastWorker().finish(preview(['other'], [['v']])))
    expect(screen.getAllByRole('option', { name: '1: other' })).toHaveLength(2)
    expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Sort column' }).value).toBe('')
  })

  it('downloads the worker Blob only on explicit action, preserving full-output metadata and releasing its URL on changes', async () => {
    const user = userEvent.setup()
    openCsv()
    const result = preview(['id'], Array.from({ length: 100 }, (_, i) => [String(i)]))
    result.counts = { sourceRows: 150, matchedRows: 150, duplicatesRemoved: 0, outputRows: 150 }
    result.sourceProfile = [{ empty: 0, nonempty: 150, whitespaceOnly: 0 }]
    await showPreview(user, result)
    expect(createUrl).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Download JSON' }))
    const worker = lastWorker()
    expect(worker.request.action).toBe('export-json')
    const blob = new Blob(['[{"id":"full synthetic export"}]'], { type: 'application/json;charset=utf-8' })
    act(() => worker.finish({ ...result, kind: 'export', format: 'json', blob, filename: 'jellybox-csv.json' }))
    expect(createUrl).toHaveBeenCalledExactlyOnceWith(blob)
    expect(screen.getByText(/Download requested for all 150 output rows/)).toBeTruthy()
    expect(screen.getByRole('table', { name: 'Transformed CSV preview' }).querySelectorAll('tbody tr')).toHaveLength(100)
    await user.click(screen.getByRole('checkbox', { name: /Prefix formula-like fields/ }))
    expect(revokeUrl).toHaveBeenCalledWith('blob:csv-owned')
    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.queryByText(/Download requested/)).toBeNull()
  })

  it('requests TSV independently of the input separator, checks the returned format and never downloads a mismatched Blob', async () => {
    const user = userEvent.setup()
    openCsv()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download TSV' }).disabled).toBe(true)
    await showPreview(user)
    expect(TestWorker.instances).toHaveLength(1)
    expect(createUrl).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Download TSV' }))
    expect(lastWorker().request.action).toBe('export-tsv')
    expect(lastWorker().request.settings.delimiter).toBe(',')
    act(() => lastWorker().finish(delimitedExport('csv')))
    expect(screen.getByRole('alert').textContent).toContain('wrong download format')
    expect(createUrl).not.toHaveBeenCalled()
  })

  it('downloads the complete TSV Blob with its typed extension and releases its URL on option changes', async () => {
    const user = userEvent.setup()
    const filenames: string[] = []
    vi.mocked(HTMLAnchorElement.prototype.click).mockImplementation(function (this: HTMLAnchorElement) {
      filenames.push(this.download)
    })
    openCsv()
    await showPreview(user)
    await user.click(screen.getByRole('button', { name: 'Download TSV' }))
    const result = delimitedExport('tsv')
    if (result.kind !== 'export') throw new Error('Expected export metadata')
    act(() => lastWorker().finish(result))
    expect(createUrl).toHaveBeenCalledExactlyOnceWith(result.blob)
    expect(filenames).toEqual(['jellybox-csv.tsv'])
    expect(screen.getByText(/Download requested for all 1 output rows/)).toBeTruthy()
    await user.type(screen.getByRole('textbox', { name: 'Contains substring' }), 'new')
    expect(revokeUrl).toHaveBeenCalledWith('blob:csv-owned')
    expect(screen.queryByRole('table')).toBeNull()
  })

  it.each(['csv', 'tsv'] as const)('does not download a late %s export after cancellation', async (format) => {
    const user = userEvent.setup()
    openCsv()
    await showPreview(user)
    await user.click(screen.getByRole('button', { name: `Download ${format.toUpperCase()}` }))
    const worker = lastWorker()
    const queued = worker.onmessage
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(worker.terminate).toHaveBeenCalledOnce()
    act(() => queued?.(new MessageEvent('message', { data: {
      id: worker.request.id, tool: 'csv', kind: 'result', result: delimitedExport(format),
    } })))
    expect(createUrl).not.toHaveBeenCalled()
    expect(screen.getByText(/Cancelled. The worker stopped/)).toBeTruthy()
    expect(screen.queryByRole('table')).toBeNull()
  })

  it.each(['csv', 'tsv'] as const)('does not download a %s export that finishes after re-selection, and stops work on navigation', async (format) => {
    const user = userEvent.setup()
    openCsv()
    await showPreview(user)
    await user.click(screen.getByRole('button', { name: `Download ${format.toUpperCase()}` }))
    const old = lastWorker()
    const queued = old.onmessage
    await user.upload(screen.getByLabelText('Open local file'), csvFile())
    expect(old.terminate).toHaveBeenCalledOnce()
    act(() => queued?.(new MessageEvent('message', { data: {
      id: old.request.id, tool: 'csv', kind: 'result', result: delimitedExport(format),
    } })))
    expect(createUrl).not.toHaveBeenCalled()
    expect(screen.queryByRole('table')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Preview' }))
    const current = lastWorker()
    await user.click(toolLink('JSON'))
    await screen.findByRole('heading', { name: 'JSON', level: 1 })
    expect(current.terminate).toHaveBeenCalledOnce()
    expect(createUrl).not.toHaveBeenCalled()
  })

  it.each(['csv', 'tsv'] as const)('rejects a completed %s export render invalidated before its queued React effect', async (format) => {
    const user = userEvent.setup()
    openCsv()
    await showPreview(user)
    await user.click(screen.getByRole('button', { name: `Download ${format.toUpperCase()}` }))
    race.replaceBeforeEffects = true
    act(() => lastWorker().finish(delimitedExport(format)))
    expect(screen.getByText('replacement.csv')).toBeTruthy()
    expect(createUrl).not.toHaveBeenCalled()
    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Filter column' }).disabled).toBe(true)
    expect(screen.queryAllByRole('option', { name: '2: value' })).toHaveLength(0)
  })

  it.each((['csv', 'tsv'] as const).flatMap((format) => (['navigate', 'prevent', 'prevent-and-replace'] as const).map((kind) => ({
    format, kind,
  }))))('preserves queued $format export ordering when a layout effect triggers $kind', async ({ format, kind }) => {
    const user = userEvent.setup()
    openCsv()
    await showPreview(user)
    await user.click(screen.getByRole('button', { name: `Download ${format.toUpperCase()}` }))
    race.navigateBeforeEffects = true
    race.cancelNavigation = kind !== 'navigate'
    race.replaceOnCancel = kind === 'prevent-and-replace'
    const result = delimitedExport(format)
    if (result.kind !== 'export') throw new Error('Expected export metadata')
    const { blob } = result
    act(() => lastWorker().finish(result))
    expect(createUrl).not.toHaveBeenCalled()
    if (kind === 'navigate') {
      await screen.findByRole('heading', { name: 'JSON', level: 1 })
      expect(createUrl).not.toHaveBeenCalled()
    } else if (kind === 'prevent') {
      await waitFor(() => expect(createUrl).toHaveBeenCalledExactlyOnceWith(blob))
      expect(screen.getByText(/Download requested for all 1 output rows/)).toBeTruthy()
      expect(screen.getByText('private-csv-4739.csv')).toBeTruthy()
      expect(screen.getByRole('table', { name: 'Transformed CSV preview' })).toBeTruthy()
      expect(screen.getByRole('table', { name: 'Source column counts' })).toBeTruthy()
      expect(window.location.hash).toBe('#csv')
    } else {
      expect(screen.getByText('replacement.csv')).toBeTruthy()
      await act(async () => { await new Promise((resolve) => window.setTimeout(resolve, 0)) })
      expect(createUrl).not.toHaveBeenCalled()
      expect(screen.queryByRole('table')).toBeNull()
      expect(window.location.hash).toBe('#csv')
    }
  })

  it('shows actionable worker errors/cancellation and supports clearing a cancelled chooser', async () => {
    const user = userEvent.setup()
    openCsv()
    await user.upload(screen.getByLabelText('Open local file'), csvFile())
    await user.click(screen.getByRole('button', { name: 'Preview' }))
    const worker = lastWorker()
    const queued = worker.onmessage
    act(() => worker.send({ id: worker.request.id, tool: 'csv', kind: 'stage', stage: 'parsing' }))
    expect(screen.getByText('Checking UTF-8, headers, rows, and cell limits...')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.getByText(/Cancelled. The worker stopped/)).toBeTruthy()
    act(() => queued?.(new MessageEvent('message', { data: { id: worker.request.id, tool: 'csv', kind: 'result', result: preview() } })))
    expect(screen.queryByRole('region', { name: 'CSV source profile' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Preview' }))
    act(() => lastWorker().send({ id: lastWorker().request.id, tool: 'csv', kind: 'error', message: 'Row 2, column 2: malformed quoted field. Check the quotes.' }))
    expect(screen.getByRole('alert').textContent).toContain('Row 2, column 2')
    expect(document.activeElement).toBe(screen.getByRole('alert'))
    fireEvent(screen.getByLabelText('Open local file'), new Event('cancel', { bubbles: true }))
    expect(screen.queryByText('private-csv-4739.csv')).toBeNull()
    expect(screen.getByRole('alert').textContent).toContain('Select one local file')
  })

  it('persists only theme/favorite IDs and clears metadata/filter content when leaving the workspace', async () => {
    const user = userEvent.setup()
    openCsv()
    await showPreview(user)
    await user.type(screen.getByRole('textbox', { name: 'Contains substring' }), 'private-filter-4739')
    await user.click(screen.getByRole('button', { name: 'Add CSV workspace to favorites' }))
    const saved = window.localStorage.getItem(PREFERENCES_KEY)
    expect(saved).not.toMatch(/private|value|header/)
    expect(JSON.parse(saved ?? '{}').favorites).toEqual(['csv'])
    expect(window.localStorage.length).toBe(1)
    expect(window.sessionStorage.length).toBe(0)
    expect(window.location.hash).toBe('#csv')
    await user.click(toolLink('JSON'))
    await screen.findByRole('heading', { name: 'JSON', level: 1 })
    await user.click(toolLink('CSV workspace'))
    await screen.findByRole('heading', { name: 'CSV workspace', level: 1 })
    expect(screen.queryByText('private-csv-4739.csv')).toBeNull()
    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Contains substring' }).value).toBe('')
    expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Filter column' }).disabled).toBe(true)
  })

  it('reports absent browser capabilities instead of using a main-thread or upload fallback', () => {
    vi.stubGlobal('Worker', undefined)
    openCsv()
    expect(screen.getByRole('alert').textContent).toContain('Dedicated workers are unavailable')
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Preview' }).disabled).toBe(true)
    expect(TestWorker.instances).toHaveLength(0)
  })
})

describe('shared local Blob download ownership', () => {
  it('expires successful URLs and immediately releases URLs when clicking fails', () => {
    vi.useFakeTimers()
    const { result, unmount } = renderHook(useLocalDownload, { wrapper: WorkspaceNavigationProvider })
    act(() => result.current.requestDownload(new Blob(['local']), 'local.txt'))
    act(() => vi.advanceTimersByTime(1000))
    expect(revokeUrl).toHaveBeenCalledOnce()
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => { throw new Error('Downloads blocked') })
    expect(() => result.current.requestDownload(new Blob(['local']), 'local.txt')).toThrow('Downloads blocked')
    expect(revokeUrl).toHaveBeenCalledTimes(2)
    expect(vi.getTimerCount()).toBe(0)
    unmount()
    expect(revokeUrl).toHaveBeenCalledTimes(2)
  })

  it('immediately releases its URL if the browser cannot attach the download link', () => {
    vi.useFakeTimers()
    const { result } = renderHook(useLocalDownload, { wrapper: WorkspaceNavigationProvider })
    vi.spyOn(document.body, 'append').mockImplementationOnce(() => { throw new Error('Cannot attach link') })
    expect(() => result.current.requestDownload(new Blob(['local']), 'local.txt')).toThrow('Cannot attach link')
    expect(revokeUrl).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
  })
})
