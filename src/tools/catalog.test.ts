import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, runTool, toolExample } from './catalog'

describe('browser tool result contracts', () => {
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
})
