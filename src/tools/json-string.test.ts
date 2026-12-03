import { describe, expect, it } from 'vitest'
import { JSON_STRING_LITERAL_LIMIT, JSON_STRING_TEXT_LIMIT, transformJsonString } from './json-string'

describe('JSON string escape/unescape', () => {
  it('encodes a complete quoted literal and decodes JSON escapes without escaping ordinary slashes', () => {
    const text = 'say "hello" / C:\\tools\nline\r\t\b\f\u0000\u001f'
    const literal = String.raw`"say \"hello\" / C:\\tools\nline\r\t\b\f\u0000\u001f"`
    expect(transformJsonString(text, 'encode')).toBe(literal)
    expect(transformJsonString(literal, 'decode')).toBe(text)
    expect(transformJsonString(String.raw`"\/"`, 'decode')).toBe('/')
  })

  it('accepts empty text encoding and an empty JSON string decoding', () => {
    expect(transformJsonString('', 'encode')).toBe('""')
    expect(transformJsonString('""', 'decode')).toBe('')
  })

  it.each([
    'caf\u00e9 \u4e2d\u6587 \u{1f34a} e\u0301',
    '\uFEFFkeep this BOM',
    '\r\nkeep\rline\nendings\n',
    '\u0000\u0001\u001f\u007f\u2028\u2029',
    '  keep surrounding text whitespace  ',
  ])('round-trips Unicode, BOM, whitespace, and control characters', (text) => {
    expect(transformJsonString(transformJsonString(text, 'encode'), 'decode')).toBe(text)
  })

  it('decodes supplementary Unicode escapes and preserves a BOM inside the string', () => {
    expect(transformJsonString(String.raw`"\uD83C\uDF4A"`, 'decode')).toBe('\u{1f34a}')
    expect(transformJsonString('"\ud83c' + String.raw`\uDF4A"`, 'decode')).toBe('\u{1f34a}')
    expect(transformJsonString(String.raw`"\uFEFFtext"`, 'decode')).toBe('\uFEFFtext')
    expect(transformJsonString('\t\r\n "  text  " \n', 'decode')).toBe('  text  ')
  })

  it.each([
    '', ' \t\r\n', 'text', "'text'", '`text`', '"unterminated', '"raw\nnewline"',
    '"raw\u0000control"', String.raw`"\x41"`, String.raw`"\v"`, String.raw`"\0"`,
    String.raw`"\q"`, String.raw`"\u123"`, String.raw`"\uZZZZ"`,
    '"first" "second"', '"text" trailing', '("text")', '"text"; alert(1)',
    '\uFEFF"text"', '\u00a0"text"',
  ])('rejects malformed or non-JSON syntax %j', (text) => {
    expect(() => transformJsonString(text, 'decode')).toThrow('Invalid JSON string literal')
  })

  it.each(['null', 'true', 'false', '42', '9007199254740993', '[]', '["text"]', '{}', '{"text":"value"}'])('rejects a non-string JSON root %s', (text) => {
    expect(() => transformJsonString(text, 'decode')).toThrow('root must be a string')
  })

  it.each(['\ud800', '\udc00', 'left\ud800right', '\udc00\ud800'])('rejects raw and escaped unpaired surrogates in both directions', (text) => {
    expect(() => transformJsonString(text, 'encode')).toThrow('unpaired Unicode surrogate')
    expect(() => transformJsonString(`"${text}"`, 'decode')).toThrow('unpaired Unicode surrogate')
    expect(() => transformJsonString(JSON.stringify(text), 'decode')).toThrow('unpaired Unicode surrogate')
  })

  it.each(['a', '\u{1f34a}'])('applies the inclusive text limit to encoding input and decoded output', (character) => {
    const text = character.repeat(JSON_STRING_TEXT_LIMIT / character.length)
    const literal = `"${text}"`
    expect(transformJsonString(text, 'encode')).toBe(literal)
    expect(transformJsonString(literal, 'decode')).toBe(text)
    expect(() => transformJsonString(text + 'a', 'encode')).toThrow('100,000')
    expect(() => transformJsonString(`"${text}a"`, 'decode')).toThrow('100,000')
  })

  it('counts surrounding JSON whitespace toward the inclusive literal input limit', () => {
    const literal = ' '.repeat(JSON_STRING_LITERAL_LIMIT - 2) + '""'
    expect(transformJsonString(literal, 'decode')).toBe('')
    expect(() => transformJsonString(literal + ' ', 'decode')).toThrow('500,000')
  })

  it.each([
    ['\u0000', 1], ['"', 3], ['\\', 3], ['\n', 3],
  ] as const)('counts %j expansion and both quotes toward the inclusive literal output limit', (character, count) => {
    const text = '\u0000'.repeat((JSON_STRING_LITERAL_LIMIT - 2) / 6 - 1) + character.repeat(count)
    const literal = transformJsonString(text, 'encode')
    expect(literal.length).toBe(JSON_STRING_LITERAL_LIMIT)
    expect(JSON.parse(literal)).toBe(text)
    expect(transformJsonString(literal, 'decode')).toBe(text)
    expect(() => transformJsonString(text + 'a', 'encode')).toThrow('500,000')
  })
})
