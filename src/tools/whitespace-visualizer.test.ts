import { describe, expect, it } from 'vitest'
import { inspectWhitespace, WHITESPACE_INPUT_LIMIT, WHITESPACE_LINE_LIMIT, WHITESPACE_RUN_LIMIT } from './whitespace-visualizer'

describe('whitespace inspection', () => {
  it('separates literal marker spellings from space/tab runs and marks only trailing SP/TAB', () => {
    const source = '[SP][TAB]LF EOF  \tword\t \n\t \n\nlast\t'
    const result = inspectWhitespace(source)
    expect(result.source).toBe(source)
    expect(result.lines).toEqual([
      { runs: [
        { kind: 'text', text: '[SP][TAB]LF' }, { kind: 'space', count: 1, trailing: false },
        { kind: 'text', text: 'EOF' }, { kind: 'space', count: 2, trailing: false },
        { kind: 'tab', count: 1, trailing: false }, { kind: 'text', text: 'word' },
        { kind: 'tab', count: 1, trailing: true }, { kind: 'space', count: 1, trailing: true },
      ], ending: 'LF' },
      { runs: [{ kind: 'tab', count: 1, trailing: true }, { kind: 'space', count: 1, trailing: true }], ending: 'LF' },
      { runs: [], ending: 'LF' },
      { runs: [{ kind: 'text', text: 'last' }, { kind: 'tab', count: 1, trailing: true }], ending: 'none' },
    ])
    expect({ spaces: result.spaces, tabs: result.tabs, trailing: result.trailing, finalNewline: result.finalNewline })
      .toEqual({ spaces: 5, tabs: 4, trailing: 5, finalNewline: false })
  })

  it.each([
    ['', 0, false],
    ['\n', 1, true],
    ['\n\n', 2, true],
    [' \t', 1, false],
    [' \t\n', 1, true],
    ['a\n\nb\n', 3, true],
    ['a\n\nb', 3, false],
  ])('represents empty/blank/whitespace-only/final-newline input %j without a phantom final row', (source, lines, finalNewline) => {
    const result = inspectWhitespace(source)
    expect(result.lines).toHaveLength(lines)
    expect(result.finalNewline).toBe(finalNewline)
    const reconstructed = result.lines.map((line) => line.runs.map((run) => run.kind === 'text' ? run.text : (run.kind === 'space' ? ' ' : '\t').repeat(run.count)).join('') + (line.ending === 'LF' ? '\n' : '')).join('')
    expect(reconstructed).toBe(source)
  })

  it('normalizes mixed CR/CRLF/LF like textarea intake without claiming original endings', () => {
    const result = inspectWhitespace('a\r\nb\rc\n\r\n\r')
    expect(result.source).toBe('a\nb\nc\n\n\n')
    expect(result.lines).toHaveLength(5)
    expect(result.lines.every((line) => line.ending === 'LF')).toBe(true)
    expect(result.finalNewline).toBe(true)
  })

  it('preserves Unicode spelling, BOM, markup, and whitespace outside the three annotated characters', () => {
    const source = '\ufeff<svg/onload=alert(1)>e\u0301\u{1f34a}\u00a0\u2003\u2028\u2029\u0085\u000b\u000c\u200d'
    const result = inspectWhitespace(source)
    expect(result.source).toBe(source)
    expect(result.lines).toEqual([{ runs: [{ kind: 'text', text: source }], ending: 'none' }])
    expect(result.spaces + result.tabs + result.trailing).toBe(0)
  })

  it.each(['\ud800', '\udfff', 'a\ud800\n'])('rejects unpaired surrogates %j instead of changing UTF-8 output', (source) => {
    expect(() => inspectWhitespace(source)).toThrow('unpaired Unicode surrogate')
  })

  it('accepts exact source length, including one large whitespace run, and rejects the first excess unit', () => {
    for (const source of ['x'.repeat(WHITESPACE_INPUT_LIMIT), ' '.repeat(WHITESPACE_INPUT_LIMIT), '\u{1f34a}'.repeat(WHITESPACE_INPUT_LIMIT / 2)]) {
      expect(inspectWhitespace(source).source).toBe(source)
      expect(() => inspectWhitespace(source + 'x')).toThrow('20,000 input UTF-16 code units')
    }
    expect(() => inspectWhitespace('\r\n'.repeat(WHITESPACE_INPUT_LIMIT / 2) + '\r')).toThrow('20,000 input UTF-16 code units')
  })

  it('accepts exactly 1,000 terminated or unterminated lines and rejects the first extra blank line', () => {
    const terminated = 'a\n'.repeat(WHITESPACE_LINE_LIMIT)
    expect(inspectWhitespace(terminated).lines).toHaveLength(WHITESPACE_LINE_LIMIT)
    expect(inspectWhitespace(terminated.slice(0, -1)).lines).toHaveLength(WHITESPACE_LINE_LIMIT)
    expect(() => inspectWhitespace(terminated + '\n')).toThrow('1,000 LF-delimited lines')
    expect(() => inspectWhitespace(terminated + 'a')).toThrow('1,000 LF-delimited lines')
  })

  it('bounds actual render runs across lines, including alternating whitespace, without partial results', () => {
    for (const source of ['x '.repeat(WHITESPACE_RUN_LIMIT / 2), ' \t'.repeat(WHITESPACE_RUN_LIMIT / 2), 'x \n'.repeat(WHITESPACE_LINE_LIMIT)]) {
      expect(inspectWhitespace(source).lines.reduce((count, line) => count + line.runs.length, 0)).toBe(WHITESPACE_RUN_LIMIT)
      expect(() => inspectWhitespace(source.endsWith('\n') ? source.slice(0, -1) + '\t\n' : source + 'x')).toThrow('2,000 text/space/tab runs')
    }
  })
})
