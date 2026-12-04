import { assertWellFormed } from './text'

export const WHITESPACE_INPUT_LIMIT = 20_000
export const WHITESPACE_LINE_LIMIT = 1_000
export const WHITESPACE_RUN_LIMIT = 2_000

export type WhitespaceRun = { kind: 'text'; text: string }
  | { kind: 'space' | 'tab'; count: number; trailing: boolean }

export interface WhitespaceLine {
  runs: WhitespaceRun[]
  ending: 'LF' | 'none'
}

export interface WhitespaceInspection {
  source: string
  lines: WhitespaceLine[]
  spaces: number
  tabs: number
  trailing: number
  finalNewline: boolean
}

export function inspectWhitespace(input: string): WhitespaceInspection {
  if (input.length > WHITESPACE_INPUT_LIMIT) {
    throw new Error('Whitespace visualization accepts at most 20,000 input UTF-16 code units. Use less text; no partial view is returned.')
  }
  assertWellFormed(input)
  // Match textarea intake even for a programmatically supplied string.
  const source = input.replace(/\r\n?/g, '\n')
  const finalNewline = source.endsWith('\n')
  const rawLines = source ? source.split('\n') : []
  if (finalNewline) rawLines.pop()
  if (rawLines.length > WHITESPACE_LINE_LIMIT) {
    throw new Error('Whitespace visualization accepts at most 1,000 LF-delimited lines. A final LF does not add a line. Use fewer lines; no partial view is returned.')
  }

  let spaces = 0
  let tabs = 0
  let trailing = 0
  let runCount = 0
  const lines = rawLines.map((line, index): WhitespaceLine => {
    const runs: WhitespaceRun[] = []
    const trailingStart = line.length - (line.match(/[ \t]+$/)?.[0].length ?? 0)
    for (const match of line.matchAll(/ +|\t+|[^ \t]+/g)) {
      if (++runCount > WHITESPACE_RUN_LIMIT) {
        throw new Error('Whitespace visualization accepts at most 2,000 text/space/tab runs across all lines. Use less alternating text; no partial view is returned.')
      }
      const text = match[0]
      if (text[0] !== ' ' && text[0] !== '\t') {
        runs.push({ kind: 'text', text })
      } else {
        const isTrailing = match.index >= trailingStart
        const kind = text[0] === ' ' ? 'space' : 'tab'
        if (kind === 'space') spaces += text.length
        else tabs += text.length
        if (isTrailing) trailing += text.length
        runs.push({ kind, count: text.length, trailing: isTrailing })
      }
    }
    return { runs, ending: index < rawLines.length - 1 || finalNewline ? 'LF' : 'none' }
  })

  return { source, lines, spaces, tabs, trailing, finalNewline }
}
