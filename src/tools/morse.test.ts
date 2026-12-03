import { describe, expect, it } from 'vitest'
import { decodeMorse, encodeMorse } from './morse'

describe('documented International Morse subset', () => {
  it('encodes known letter/digit vectors and decodes uppercase text', () => {
    expect(encodeMorse('sos 123')).toBe('... --- ... / .---- ..--- ...--')
    expect(decodeMorse('... --- ... / .---- ..--- ...--')).toBe('SOS 123')
    const text = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ 0123456789'
    expect(decodeMorse(encodeMorse(text))).toBe(text)
  })

  it.each([
    ['.', '.-.-.-'], [',', '--..--'], ['?', '..--..'], ["'", '.----.'], ['/', '-..-.'],
    ['(', '-.--.'], [')', '-.--.-'], [':', '---...'], ['=', '-...-'], ['+', '.-.-.'],
    ['-', '-....-'], ['"', '.-..-.'], ['@', '.--.-.'],
  ])('supports the explicit punctuation %j without treating it as a prosign', (character, code) => {
    expect(encodeMorse(character)).toBe(code)
    expect(decodeMorse(code)).toBe(character)
  })

  it('folds only ASCII case, trims/collapses ASCII whitespace, and distinguishes a literal slash', () => {
    expect(encodeMorse(' \tA\r\nb\v\f / \t')).toBe('.- / -... / -..-.')
    expect(decodeMorse(' \t.-\r\n/\v-...\f/ -..-. \t')).toBe('A B /')
    expect(encodeMorse('')).toBe('')
    expect(encodeMorse(' \t\r\n\v\f')).toBe('')
    expect(decodeMorse('')).toBe('')
    expect(decodeMorse(' \t\r\n\v\f')).toBe('')
  })

  it.each(['\u00e9', '\u00df', '\u017f', '\u00a0', '\uFEFF', '\u{1f34a}', '!', '_', '&', '<script/>'])('rejects unsupported text %j instead of dropping or substituting it', (input) => {
    expect(() => encodeMorse(input)).toThrow('Unsupported Morse character')
  })

  it.each(['\ud800', '\udc00'])('rejects unpaired surrogates in %j', (input) => {
    expect(() => encodeMorse(input)).toThrow('unpaired Unicode surrogate')
  })

  it.each(['/', '/ .', '. /', '. / / .', ' / / '])('rejects invalid word boundaries in %j', (input) => {
    expect(() => decodeMorse(input)).toThrow('must appear between letter codes')
  })

  it.each(['./.', '. /.', './/.', '\u00b7', '\u2013', '.\u00a0.', '......', '...---...', '-.-.-'])('rejects invalid or unsupported Morse tokens in %j', (input) => {
    expect(() => decodeMorse(input)).toThrow(/Morse|International/)
  })

  it('enforces inclusive text, encoded input, and expanded output limits without truncation', () => {
    const encoded = Array(100_000).fill('..--..').join(' ')
    expect(encodeMorse('?'.repeat(100_000))).toBe(encoded)
    expect(encoded.length).toBe(699_999)
    expect(decodeMorse(encoded)).toBe('?'.repeat(100_000))
    expect(() => encodeMorse('?'.repeat(100_001))).toThrow('100,000 text')
    expect(decodeMorse(' '.repeat(700_000))).toBe('')
    expect(() => decodeMorse(' '.repeat(700_001))).toThrow('700,000 input')
    expect(() => decodeMorse(Array(100_001).fill('.').join(' '))).toThrow('100,000 UTF-16')
  })
})
