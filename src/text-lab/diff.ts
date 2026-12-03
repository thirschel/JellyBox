import { FILE_HEADERS_ONLY, formatPatch, structuredPatch } from 'diff'
import {
  DIFF_ALGORITHM_TIMEOUT_MS, MAX_DIFF_EDITS, MAX_DIFF_LINES, MAX_DIFF_OUTPUT_UNITS,
  validateTextLabOperation,
} from './model'
import type { TextLabOperation, TextLabResult, TextLabStage } from './model'

function normalizedText(text: string, side: string): string {
  const normalized = text.replace(/\r\n?/g, '\n')
  let lines = normalized.length > 0 && !normalized.endsWith('\n') ? 1 : 0
  for (let i = 0; i < normalized.length; i++) {
    const code = normalized.charCodeAt(i)
    if (code === 10) lines += 1
    if (lines > MAX_DIFF_LINES) throw new Error(`${side} exceeds 10,000 lines. Use a smaller input; no partial patch was returned.`)
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = normalized.charCodeAt(++i)
      if (next >= 0xdc00 && next <= 0xdfff) continue
      throw new Error(`${side} contains an unpaired UTF-16 surrogate. Use well-formed Unicode text so the UTF-8 patch can preserve every character.`)
    }
    if (code >= 0xdc00 && code <= 0xdfff) throw new Error(`${side} contains an unpaired UTF-16 surrogate. Use well-formed Unicode text so the UTF-8 patch can preserve every character.`)
  }
  return normalized
}

export function compareLines(
  operation: Extract<TextLabOperation, { tool: 'diff' }>,
  onStage: (stage: TextLabStage) => void = () => {},
): Extract<TextLabResult, { tool: 'diff' }> {
  validateTextLabOperation(operation)
  onStage('comparing')
  const before = normalizedText(operation.before, 'Before text')
  const after = normalizedText(operation.after, 'After text')
  const patch = structuredPatch('a/input.txt', 'b/input.txt', before, after, undefined, undefined, {
    context: 3,
    ignoreWhitespace: false,
    stripTrailingCr: false,
    maxEditLength: MAX_DIFF_EDITS,
    timeout: DIFF_ALGORITHM_TIMEOUT_MS,
  })
  if (!patch) throw new Error('Line comparison exceeded 2,000 inserted/deleted lines or its 2-second algorithm budget. Try smaller or more similar inputs; no partial patch was returned.')
  let additions = 0
  let deletions = 0
  let outputUnits = 32
  for (const hunk of patch.hunks) {
    outputUnits += 64
    for (const line of hunk.lines) {
      outputUnits += line.length + 1
      if (outputUnits > MAX_DIFF_OUTPUT_UNITS) throw new Error('The complete unified patch exceeds 1,000,000 UTF-16 code units. Use smaller inputs; no partial patch was returned.')
      if (line.startsWith('+')) additions += 1
      if (line.startsWith('-')) deletions += 1
    }
  }
  onStage('exporting')
  const text = patch.hunks.length ? formatPatch(patch, FILE_HEADERS_ONLY) : ''
  if (text.length > MAX_DIFF_OUTPUT_UNITS) throw new Error('The complete unified patch exceeds 1,000,000 UTF-16 code units. Use smaller inputs; no partial patch was returned.')
  return { tool: 'diff', text, hunks: patch.hunks.length, additions, deletions }
}
