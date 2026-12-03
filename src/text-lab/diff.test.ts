import { applyPatch } from 'diff'
import { describe, expect, it, vi } from 'vitest'
import { compareLines } from './diff'
import { MAX_DIFF_EDITS, MAX_DIFF_INPUT_UNITS, MAX_DIFF_LINES } from './model'

const normalize = (value: string) => value.replace(/\r\n?/g, '\n')
const run = (before: string, after: string) => compareLines({ tool: 'diff', before, after })

describe('bounded standard unified patches', () => {
  it.each([
    ['', ''],
    ['same', 'same'],
    ['same\n', 'same\r\n'],
    ['a\rb\r', 'a\nb\n'],
  ])('reports no differences after documented LF normalization', (before, after) => {
    expect(run(before, after)).toEqual({ tool: 'diff', text: '', hunks: 0, additions: 0, deletions: 0 })
  })

  it.each([
    ['', 'new\n'],
    ['old\n', ''],
    ['', '\n'],
    ['\n', ''],
    ['old', 'new'],
    ['a', 'a\n'],
    ['a\n', 'a'],
    ['a\nlast', 'b\nlast'],
    ['\n\n', '\n \n\n'],
    [' a\t\nkeep \n', 'a\t \nkeep \n'],
    ['\ufeffcaf\u00e9\n\u{1f642}\n', '\ufeffcafe\u0301\n\u{1f642}!'],
    ['old\r\nkeep\r\n', 'new\rkeep\r'],
    ['-not a header\n+++not a path', '+not a header\n---not a path'],
    ['\u0000\n', 'x\u0000\n'],
  ])('round-trips complete text including Unicode, blank lines, whitespace and final newlines', (before, after) => {
    const result = run(before, after)
    expect(result.text).toMatch(/^--- a\/input\.txt\n\+\+\+ b\/input\.txt\n@@ /)
    expect(result.text.endsWith('\n')).toBe(true)
    expect(applyPatch(normalize(before), result.text)).toBe(normalize(after))
  })

  it('writes missing-final-newline markers for both changed sides and preserves EOF-only changes', () => {
    expect(run('old', 'new').text.match(/\\ No newline at end of file/g)).toHaveLength(2)
    expect(run('a', 'a\n')).toMatchObject({ additions: 1, deletions: 1 })
    expect(run('a', 'a\n').text).toContain('-a\n\\ No newline at end of file\n+a\n')
    expect(run('a\n', 'a').text).toContain('-a\n+a\n\\ No newline at end of file\n')
  })

  it('uses three context lines and combines/splits hunks without dropping unchanged lines', () => {
    const before = Array.from({ length: 30 }, (_, i) => `line ${i}\n`).join('')
    const after = before.replace('line 5\n', 'changed 5\n').replace('line 25\n', 'changed 25\n')
    const result = run(before, after)
    expect(result).toMatchObject({ hunks: 2, additions: 2, deletions: 2 })
    expect(result.text).toContain('@@ -3,7 +3,7 @@')
    expect(applyPatch(before, result.text)).toBe(after)
  })

  it('accepts inclusive input/line limits and rejects a single extra unit/line', () => {
    const text = 'x'.repeat(MAX_DIFF_INPUT_UNITS)
    expect(run(text, text).hunks).toBe(0)
    expect(() => run(`${text}x`, '')).toThrow('200,000')
    expect(() => run('', `${text}x`)).toThrow('200,000')
    expect(run('\n'.repeat(MAX_DIFF_LINES), '\n'.repeat(MAX_DIFF_LINES)).hunks).toBe(0)
    expect(() => run('\n'.repeat(MAX_DIFF_LINES + 1), '')).toThrow('Before text exceeds 10,000')
    expect(() => run('', '\n'.repeat(MAX_DIFF_LINES + 1))).toThrow('After text exceeds 10,000')
    expect(() => run('\n'.repeat(MAX_DIFF_LINES) + 'last', '')).toThrow('10,000')
  })

  it('enforces the library edit-distance bound without returning a partial patch', () => {
    const after = 'x\n'.repeat(MAX_DIFF_EDITS)
    expect(run('', after)).toMatchObject({ additions: MAX_DIFF_EDITS, deletions: 0 })
    expect(() => run('', `${after}x\n`)).toThrow('2,000 inserted/deleted')
    expect(() => run('x\n'.repeat(1001), 'y\n'.repeat(1000))).toThrow('no partial patch')
  })

  it('uses the intrinsic algorithm timeout in addition to the worker deadline', () => {
    vi.spyOn(Date, 'now').mockReturnValueOnce(0).mockReturnValue(2001)
    expect(() => run('before\n', 'after\n')).toThrow('2-second algorithm budget')
  })

  it.each(['\ud800', '\udfff', 'x\ud800y', '\ud800\n'])('rejects ill-formed UTF-16 instead of changing exported text', (text) => {
    expect(() => run(text, '')).toThrow('unpaired UTF-16 surrogate')
    expect(() => run('', text)).toThrow('unpaired UTF-16 surrogate')
  })
})
