import {
  MAX_REGEX_CAPTURES, MAX_REGEX_CAPTURE_ENTRIES, MAX_REGEX_MATCHES, MAX_REGEX_OUTPUT_UNITS,
  validateTextLabOperation,
} from './model'
import type { TextLabOperation, TextLabResult, TextLabStage } from './model'

class RegexJson {
  private readonly parts: string[] = []
  private units = 0

  private check(extra: number) {
    if (this.units + extra > MAX_REGEX_OUTPUT_UNITS) {
      throw new Error('The complete regex JSON exceeds 500,000 UTF-16 code units. Use fewer captures or a smaller input; no partial result was returned.')
    }
  }

  append(text: string) {
    this.check(text.length)
    this.units += text.length
    this.parts.push(text)
  }

  string(value: string) {
    let units = 2
    for (let i = 0; i < value.length; i++) {
      const code = value.charCodeAt(i)
      if (code === 34 || code === 92 || code === 8 || code === 9 || code === 10 || code === 12 || code === 13) units += 2
      else if (code < 32
        || (code >= 0xd800 && code <= 0xdbff && !(value.charCodeAt(i + 1) >= 0xdc00 && value.charCodeAt(i + 1) <= 0xdfff))
        || (code >= 0xdc00 && code <= 0xdfff && !(value.charCodeAt(i - 1) >= 0xd800 && value.charCodeAt(i - 1) <= 0xdbff))) units += 6
      else units += 1
      this.check(units)
    }
    this.check(units)
    this.append(JSON.stringify(value))
  }

  capture(value: string | undefined, span: [number, number] | undefined) {
    if (value === undefined && span === undefined) {
      this.append('null')
      return
    }
    if (value === undefined || span === undefined) throw new Error('The browser did not return capture positions. Use a current browser with RegExp match indices.')
    this.append(`{ "index": ${span[0]}, "length": ${span[1] - span[0]}, "value": `)
    this.string(value)
    this.append(' }')
  }

  finish() {
    return this.parts.join('')
  }
}

function advanceIndex(input: string, index: number, unicode: boolean): number {
  const first = input.charCodeAt(index)
  const second = input.charCodeAt(index + 1)
  return index + (unicode && first >= 0xd800 && first <= 0xdbff && second >= 0xdc00 && second <= 0xdfff ? 2 : 1)
}

export function testRegex(
  operation: Extract<TextLabOperation, { tool: 'regex' }>,
  onStage: (stage: TextLabStage) => void = () => {},
): Extract<TextLabResult, { tool: 'regex' }> {
  validateTextLabOperation(operation)
  onStage('compiling')
  if (!('hasIndices' in RegExp.prototype)) throw new Error('Regex captures need RegExp match indices. Use a current browser; there is no main-thread fallback.')
  let expression: RegExp
  try {
    expression = new RegExp(operation.pattern, `${operation.flags}d`)
  } catch (failure) {
    if (!(failure instanceof SyntaxError)) throw failure
    throw new Error('Invalid ECMAScript pattern. Check brackets, parentheses, escapes, and browser-supported syntax. Enter the pattern without / delimiters.')
  }
  const output = new RegexJson()
  output.append('{\n  "engine": "ECMAScript RegExp",\n  "flags": ')
  output.string(expression.flags.replace('d', ''))
  output.append(',\n  "positions": "UTF-16 code units; zero-based",\n  "matches": [')
  let matchCount = 0
  let captureCount = 0
  onStage('matching')
  while (true) {
    const match = expression.exec(operation.input)
    if (match === null) break
    if (matchCount >= MAX_REGEX_MATCHES) throw new Error('The pattern produces more than 1,000 matches. Narrow the pattern or input; no partial result or truncated count was returned.')
    if (match.length - 1 > MAX_REGEX_CAPTURES) throw new Error('Each match supports at most 100 numbered captures. Use fewer capturing groups; no partial result was returned.')
    const indices = match.indices
    if (!indices) throw new Error('The browser did not return match positions. Use a current browser with RegExp match indices.')
    const names = Object.keys(match.groups ?? {})
    captureCount += match.length - 1 + names.length
    if (captureCount > MAX_REGEX_CAPTURE_ENTRIES) throw new Error('The result exceeds 10,000 capture entries, counting numbered and named groups separately. Use fewer groups or matches; no partial result was returned.')
    output.append(`${matchCount ? ',' : ''}\n    { "index": ${match.index}, "length": ${match[0].length}, "value": `)
    output.string(match[0])
    output.append(', "captures": [')
    for (let i = 1; i < match.length; i++) {
      if (i > 1) output.append(', ')
      output.capture(match[i], indices[i])
    }
    output.append('], "groups": ')
    if (names.length === 0) output.append('null')
    else {
      output.append('{ ')
      for (let i = 0; i < names.length; i++) {
        const name = names[i]!
        if (i > 0) output.append(', ')
        output.string(name)
        output.append(': ')
        output.capture(match.groups?.[name], indices.groups?.[name])
      }
      output.append(' }')
    }
    output.append(' }')
    matchCount += 1
    if (!expression.global && !expression.sticky) break
    if (match[0].length === 0) {
      if (expression.lastIndex >= operation.input.length) break
      expression.lastIndex = advanceIndex(operation.input, expression.lastIndex, expression.unicode)
    }
  }
  onStage('exporting')
  output.append(`\n  ],\n  "matchCount": ${matchCount}\n}\n`)
  return { tool: 'regex', text: output.finish(), matchCount, captureCount }
}
