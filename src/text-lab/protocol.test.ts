import { describe, expect, it } from 'vitest'
import { compareLines } from './diff'
import { MAX_DIFF_EDITS, MAX_DIFF_OUTPUT_UNITS, MAX_REGEX_OUTPUT_UNITS } from './model'
import { isTextLabWorkerResponse } from './protocol'
import { testRegex } from './regex'

const regexResult = () => testRegex({ tool: 'regex', pattern: 'a', input: 'a', flags: 'g' })
const diffResult = () => compareLines({ tool: 'diff', before: 'a\n', after: 'b\n' })

describe('typed bounded text worker envelopes', () => {
  it('accepts real regex/diff results and the tool-specific stages', () => {
    expect(isTextLabWorkerResponse({ id: 1, tool: 'regex', kind: 'result', result: regexResult() })).toBe(true)
    expect(isTextLabWorkerResponse({ id: 2, tool: 'diff', kind: 'result', result: diffResult() })).toBe(true)
    expect(isTextLabWorkerResponse({ id: 2, tool: 'diff', kind: 'result', result: { tool: 'diff', text: '', hunks: 0, additions: 0, deletions: 0 } })).toBe(true)
    expect(isTextLabWorkerResponse({ id: 1, tool: 'regex', kind: 'stage', stage: 'matching' })).toBe(true)
    expect(isTextLabWorkerResponse({ id: 1, tool: 'diff', kind: 'stage', stage: 'comparing' })).toBe(true)
    expect(isTextLabWorkerResponse({ id: 1, tool: 'diff', kind: 'error', message: 'A visible failure.' })).toBe(true)
  })

  it.each([null, {}, { id: 0 }, { id: NaN }, { id: 1, tool: 'unknown' }])('rejects malformed envelopes', (value) => {
    expect(isTextLabWorkerResponse(value)).toBe(false)
  })

  it('rejects mixed tools/stages, oversized results, unsafe counters and invalid no-change contracts', () => {
    const envelope = { id: 1, tool: 'regex', kind: 'result' }
    expect(isTextLabWorkerResponse({ ...envelope, result: diffResult() })).toBe(false)
    expect(isTextLabWorkerResponse({ ...envelope, result: { ...regexResult(), text: 'x'.repeat(MAX_REGEX_OUTPUT_UNITS + 1) } })).toBe(false)
    expect(isTextLabWorkerResponse({ ...envelope, result: { ...regexResult(), matchCount: 1001 } })).toBe(false)
    expect(isTextLabWorkerResponse({ ...envelope, result: { ...regexResult(), captureCount: 10001 } })).toBe(false)
    expect(isTextLabWorkerResponse({ ...envelope, kind: 'stage', stage: 'comparing' })).toBe(false)
    expect(isTextLabWorkerResponse({ id: 1, tool: 'diff', kind: 'stage', stage: 'matching' })).toBe(false)
    const diffEnvelope = { ...envelope, tool: 'diff' }
    expect(isTextLabWorkerResponse({ ...diffEnvelope, result: { ...diffResult(), text: 'x'.repeat(MAX_DIFF_OUTPUT_UNITS + 1) } })).toBe(false)
    expect(isTextLabWorkerResponse({ ...diffEnvelope, result: { ...diffResult(), additions: MAX_DIFF_EDITS, deletions: 1 } })).toBe(false)
    expect(isTextLabWorkerResponse({ ...diffEnvelope, result: { ...diffResult(), hunks: 0 } })).toBe(false)
    expect(isTextLabWorkerResponse({ ...diffEnvelope, result: { ...diffResult(), additions: -1 } })).toBe(false)
    expect(isTextLabWorkerResponse({ ...diffEnvelope, result: { ...diffResult(), text: 'unsafe paths' } })).toBe(false)
    expect(isTextLabWorkerResponse({ id: 1, tool: 'diff', kind: 'error', message: '' })).toBe(false)
    expect(isTextLabWorkerResponse({ id: 1, tool: 'diff', kind: 'error', message: 'x'.repeat(513) })).toBe(false)
  })
})
