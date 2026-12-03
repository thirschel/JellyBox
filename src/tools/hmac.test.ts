import { createHmac } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SHA_ALGORITHMS } from './generate'
import {
  generateHmac, HMAC_KEY_BYTE_LIMIT, HMAC_KEY_INPUT_LIMIT, HMAC_MESSAGE_BYTE_LIMIT, HMAC_MESSAGE_INPUT_LIMIT,
} from './hmac'
import type { HmacOptions } from './hmac'

const options: HmacOptions = { algorithm: 'SHA-256', key: 'Jefe', keyEncoding: 'utf8' }
afterEach(() => vi.unstubAllGlobals())

describe('HMAC generation', () => {
  it.each([
    ['SHA-256', 'b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7'],
    ['SHA-384', 'afd03944d84895626b0825f4ab46907f15f9dadbe4101ec682aa034c7cebc59cfaea9ea9076ede7f4af152e8b2fa9cb6'],
    ['SHA-512', '87aa7cdea5ef619d4ff0b4241a1d6cb02379f4e2ce4ec2787ad0b30545e17cdedaa833b7d6b8a702038b274eaea3f4e4be9d914eeb61f1702e696c203a126854'],
  ] as const)('matches RFC 4231 case 1 with %s and a raw hex key', async (algorithm, expected) => {
    expect(await generateHmac('Hi There', { algorithm, key: '0b'.repeat(20), keyEncoding: 'hex' })).toBe(expected)
  })

  it.each(SHA_ALGORITHMS)('imports arbitrary binary key bytes for %s without UTF-8 decoding', async (algorithm) => {
    const key = Buffer.from([0xff, 0x00, 0x80, 0xfe, 0xc3, 0x01])
    const message = '\ufeffcaf\u00e9 \u{1f34a}\r\n'
    const expected = createHmac(algorithm.toLowerCase().replace('-', ''), key).update(message).digest('hex')
    for (const keyEncoding of ['hex', 'base64'] as const) {
      expect(await generateHmac(message, { algorithm, key: key.toString(keyEncoding), keyEncoding })).toBe(expected)
    }
  })

  it('preserves empty messages and UTF-8 key whitespace/BOM, and imports nonextractable signing-only keys', async () => {
    const key = ' \ufeffcaf\u00e9 \u{1f34a}\n'
    const imported = vi.spyOn(crypto.subtle, 'importKey')
    expect(await generateHmac('', { ...options, key })).toBe(createHmac('sha256', key).update('').digest('hex'))
    expect(imported).toHaveBeenCalledWith('raw', new TextEncoder().encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  })

  it.each(['utf8', 'hex', 'base64'] as const)('rejects empty %s keys as an explicit v1 restriction', async (keyEncoding) => {
    await expect(generateHmac('', { ...options, key: '', keyEncoding })).rejects.toThrow('nonempty secret key')
  })

  it.each(['0', '0x41', 'gg', 'aa bb', 'aa\n'])('rejects malformed hex keys %j', async (key) => {
    await expect(generateHmac('message', { ...options, key, keyEncoding: 'hex' })).rejects.toThrow('complete hex byte pairs')
  })

  it.each(['Zg', 'Zg=', 'A===', 'AA=A', '_w==', '-w==', '/w==\n', 'Zg== '])('rejects malformed or nonstandard Base64 keys %j', async (key) => {
    await expect(generateHmac('message', { ...options, key, keyEncoding: 'base64' })).rejects.toThrow('standard Base64')
  })

  it.each(['Zh==', 'Zm9='])('rejects noncanonical Base64 padding bits in %j', async (key) => {
    await expect(generateHmac('message', { ...options, key, keyEncoding: 'base64' })).rejects.toThrow('padding bits')
  })

  it('rejects unpaired Unicode in the message or UTF-8 key rather than replacing it', async () => {
    await expect(generateHmac('\ud800', options)).rejects.toThrow('surrogate')
    await expect(generateHmac('message', { ...options, key: '\udfff' })).rejects.toThrow('surrogate')
  })

  it('enforces inclusive message code-unit and UTF-8 byte budgets without truncation', async () => {
    const ascii = 'a'.repeat(HMAC_MESSAGE_INPUT_LIMIT)
    expect(await generateHmac(ascii, options)).toBe(createHmac('sha256', options.key).update(ascii).digest('hex'))
    const unicode = '\u00e9'.repeat(HMAC_MESSAGE_BYTE_LIMIT / 2)
    expect(await generateHmac(unicode, options)).toBe(createHmac('sha256', options.key).update(unicode).digest('hex'))
    await expect(generateHmac(ascii + 'a', options)).rejects.toThrow('100,000 UTF-16 code units')
    await expect(generateHmac(unicode + 'a', options)).rejects.toThrow('100,000 UTF-8 bytes')
  })

  it('enforces inclusive raw and decoded key budgets with full 128-character SHA-512 output', async () => {
    const key = Buffer.alloc(HMAC_KEY_BYTE_LIMIT, 0xff)
    const expected = createHmac('sha512', key).update('message').digest('hex')
    const result = await generateHmac('message', { algorithm: 'SHA-512', key: key.toString('hex'), keyEncoding: 'hex' })
    expect(key.toString('hex')).toHaveLength(HMAC_KEY_INPUT_LIMIT)
    expect(result).toBe(expected)
    expect(result).toHaveLength(128)
    expect(await generateHmac('message', { algorithm: 'SHA-512', key: key.toString('base64'), keyEncoding: 'base64' })).toBe(expected)
    expect(await generateHmac('message', { ...options, key: 'a'.repeat(HMAC_KEY_BYTE_LIMIT) }))
      .toBe(createHmac('sha256', 'a'.repeat(HMAC_KEY_BYTE_LIMIT)).update('message').digest('hex'))
    await expect(generateHmac('', { ...options, key: 'a'.repeat(HMAC_KEY_INPUT_LIMIT + 1) })).rejects.toThrow('8,192 raw')
    await expect(generateHmac('', { ...options, key: '\u00e9'.repeat(HMAC_KEY_BYTE_LIMIT / 2) + 'a' })).rejects.toThrow('4,096 decoded bytes')
    await expect(generateHmac('', { ...options, key: Buffer.alloc(HMAC_KEY_BYTE_LIMIT + 1).toString('base64'), keyEncoding: 'base64' })).rejects.toThrow('4,096 decoded bytes')
  })

  it('reports unavailable Web Crypto and propagates signing failures without a fallback', async () => {
    const sign = vi.spyOn(crypto.subtle, 'sign').mockRejectedValueOnce(new Error('HMAC signing unavailable.'))
    await expect(generateHmac('message', options)).rejects.toThrow('HMAC signing unavailable.')
    sign.mockRestore()
    vi.stubGlobal('crypto', {})
    await expect(generateHmac('message', options)).rejects.toThrow('HTTPS or localhost')
  })

  it('rejects an incomplete crypto result instead of returning a truncated MAC', async () => {
    vi.spyOn(crypto.subtle, 'sign').mockResolvedValueOnce(new ArrayBuffer(16))
    await expect(generateHmac('message', options)).rejects.toThrow('unexpected HMAC length')
  })
})
