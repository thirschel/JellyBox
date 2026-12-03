import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, runTool, toolExample } from './catalog'
import type { ToolSettings } from './catalog'

describe('browser tool result contracts', () => {
  it('exports complete JSON string literals as JSON and decoded text as plain text', async () => {
    const example = toolExample('json-string', DEFAULT_SETTINGS)
    const encoded = await runTool('json-string', example, DEFAULT_SETTINGS)
    expect(encoded.text).toBe(JSON.stringify(example))
    expect(encoded.download).toEqual({ extension: 'json', mimeType: 'application/json' })
    const settings: ToolSettings = { ...DEFAULT_SETTINGS, 'json-string': { direction: 'decode' } }
    expect(toolExample('json-string', settings)).toBe(encoded.text)
    const decoded = await runTool('json-string', encoded.text, settings)
    expect(decoded.text).toBe(example)
    expect(decoded.download).toBeUndefined()
  })

  it('parses query pairs as downloadable JSON and builds query text from the builder example', async () => {
    const parsed = await runTool('query-string', toolExample('query-string', DEFAULT_SETTINGS), DEFAULT_SETTINGS)
    expect(JSON.parse(parsed.text)).toEqual([['tag', 'tea & coffee'], ['tag', 'Jellybox'], ['empty', '']])
    expect(parsed.download).toEqual({ extension: 'json', mimeType: 'application/json' })
    const settings = { ...DEFAULT_SETTINGS, 'query-string': { mode: 'build' as const } }
    const built = await runTool('query-string', toolExample('query-string', settings), settings)
    expect(built.text).toBe('tag=tea+%26+coffee&tag=Jellybox&empty=')
    expect(built.download).toBeUndefined()
  })

  it('returns QR geometry instead of a pretend text result', async () => {
    const result = await runTool('qr', 'Hello', DEFAULT_SETTINGS)
    expect(result.qr?.path).toMatch(/^M\d/)
    expect(result.text).toBe('')
    expect(result.message).toContain('complete payload')
  })

  it('exports JWT data as an unverified JSON document', async () => {
    const result = await runTool('jwt', toolExample('jwt', DEFAULT_SETTINGS), DEFAULT_SETTINGS)
    expect(JSON.parse(result.text)).toMatchObject({ unverified: true, header: { alg: 'none' }, claims: { sub: 'example' } })
    expect(result.download).toEqual({ extension: 'json', mimeType: 'application/json' })
    expect(result.message).toMatch(/unverified/i)
  })

  it('matches YAML/JSON download types to the selected conversion direction', async () => {
    const json = await runTool('yaml', 'a: 1', DEFAULT_SETTINGS)
    expect(json.text).toBe('{\n  "a": 1\n}')
    expect(json.download).toEqual({ extension: 'json', mimeType: 'application/json' })
    const yaml = await runTool('yaml', '{"a":1}', { ...DEFAULT_SETTINGS, yaml: { direction: 'json-to-yaml' } })
    expect(yaml.text).toBe('a: 1\n')
    expect(yaml.download).toEqual({ extension: 'yaml', mimeType: 'application/yaml' })
  })

  it('converts exact signed integers using both explicit base settings', async () => {
    const result = await runTool('number-base', '9007199254740993', DEFAULT_SETTINGS)
    expect(result.text).toBe('20000000000001')
    expect(result.message).toContain('base 10 to base 16')
    const binary = await runTool('number-base', '-FF', { ...DEFAULT_SETTINGS, 'number-base': { from: '16', to: '2' } })
    expect(binary.text).toBe('-11111111')
  })

  it.each(['from', 'to'] as const)('rejects invalid or blank %s base settings instead of using defaults', async (field) => {
    for (const value of ['', ' ', '1', '37', '2.5', '2e1', '0x10']) {
      const settings = { ...DEFAULT_SETTINGS, 'number-base': { ...DEFAULT_SETTINGS['number-base'], [field]: value } }
      await expect(runTool('number-base', '0', settings)).rejects.toThrow(`${field === 'from' ? 'Source' : 'Target'} base must be a whole number from 2 to 36`)
    }
  })

  it('provides a signed example valid in every selectable source base', async () => {
    for (let base = 2; base <= 36; base += 1) {
      const settings = { ...DEFAULT_SETTINGS, 'number-base': { from: base.toString(), to: '10' } }
      const result = await runTool('number-base', toolExample('number-base', settings), settings)
      expect(result.text).toBe((-(BigInt(base) ** 3n + BigInt(base))).toString())
    }
  })
})
