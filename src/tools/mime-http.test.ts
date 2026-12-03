import { describe, expect, it } from 'vitest'
import { mimeHttpReference } from './mime-http'
import { DEFAULT_SETTINGS, runTool, toolExample } from './catalog'
import type { ReferenceMode } from './mime-http'

describe('bundled MIME and HTTP reference', () => {
  it('looks up ASCII MIME/extension spelling without treating extensions as unique types', () => {
    expect(JSON.parse(mimeHttpReference(' \tApplication/JSON\r\n', 'mime'))).toMatchObject({
      query: 'application/json',
      matches: [{ mimeType: 'application/json', extensions: ['json'] }],
    })
    expect(JSON.parse(mimeHttpReference('.XML', 'extension')).matches).toEqual([
      { mimeType: 'application/xml', extensions: ['xml'] },
      { mimeType: 'text/xml', extensions: ['xml'] },
    ])
    expect(JSON.parse(mimeHttpReference('Js', 'extension')).matches).toEqual([
      { mimeType: 'text/javascript', extensions: ['js', 'mjs'] },
    ])
  })

  it('uses registered status phrases and method safety/idempotency facts', () => {
    expect(JSON.parse(mimeHttpReference('413', 'status')).matches).toEqual([{ code: 413, phrase: 'Content Too Large' }])
    expect(JSON.parse(mimeHttpReference('422', 'status')).matches).toEqual([{ code: 422, phrase: 'Unprocessable Content' }])
    expect(JSON.parse(mimeHttpReference('gEt', 'method')).matches).toEqual([{ method: 'GET', safe: true, idempotent: true }])
    expect(JSON.parse(mimeHttpReference('PUT', 'method')).matches).toEqual([{ method: 'PUT', safe: false, idempotent: true }])
    expect(JSON.parse(mimeHttpReference('PATCH', 'method')).matches).toEqual([{ method: 'PATCH', safe: false, idempotent: false }])
    expect(JSON.parse(mimeHttpReference('CONNECT', 'method')).matches).toEqual([{ method: 'CONNECT', safe: false, idempotent: false }])
  })

  it.each<ReferenceMode>(['mime', 'extension', 'status', 'method'])('exports the complete bounded %s table and its provenance date for empty input', (mode) => {
    const text = mimeHttpReference(' \t\r\n\v\f', mode)
    const result = JSON.parse(text)
    expect(result).toMatchObject({ reference: mode, datasetDate: '2026-12-03', query: null })
    expect(result.coverage).toContain('not a complete registry')
    expect(result.matches.length).toBe({ mime: 27, extension: 27, status: 37, method: 9 }[mode])
    expect(text.length).toBeLessThanOrEqual(32_768)
    expect(text).toBe(mimeHttpReference('', mode))
  })

  it.each<[string, ReferenceMode]>([
    ['application/not-in-bundle', 'mime'], ['unknown', 'extension'], ['599', 'status'], ['PROPFIND', 'method'],
  ])('reports an explicit no-match error for %s rather than guessing', (query, mode) => {
    expect(() => mimeHttpReference(query, mode)).toThrow('No matching entry')
  })

  it.each<[string, ReferenceMode]>([
    ['text/html; charset=utf-8', 'mime'], ['text/*', 'mime'], ['text/\u212a', 'mime'],
    ['file.json', 'extension'], ['../json', 'extension'], ['\uff4ason', 'extension'],
    ['+200', 'status'], ['0200', 'status'], ['200 OK', 'status'], ['\uff12\uff10\uff10', 'status'],
    ['G ET', 'method'], ['\u212aET', 'method'], ['GET\nPOST', 'method'],
    ['\u00a0GET', 'method'], ['GET\uFEFF', 'method'], ['\ud800', 'method'],
    ['<script>alert(1)</script>', 'extension'],
  ])('rejects parameters, filenames, non-ASCII, and malformed tokens %j', (query, mode) => {
    expect(() => mimeHttpReference(query, mode)).toThrow()
  })

  it('counts surrounding whitespace toward the inclusive input budget', () => {
    const input = ' '.repeat(253) + 'GET'
    expect(JSON.parse(mimeHttpReference(input, 'method')).query).toBe('GET')
    expect(() => mimeHttpReference(input + ' ', 'method')).toThrow('256 input UTF-16 code units')
    expect(JSON.parse(mimeHttpReference(' '.repeat(256), 'method')).matches).toHaveLength(9)
  })

  it.each<ReferenceMode>(['mime', 'extension', 'status', 'method'])('runs the literal %s example through lazy dispatch and exports JSON', async (mode) => {
    const settings = { ...DEFAULT_SETTINGS, 'mime-http': { mode } }
    const result = await runTool('mime-http', toolExample('mime-http', settings), settings)
    expect(JSON.parse(result.text).matches.length).toBeGreaterThan(0)
    expect(result.download).toEqual({ extension: 'json', mimeType: 'application/json' })
    await expect(runTool('mime-http', 'not in the reference', settings)).rejects.toThrow()
  })
})
