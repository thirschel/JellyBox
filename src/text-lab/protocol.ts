import type { LocalWorkerRequest, LocalWorkerResponse } from '../workers/useLocalWorker'
import {
  MAX_DIFF_EDITS, MAX_DIFF_OUTPUT_UNITS, MAX_REGEX_CAPTURE_ENTRIES, MAX_REGEX_MATCHES, MAX_REGEX_OUTPUT_UNITS,
} from './model'
import type { TextLabOperation, TextLabResult, TextLabStage } from './model'

export type TextLabWorkerRequest = LocalWorkerRequest<TextLabOperation>
export type TextLabWorkerResponse = LocalWorkerResponse<TextLabResult, TextLabStage> & { tool: 'regex' | 'diff' }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function count(value: unknown, maximum: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= maximum
}

export function isTextLabWorkerResponse(value: unknown): value is TextLabWorkerResponse {
  if (!isRecord(value) || !count(value.id, Number.MAX_SAFE_INTEGER) || value.id === 0
    || (value.tool !== 'regex' && value.tool !== 'diff')) return false
  switch (value.kind) {
    case 'stage':
      return value.tool === 'regex'
        ? value.stage === 'compiling' || value.stage === 'matching' || value.stage === 'exporting'
        : value.stage === 'comparing' || value.stage === 'exporting'
    case 'result': {
      const result = value.result
      if (!isRecord(result) || result.tool !== value.tool || typeof result.text !== 'string') return false
      if (result.tool === 'regex') {
        return result.text.length > 0 && result.text.length <= MAX_REGEX_OUTPUT_UNITS
          && count(result.matchCount, MAX_REGEX_MATCHES) && count(result.captureCount, MAX_REGEX_CAPTURE_ENTRIES)
      }
      return result.text.length <= MAX_DIFF_OUTPUT_UNITS && count(result.hunks, MAX_DIFF_EDITS)
        && count(result.additions, MAX_DIFF_EDITS) && count(result.deletions, MAX_DIFF_EDITS)
        && result.additions + result.deletions <= MAX_DIFF_EDITS
        && (result.hunks === 0 ? result.text === '' && result.additions === 0 && result.deletions === 0
          : result.text.startsWith('--- a/input.txt\n+++ b/input.txt\n') && result.additions + result.deletions > 0)
    }
    case 'error':
      return typeof value.message === 'string' && value.message.length > 0 && value.message.length <= 512
    default:
      return false
  }
}
