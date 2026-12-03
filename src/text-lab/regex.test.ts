import { describe, expect, it, vi } from 'vitest'
import {
  MAX_REGEX_CAPTURE_ENTRIES, MAX_REGEX_INPUT_UNITS, MAX_REGEX_MATCHES, MAX_REGEX_OUTPUT_UNITS,
  MAX_REGEX_PATTERN_UNITS, validateTextLabOperation,
} from './model'
import { testRegex } from './regex'

function run(pattern: string, input = '', flags = '') {
  return testRegex({ tool: 'regex', pattern, input, flags })
}

function matches(pattern: string, input = '', flags = '') {
  return JSON.parse(run(pattern, input, flags).text).matches
}

describe('bounded ECMAScript regex results', () => {
  it('reports exact numbered/named positions, unmatched nulls and UTF-16 lengths', () => {
    const result = run('(?<face>\\u{1f642})(a)?(b*)', 'x\u{1f642}', 'u')
    expect(result.matchCount).toBe(1)
    expect(result.captureCount).toBe(4)
    expect(JSON.parse(result.text)).toEqual({
      engine: 'ECMAScript RegExp',
      flags: 'u',
      positions: 'UTF-16 code units; zero-based',
      matches: [{
        index: 1, length: 2, value: '\u{1f642}',
        captures: [{ index: 1, length: 2, value: '\u{1f642}' }, null, { index: 3, length: 0, value: '' }],
        groups: { face: { index: 1, length: 2, value: '\u{1f642}' } },
      }],
      matchCount: 1,
    })
  })

  it('uses the capture indices, including captures outside a zero-width match', () => {
    expect(matches('(?<=(a))(?=(b))', 'ab')).toEqual([{
      index: 1, length: 0, value: '',
      captures: [{ index: 0, length: 1, value: 'a' }, { index: 1, length: 1, value: 'b' }],
      groups: null,
    }])
    const groups = matches('(?<__proto__>x)', 'x')[0].groups
    expect(Object.hasOwn(groups, '__proto__')).toBe(true)
    expect(groups['__proto__'].value).toBe('x')
  })

  it('returns a complete, exportable no-match result and treats slashes as literal pattern characters', () => {
    expect(JSON.parse(run('z', 'abc', 'g').text)).toMatchObject({ matches: [], matchCount: 0 })
    expect(matches('/a/', '/a/ a')[0].value).toBe('/a/')
    expect(matches('', '')).toEqual([{ index: 0, length: 0, value: '', captures: [], groups: null }])
  })

  it.each([
    ['', [0]],
    ['g', [0, 2]],
    ['y', [0]],
    ['gy', [0]],
  ])('defines first/global/sticky behavior for flags %s', (flags, expected) => {
    expect(matches('a', 'a a', flags).map((match: { index: number }) => match.index)).toEqual(expected)
  })

  it.each([
    ['g', [0, 1, 2]],
    ['gu', [0, 2]],
    ['y', [0, 1, 2]],
    ['uy', [0, 2]],
    ['guy', [0, 2]],
  ])('advances zero-width matches without looping or splitting a Unicode code point with %s', (flags, expected) => {
    expect(matches('(?:)', '\u{1f642}', flags).map((match: { index: number }) => match.index)).toEqual(expected)
  })

  it('supports case, multiline, dotAll and Unicode syntax without changing the source text', () => {
    expect(matches('^a.+b$', 'A\nB', 'ims')[0].value).toBe('A\nB')
    expect(matches('\\p{Letter}+', ' caf\u00e9 ', 'u')[0]).toMatchObject({ index: 1, length: 4, value: 'caf\u00e9' })
    expect(matches('x', ' x', 'y')).toEqual([])
  })

  it.each(['[', '(', '\\', '(?<bad-name>x)'])('rejects invalid pattern syntax %s', (pattern) => {
    expect(() => run(pattern)).toThrow('Invalid ECMAScript pattern')
  })

  it.each(['d', 'v', 'G', 'g ', '/g/', 'z'])('rejects unsupported or malformed flags %s', (flags) => {
    expect(() => run('', '', flags)).toThrow('Supported flags')
  })

  it('rejects duplicate flags with specific guidance and never compiles rejected input', () => {
    const compile = vi.spyOn(globalThis, 'RegExp')
    expect(() => run('a', '', 'gg')).toThrow('only once')
    expect(compile).not.toHaveBeenCalled()
  })

  it('accepts inclusive source bounds and rejects one extra UTF-16 unit before compilation', () => {
    expect(run('x'.repeat(MAX_REGEX_PATTERN_UNITS), '')).toMatchObject({ matchCount: 0 })
    expect(run('^x', 'x'.repeat(MAX_REGEX_INPUT_UNITS))).toMatchObject({ matchCount: 1 })
    expect(() => run('x'.repeat(MAX_REGEX_PATTERN_UNITS + 1))).toThrow('2,000')
    expect(() => run('x', 'x'.repeat(MAX_REGEX_INPUT_UNITS + 1))).toThrow('100,000')
    expect(() => validateTextLabOperation({ tool: 'regex', pattern: '', input: '', flags: 'g'.repeat(7) })).toThrow('Supported flags')
  })

  it('accepts exactly 1,000 matches and rejects extra matches instead of claiming a truncated total', () => {
    expect(run('x', 'x'.repeat(MAX_REGEX_MATCHES), 'g').matchCount).toBe(MAX_REGEX_MATCHES)
    expect(() => run('x', 'x'.repeat(MAX_REGEX_MATCHES + 1), 'g')).toThrow('more than 1,000')
    expect(run('(?:)', 'x'.repeat(MAX_REGEX_MATCHES - 1), 'g').matchCount).toBe(MAX_REGEX_MATCHES)
    expect(() => run('(?:)', 'x'.repeat(MAX_REGEX_MATCHES), 'g')).toThrow('truncated count')
  })

  it('bounds individual captures and aggregate representation, counting named duplicates', () => {
    expect(run('()'.repeat(100)).captureCount).toBe(100)
    expect(() => run('()'.repeat(101))).toThrow('100 numbered captures')
    const pattern = '(a)'.repeat(100)
    const accepted = run(pattern, 'a'.repeat(10_000), 'g')
    expect(accepted.captureCount).toBe(MAX_REGEX_CAPTURE_ENTRIES)
    expect(() => run(pattern, 'a'.repeat(10_100), 'g')).toThrow('10,000 capture entries')
    const named = '(?<n>a)' + '(a)'.repeat(99)
    expect(() => run(named, 'a'.repeat(10_000), 'g')).toThrow('10,000 capture entries')
  })

  it('checks repeated capture and JSON escape expansion while building the result', () => {
    const input = 'x'.repeat(MAX_REGEX_INPUT_UNITS)
    expect(run('(?=(x+))(?=(x+))(?=(x+))x+', input).text.length).toBeLessThan(MAX_REGEX_OUTPUT_UNITS)
    expect(() => run('(?=(x+))(?=(x+))(?=(x+))(?=(x+))x+', input)).toThrow('500,000')
    const stringify = vi.spyOn(JSON, 'stringify')
    expect(() => run('.*', '\u0000'.repeat(MAX_REGEX_INPUT_UNITS), 's')).toThrow('500,000')
    expect(stringify.mock.calls.every(([value]) => typeof value !== 'string' || value.length < MAX_REGEX_INPUT_UNITS)).toBe(true)
  })

  it('accepts exactly 500,000 escaped output units and rejects the next unit', () => {
    const overhead = run('.*', '', 's').text.length + 4
    const remaining = MAX_REGEX_OUTPUT_UNITS - overhead
    const input = '\u0000'.repeat(Math.floor(remaining / 6)) + 'a'.repeat(remaining % 6)
    expect(run('.*', input, 's').text.length).toBe(MAX_REGEX_OUTPUT_UNITS)
    expect(() => run('.*', `${input}a`, 's')).toThrow('500,000')
  })

  it('escapes controls, quotes, lone surrogates and captured HTML as JSON data', () => {
    const input = '<img src=x onerror=alert(1)>\u0000\n"\\\ud800\u{1f642}'
    expect(JSON.parse(run('.*', input, 's').text).matches[0].value).toBe(input)
  })
})
