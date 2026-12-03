import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { appendFile, link, mkdtemp, readFile, rm, stat, truncate, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NATIVE_ERRORS, NATIVE_LIMITS, NativePdfError, PDF_POLICY } from '../shared/native-pdf.js'
import type { PdfOperation } from '../shared/native-pdf.js'
import { markerPdf } from '../tests/native/pdf-fixtures.js'
import type { NativeAdapterRequest } from './adapter.js'
import type { NativeProcessContext, NativeProcessResult, QpdfCommand } from './process.js'

const native = vi.hoisted(() => ({ run: vi.fn() }))
// Reset adapter readiness per test without creating different error-class identities.
vi.mock('../shared/native-pdf.js', async (importOriginal) => importOriginal())
vi.mock('./process.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('./process.js')>(),
  runQpdfProcess: native.run,
}))

interface InspectionFixture {
  version: number
  pages: Record<string, unknown>[]
  acroform: Record<string, unknown>
  qpdf: [Record<string, unknown>, Record<string, Record<string, unknown>>]
}

function inspection(pages: number): InspectionFixture {
  const objects: InspectionFixture['qpdf'][1] = {
    'obj:1 0 R': { value: { '/Type': '/Catalog', '/Pages': '2 0 R' } },
    'obj:2 0 R': { value: { '/Type': '/Pages', '/Count': pages } },
    trailer: { value: { '/Root': '1 0 R' } },
  }
  const pageList = Array.from({ length: pages }, (_value, index) => {
    const object = `${index + 3} 0 R`
    objects[`obj:${object}`] = { value: { '/Type': '/Page', '/Parent': '2 0 R' } }
    return { object, pageposfrom1: index + 1 }
  })
  return {
    version: 2,
    pages: pageList,
    acroform: { fields: [], hasacroform: false, needappearances: false },
    qpdf: [{
      jsonversion: 2, pdfversion: '1.7', calledgetallpages: true, pushedinheritedpageresources: false, maxobjectid: 50000,
    }, objects],
  }
}

function dictionary(fixture: InspectionFixture, object = '1 0 R'): Record<string, unknown> {
  return fixture.qpdf[1][`obj:${object}`]!.value as Record<string, unknown>
}

function valueObject(fixture: InspectionFixture, object: string, value: unknown) {
  fixture.qpdf[1][`obj:${object}`] = { value }
}

const ok = (stdout: Buffer = Buffer.alloc(0)): NativeProcessResult => ({ code: 0, stdout, stderr: Buffer.alloc(0) })
let adapter: typeof import('./qpdf.js')
let directory = ''
let sources: Map<string, InspectionFixture>
let inputJson: Buffer | undefined
let outputJson: InspectionFixture | undefined
let assembledPages: number
let stages: string[]

async function baseRun(command: QpdfCommand, context: NativeProcessContext): Promise<NativeProcessResult> {
  if (context.signal.aborted) throw new NativePdfError('cancelled')
  if (performance.now() >= context.deadline) throw new NativePdfError('timeout')
  switch (command.kind) {
    case 'version':
      return ok(Buffer.from('qpdf version 12.2.0\nRun qpdf --copyright to see copyright and license information.\n'))
    case 'encryption':
      return { ...ok(), code: 2 }
    case 'check':
      return ok()
    case 'inspect':
      return ok(sources.has(command.inputPath)
        ? inputJson ?? Buffer.from(JSON.stringify(sources.get(command.inputPath)))
        : Buffer.from(JSON.stringify(outputJson ?? inspection(assembledPages))))
    case 'assemble':
      assembledPages = command.sources.reduce((sum, source) => sum + source.pages.length, 0)
      await writeFile(command.outputPath, markerPdf(Array.from({ length: assembledPages }, (_value, index) => `OUTPUT ${index + 1}`)), { flag: 'r+' })
      return ok()
  }
}

async function request(operation: PdfOperation = 'extract', pages: number[] | undefined = [3, 1], counts = [3]): Promise<NativeAdapterRequest> {
  const inputPaths: string[] = []
  const inputs: { bytes: number }[] = []
  for (const [index, count] of counts.entries()) {
    const path = join(directory, `input-${index + 1}.pdf`)
    const bytes = markerPdf(Array.from({ length: count }, (_value, page) => `SOURCE ${index + 1} PAGE ${page + 1}`))
    await writeFile(path, bytes, { flag: 'wx', mode: 0o600 })
    sources.set(path, inspection(count))
    inputPaths.push(path)
    inputs.push({ bytes: bytes.length })
  }
  return {
    descriptor: { operation, inputs, ...(operation !== 'merge' ? { pages } : {}) },
    inputPaths, outputPath: join(directory, 'result.pdf'), signal: new AbortController().signal,
    deadline: performance.now() + NATIVE_LIMITS.deadlineMs,
    onStage: (stage) => { stages.push(stage) },
  }
}

beforeEach(async () => {
  directory = ''
  directory = await mkdtemp(join(tmpdir(), '.native-qpdf-test-'))
  sources = new Map()
  inputJson = undefined
  outputJson = undefined
  assembledPages = 0
  stages = []
  native.run.mockReset().mockImplementation(baseRun)
  vi.resetModules()
  adapter = await import('./qpdf.js')
  await adapter.assertNativeRuntime()
})

afterEach(async () => {
  if (directory) await rm(directory, { recursive: true, force: true })
})

describe('qpdf admission and page assembly', () => {
  it.each([
    ['merge', undefined, [2, 3], [[1, 2], [1, 2, 3]], 5],
    ['extract', [3, 1], [3], [[3, 1]], 2],
    ['reorder', [3, 1, 2], [3], [[3, 1, 2]], 3],
  ] as const)('builds the exact %s selections and validates a fresh result before returning', async (operation, pages, counts, selections, expectedPages) => {
    const job = await request(operation, pages ? [...pages] : undefined, [...counts])
    const result = await adapter.runQpdfJob(job)
    const assembly = native.run.mock.calls.find(([command]) => command.kind === 'assemble')?.[0] as Extract<QpdfCommand, { kind: 'assemble' }>
    expect(assembly).toEqual({
      kind: 'assemble', sources: job.inputPaths.map((inputPath, index) => ({ inputPath, pages: selections[index] })), outputPath: job.outputPath,
    })
    expect(result).toEqual({
      bytes: (await stat(job.outputPath)).size, pages: expectedPages, inputPages: [...counts], engineVersion: '12.2.0', policy: PDF_POLICY,
    })
    expect(stages).toEqual(['checking-inputs', 'assembling', 'checking-output'])
    expect(native.run.mock.calls.filter(([command]) => command.kind === 'check')).toHaveLength(counts.length + 1)
  })

  it('snapshots the descriptor before asynchronous inspection rather than letting late changes alter argv', async () => {
    const job = await request()
    native.run.mockImplementation(async (command: QpdfCommand, context: NativeProcessContext) => {
      if (command.kind === 'encryption') {
        job.descriptor.operation = 'reorder'
        job.descriptor.pages = [2, 3, 1]
      }
      return baseRun(command, context)
    })
    expect((await adapter.runQpdfJob(job)).pages).toBe(2)
    const assembly = native.run.mock.calls.find(([command]) => command.kind === 'assemble')?.[0] as Extract<QpdfCommand, { kind: 'assemble' }>
    expect(assembly.sources[0]?.pages).toEqual([3, 1])
  })

  it.each([
    ['extract', [4]], ['reorder', [3, 1]], ['extract', [1, 1]],
  ] as const)('validates actual page bounds/permutations for %s before starting assembly', async (operation, pages) => {
    await expect(adapter.runQpdfJob(await request(operation, [...pages]))).rejects.toMatchObject({ code: 'invalid_pages' })
    expect(native.run.mock.calls.some(([command]) => command.kind === 'assemble')).toBe(false)
  })

  it('bounds admitted aggregate pages even when the selected output would be small', async () => {
    await expect(adapter.runQpdfJob(await request('merge', undefined, [501, 500]))).rejects.toMatchObject({ code: 'resource_limit' })
    expect(native.run.mock.calls.some(([command]) => command.kind === 'assemble')).toBe(false)
  })

  it('requires an explicit successful startup check and the pinned qpdf version', async () => {
    vi.resetModules()
    const unchecked = await import('./qpdf.js')
    const job = await request()
    await expect(unchecked.runQpdfJob(job)).rejects.toMatchObject({ code: 'native_unavailable' })
    native.run.mockResolvedValue(ok(Buffer.from('qpdf version 13.0.0\n')))
    await expect(unchecked.assertNativeRuntime()).rejects.toMatchObject({ code: 'native_unavailable' })
    await expect(unchecked.runQpdfJob(job)).rejects.toMatchObject({ code: 'native_unavailable' })
  })

  it('does not refresh readiness with another native process for every job', async () => {
    await Promise.all([adapter.assertNativeRuntime(), adapter.assertNativeRuntime()])
    expect(native.run.mock.calls.filter(([command]) => command.kind === 'version')).toHaveLength(1)
  })

  it.each([0, 3] as const)('does not confuse --is-encrypted exit %i with ordinary success', async (code) => {
    native.run.mockResolvedValueOnce({ ...ok(), code })
    await expect(adapter.runQpdfJob(await request())).rejects.toMatchObject({ code: code === 0 ? 'unsupported_input' : 'input_warning' })
    expect(native.run.mock.calls.some(([command]) => command.kind === 'assemble')).toBe(false)
  })

  it('does not treat an encryption-probe read error with exit 2 as proof of a valid unencrypted PDF', async () => {
    native.run.mockResolvedValueOnce({ code: 2, stdout: Buffer.alloc(0), stderr: Buffer.from('/private/source.pdf: cannot read') })
    const running = adapter.runQpdfJob(await request())
    await expect(running).rejects.toMatchObject({ code: 'invalid_pdf', message: NATIVE_ERRORS.invalid_pdf.message })
  })

  it('lets the structural check classify a warning hidden by the encryption probe special exit status', async () => {
    native.run.mockImplementation(async (command: QpdfCommand, context: NativeProcessContext) => {
      if (command.kind === 'encryption') return { ...ok(), code: 2, stderr: Buffer.from('WARNING: repaired xref') }
      if (command.kind === 'check') return { ...ok(), code: 3, stderr: Buffer.from('WARNING: repaired xref') }
      return baseRun(command, context)
    })
    await expect(adapter.runQpdfJob(await request())).rejects.toMatchObject({ code: 'input_warning' })
  })

  it.each(['check', 'inspect', 'assemble'] as const)('rejects warnings from %s and never exposes raw stderr', async (kind) => {
    native.run.mockImplementation(async (command: QpdfCommand, context: NativeProcessContext) => command.kind === kind
      ? { code: 3, stdout: Buffer.alloc(0), stderr: Buffer.from('WARNING: /private/secret.pdf: repair details') }
      : baseRun(command, context))
    await expect(adapter.runQpdfJob(await request())).rejects.toMatchObject({ code: 'input_warning', message: NATIVE_ERRORS.input_warning.message })
  })

  it('also rejects unexpected diagnostics accompanying exit zero', async () => {
    native.run.mockImplementation(async (command: QpdfCommand, context: NativeProcessContext) => command.kind === 'check'
      ? { ...ok(), stderr: Buffer.from('WARNING: unexpected') } : baseRun(command, context))
    await expect(adapter.runQpdfJob(await request())).rejects.toMatchObject({ code: 'input_warning' })
  })

  it('preserves typed termination failures but strips custom exception messages', async () => {
    native.run.mockRejectedValueOnce(new NativePdfError('resource_limit', '/private/secret.pdf: allocation detail'))
    await expect(adapter.runQpdfJob(await request())).rejects.toMatchObject({ code: 'resource_limit', message: NATIVE_ERRORS.resource_limit.message })
  })

  it('honors a deadline already spent staging and cancellation between inspection steps', async () => {
    const job = await request()
    job.deadline = performance.now() - 1
    await expect(adapter.runQpdfJob(job)).rejects.toMatchObject({ code: 'timeout' })
    const controller = new AbortController()
    job.deadline = performance.now() + 30_000
    job.signal = controller.signal
    job.onStage = () => controller.abort(new Error('/private/reason'))
    await expect(adapter.runQpdfJob(job)).rejects.toMatchObject({ code: 'cancelled' })
    expect(native.run.mock.calls.filter(([command]) => command.kind !== 'version')).toHaveLength(0)
  })
})

const prohibited: [string, (fixture: InspectionFixture) => void][] = [
  ['AcroForm summary', (fixture) => { fixture.acroform.hasacroform = true }],
  ['form fields summary', (fixture) => { fixture.acroform.fields = [{ fieldtype: '/Tx' }] }],
  ['indirect AcroForm catalog', (fixture) => {
    dictionary(fixture)['/AcroForm'] = '2000 0 R'
    valueObject(fixture, '2000 0 R', { '/Fields': [] })
  }],
  ['XFA in a stream dictionary', (fixture) => {
    fixture.qpdf[1]['obj:2000 0 R'] = { stream: { dict: { '/XFA': null } } }
  }],
  ['indirect widget subtype', (fixture) => {
    dictionary(fixture, '3 0 R')['/Annots'] = [{ '/Subtype': '2000 0 R' }]
    valueObject(fixture, '2000 0 R', '/Widget')
  }],
  ['indirect field type', (fixture) => {
    valueObject(fixture, '2000 0 R', { '/FT': '2001 0 R' })
    valueObject(fixture, '2001 0 R', '/Tx')
  }],
  ['chained indirect signature type', (fixture) => {
    valueObject(fixture, '2000 0 R', { '/Type': '2001 0 R' })
    valueObject(fixture, '2001 0 R', '2002 0 R')
    valueObject(fixture, '2002 0 R', '/Sig')
  }],
  ['indirect timestamp type', (fixture) => {
    valueObject(fixture, '2000 0 R', { '/Type': '2001 0 R' })
    valueObject(fixture, '2001 0 R', '/DocTimeStamp')
  }],
  ['indirect signature subfilter', (fixture) => {
    valueObject(fixture, '2000 0 R', { '/SubFilter': '2001 0 R' })
    valueObject(fixture, '2001 0 R', '/ETSI.CAdES.detached')
  }],
  ['signature byte range without a Type', (fixture) => { valueObject(fixture, '2000 0 R', { '/ByteRange': [0, 10, 20, 10] }) }],
  ['certification permissions', (fixture) => {
    dictionary(fixture)['/Perms'] = '2000 0 R'
    valueObject(fixture, '2000 0 R', { '/DocMDP': '2001 0 R' })
    valueObject(fixture, '2001 0 R', {})
  }],
  ['indirect certification transform name', (fixture) => {
    valueObject(fixture, '2000 0 R', { '/TransformMethod': '2001 0 R' })
    valueObject(fixture, '2001 0 R', '/DocMDP')
  }],
  ['canonical escaped-name alternative', (fixture) => { valueObject(fixture, '2000 0 R', { 'n:/Sub#74ype': 'n:/Wid#67et' }) }],
]

describe('bounded canonical qpdf JSON policy', () => {
  it.each(prohibited)('rejects %s even when the summary is empty', async (_label, change) => {
    const job = await request()
    change(sources.get(job.inputPaths[0]!)!)
    await expect(adapter.runQpdfJob(job)).rejects.toMatchObject({ code: 'unsupported_input' })
    expect(native.run.mock.calls.some(([command]) => command.kind === 'assemble')).toBe(false)
  })

  it.each([
    Buffer.from('{'),
    Buffer.from([0xff, 0xfe, 0xfd]),
    Buffer.from('{"version":2,"qpdf":[]}'),
    Buffer.from(JSON.stringify({ ...inspection(1), acroform: undefined })),
  ])('rejects malformed or incomplete JSON instead of guessing at admission', async (bytes) => {
    inputJson = bytes
    await expect(adapter.runQpdfJob(await request())).rejects.toMatchObject({ code: 'invalid_pdf' })
  })

  it('rejects an oversized JSON inspection', async () => {
    inputJson = Buffer.alloc(NATIVE_LIMITS.jsonBytes + 1, 32)
    await expect(adapter.runQpdfJob(await request())).rejects.toMatchObject({ code: 'resource_limit' })
  })

  it('rejects excessive nesting and cyclic indirect names without recursion or hangs', async () => {
    const job = await request()
    let nested: unknown = null
    for (let depth = 0; depth < 70; depth += 1) nested = [nested]
    valueObject(sources.get(job.inputPaths[0]!)!, '2000 0 R', nested)
    await expect(adapter.runQpdfJob(job)).rejects.toMatchObject({ code: 'resource_limit' })
    const clean = inspection(3)
    valueObject(clean, '2000 0 R', { '/Type': '2001 0 R' })
    valueObject(clean, '2001 0 R', '2001 0 R')
    sources.set(job.inputPaths[0]!, clean)
    await expect(adapter.runQpdfJob(job)).rejects.toMatchObject({ code: 'invalid_pdf' })
  })

  it('rejects stream data in an inspection that was requested without stream data', async () => {
    const job = await request()
    sources.get(job.inputPaths[0]!)!.qpdf[1]['obj:2000 0 R'] = { stream: { dict: {}, data: 'c2VjcmV0' } }
    await expect(adapter.runQpdfJob(job)).rejects.toMatchObject({ code: 'invalid_pdf' })
  })

  it('does not count brackets or escaped quotes inside PDF strings as JSON nesting', async () => {
    const job = await request()
    valueObject(sources.get(job.inputPaths[0]!)!, '2000 0 R', `u:${'["\\'.repeat(100)}`)
    expect((await adapter.runQpdfJob(job)).pages).toBe(2)
  })

  it('does not confuse ordinary PDF strings with names, and does not claim to sanitize page-associated content', async () => {
    const job = await request()
    const fixture = sources.get(job.inputPaths[0]!)!
    const pageData = {
      '/Contents': 'u:/Widget /Sig /ByteRange',
      '/Metadata': { '/Subtype': '/XML', '/Canary': 'u:retained-page-metadata' },
      '/Annots': [{ '/Subtype': '/Link', '/A': { '/S': '/URI', '/URI': 'u:https://example.invalid/' },
        '/FS': { '/Type': '/Filespec', '/F': 'u:page-associated.txt' } }],
    }
    Object.assign(dictionary(fixture, '3 0 R'), pageData)
    dictionary(fixture)['/Metadata'] = { '/Canary': 'u:document-metadata' }
    dictionary(fixture)['/PageLabels'] = { '/Nums': [0, { '/P': 'u:label' }] }
    fixture.qpdf[1].trailer!.value = { '/Root': '1 0 R', '/Info': { '/Title': 'u:document-title' } }
    outputJson = inspection(2)
    Object.assign(dictionary(outputJson, '3 0 R'), pageData)
    expect((await adapter.runQpdfJob(job)).pages).toBe(2)
  })

  it.each(['/Metadata', '/Outlines', '/PageLabels', '/Names', '/StructTreeRoot', '/MarkInfo', '/AcroForm', '/Perms'])('rejects prohibited output catalog structure %s', async (key) => {
    outputJson = inspection(2)
    dictionary(outputJson)[key] = {}
    await expect(adapter.runQpdfJob(await request())).rejects.toMatchObject({ code: 'output_invalid' })
  })

  it('rejects surviving document Info, wrong output counts, and malformed page summaries', async () => {
    const job = await request()
    outputJson = inspection(2)
    outputJson.qpdf[1].trailer!.value = { '/Root': '1 0 R', '/Info': { '/Title': 'u:unexpected' } }
    await expect(adapter.runQpdfJob(job)).rejects.toMatchObject({ code: 'output_invalid' })
    await rm(job.outputPath)
    outputJson = inspection(1)
    await expect(adapter.runQpdfJob(job)).rejects.toMatchObject({ code: 'output_invalid' })
    await rm(job.outputPath)
    outputJson = inspection(2)
    outputJson.pages[1]!.object = outputJson.pages[0]!.object
    await expect(adapter.runQpdfJob(job)).rejects.toMatchObject({ code: 'output_invalid' })
  })
})

describe('fresh server-owned file validation', () => {
  it('refuses to overwrite any existing result', async () => {
    const job = await request()
    const previous = Buffer.from('%PDF-previous-result')
    await writeFile(job.outputPath, previous)
    await expect(adapter.runQpdfJob(job)).rejects.toMatchObject({ code: 'output_invalid' })
    expect(await readFile(job.outputPath)).toEqual(previous)
    expect(native.run.mock.calls.some(([command]) => command.kind === 'assemble')).toBe(false)
  })

  it('checks actual source bytes, size and PDF signature before spawning', async () => {
    const job = await request()
    await appendFile(job.inputPaths[0]!, 'extra')
    await expect(adapter.runQpdfJob(job)).rejects.toMatchObject({ code: 'invalid_pdf' })
    await truncate(job.inputPaths[0]!, NATIVE_LIMITS.fileBytes + 1)
    await expect(adapter.runQpdfJob(job)).rejects.toMatchObject({ code: 'resource_limit' })
    await writeFile(job.inputPaths[0]!, Buffer.alloc(job.descriptor.inputs[0]!.bytes, 65))
    await expect(adapter.runQpdfJob(job)).rejects.toMatchObject({ code: 'invalid_pdf' })
    expect(native.run.mock.calls.filter(([command]) => command.kind !== 'version')).toHaveLength(0)
  })

  it('rejects hard-linked inputs rather than assuming ownership of another file', async () => {
    const job = await request()
    await link(job.inputPaths[0]!, join(directory, 'other-link.pdf'))
    await expect(adapter.runQpdfJob(job)).rejects.toMatchObject({ code: 'invalid_pdf' })
  })

  it.each(['empty', 'wrong-signature', 'oversized', 'replaced-inode'] as const)('rejects an %s result even when the native exit status is zero', async (failure) => {
    const job = await request()
    native.run.mockImplementation(async (command: QpdfCommand, context: NativeProcessContext) => {
      const result = await baseRun(command, context)
      if (command.kind === 'assemble') {
        if (failure === 'empty') await truncate(command.outputPath, 0)
        if (failure === 'wrong-signature') await writeFile(command.outputPath, 'not a PDF')
        if (failure === 'oversized') await truncate(command.outputPath, NATIVE_LIMITS.outputBytes + 1)
        if (failure === 'replaced-inode') {
          await rm(command.outputPath)
          await link(command.sources[0]!.inputPath, command.outputPath)
        }
      }
      return result
    })
    await expect(adapter.runQpdfJob(job)).rejects.toMatchObject({ code: failure === 'oversized' ? 'resource_limit' : 'output_invalid' })
  })
})

const fixedLinuxRuntime = process.platform === 'linux' && existsSync('/usr/bin/qpdf') && existsSync('/usr/bin/prlimit')
describe.skipIf(!fixedLinuxRuntime)('real fixed-binary Linux fixture checks (no independent text extractor)', () => {
  beforeEach(async () => {
    const actual = await vi.importActual<typeof import('./process.js')>('./process.js')
    native.run.mockImplementation(actual.runQpdfProcess)
    vi.resetModules()
    adapter = await import('./qpdf.js')
    await adapter.assertNativeRuntime()
  })

  it.each([
    ['AcroForm', { catalog: '/AcroForm 6 0 R', objects: ['<< /Fields [] >>'] }],
    ['XFA', { catalog: '/AcroForm 6 0 R', objects: ['<< /Fields [] /XFA 7 0 R >>', '<< /Length 0 >>\nstream\nendstream'] }],
    ['indirect widget name', { page: '/Annots [6 0 R]', objects: ['<< /Type /Annot /Sub#74ype 7 0 R /Rect [0 0 20 20] >>', '/Widget'] }],
    ['indirect signature name', { catalog: '/Synthetic 6 0 R', objects: ['<< /Type 7 0 R >>', '/Sig'] }],
    ['certification', { catalog: '/Perms 6 0 R', objects: ['<< /DocMDP 7 0 R >>', '<< /Type /Sig >>'] }],
  ] as const)('rejects actual %s structures', async (_label, options) => {
    const job = await request('extract', [1], [1])
    const bytes = markerPdf(['ALPHA'], options)
    await writeFile(job.inputPaths[0]!, bytes)
    job.descriptor.inputs[0]!.bytes = bytes.length
    await expect(adapter.runQpdfJob(job)).rejects.toMatchObject({ code: 'unsupported_input' })
  })

  it('rejects an actual repaired cross-reference warning', async () => {
    const job = await request('extract', [1], [1])
    const bytes = markerPdf(['ALPHA'], { brokenXref: true })
    await writeFile(job.inputPaths[0]!, bytes)
    job.descriptor.inputs[0]!.bytes = bytes.length
    await expect(adapter.runQpdfJob(job)).rejects.toMatchObject({ code: 'input_warning' })
  })

  it('rejects encryption even with an empty user password', async () => {
    const job = await request('extract', [1], [1])
    const encryptedPath = join(directory, 'encrypted.pdf')
    const encryption = spawnSync('/usr/bin/prlimit', [
      '--as=268435456:268435456', '--cpu=10:12', '--fsize=33554432:33554432',
      '--nofile=64:64', '--nproc=16:16', '--', '/usr/bin/qpdf',
      job.inputPaths[0]!, '--encrypt', '', 'synthetic-owner-only', '256', '--', encryptedPath,
    ], { shell: false, timeout: 5000, maxBuffer: 64 * 1024, env: { LC_ALL: 'C', PATH: '/usr/bin:/bin' } })
    expect(encryption.status).toBe(0)
    await writeFile(job.inputPaths[0]!, await readFile(encryptedPath))
    job.descriptor.inputs[0]!.bytes = (await stat(job.inputPaths[0]!)).size
    await expect(adapter.runQpdfJob(job)).rejects.toMatchObject({ code: 'unsupported_input' })
  })

  it('accepts assembly only after real checks remove Info/XMP, page labels, outlines, attachment names, and tags', async () => {
    const job = await request('extract', [1], [1])
    const metadata = '<x:xmpmeta xmlns:x="adobe:ns:meta/">DOCUMENT-METADATA-CANARY</x:xmpmeta>\n'
    const embedded = 'DOCUMENT-ATTACHMENT-CANARY\n'
    const bytes = markerPdf(['ALPHA'], {
      catalog: '/Metadata 6 0 R /PageLabels << /Nums [0 << /S /D /P (LABEL-CANARY-) /St 9 >>] >> /Outlines 8 0 R /StructTreeRoot 9 0 R /MarkInfo << /Marked true >> /Names << /EmbeddedFiles << /Names [(fixture.txt) 10 0 R] >> >>',
      infoObject: 7,
      objects: [
        `<< /Type /Metadata /Subtype /XML /Length ${Buffer.byteLength(metadata)} >>\nstream\n${metadata}endstream`,
        '<< /Title (DOCUMENT-INFO-CANARY) >>',
        '<< /Type /Outlines /Count 0 >>',
        '<< /Type /StructTreeRoot /K [] >>',
        '<< /Type /Filespec /F (fixture.txt) /EF << /F 11 0 R >> >>',
        `<< /Type /EmbeddedFile /Length ${Buffer.byteLength(embedded)} >>\nstream\n${embedded}endstream`,
      ],
    })
    await writeFile(job.inputPaths[0]!, bytes)
    job.descriptor.inputs[0]!.bytes = bytes.length
    expect((await adapter.runQpdfJob(job)).pages).toBe(1)
  })
})
