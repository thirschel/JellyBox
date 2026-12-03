export const MAX_REGEX_PATTERN_UNITS = 2_000
export const MAX_REGEX_INPUT_UNITS = 100_000
export const MAX_REGEX_MATCHES = 1_000
export const MAX_REGEX_CAPTURES = 100
export const MAX_REGEX_CAPTURE_ENTRIES = 10_000
export const MAX_REGEX_OUTPUT_UNITS = 500_000
export const REGEX_FLAGS = 'gimsuy'

export const MAX_DIFF_INPUT_UNITS = 200_000
export const MAX_DIFF_LINES = 10_000
export const MAX_DIFF_EDITS = 2_000
export const DIFF_ALGORITHM_TIMEOUT_MS = 2_000
export const MAX_DIFF_OUTPUT_UNITS = 1_000_000

export type TextLabOperation =
  | { tool: 'regex'; pattern: string; flags: string; input: string }
  | { tool: 'diff'; before: string; after: string }

export type TextLabResult =
  | { tool: 'regex'; text: string; matchCount: number; captureCount: number }
  | { tool: 'diff'; text: string; hunks: number; additions: number; deletions: number }

export type TextLabStage = 'compiling' | 'matching' | 'comparing' | 'exporting'

export function validateTextLabOperation(operation: TextLabOperation): void {
  if (operation.tool === 'regex') {
    if (typeof operation.pattern !== 'string' || operation.pattern.length > MAX_REGEX_PATTERN_UNITS) {
      throw new Error('The pattern accepts at most 2,000 UTF-16 code units. Use a smaller pattern; nothing was run.')
    }
    if (typeof operation.input !== 'string' || operation.input.length > MAX_REGEX_INPUT_UNITS) {
      throw new Error('Regex test text accepts at most 100,000 UTF-16 code units. Use a smaller input; nothing was run.')
    }
    if (typeof operation.flags !== 'string' || operation.flags.length > REGEX_FLAGS.length
      || [...operation.flags].some((flag) => !REGEX_FLAGS.includes(flag))) {
      throw new Error('Supported flags are g, i, m, s, u, and y only. Enter flag letters without spaces or / delimiters.')
    }
    if (new Set(operation.flags).size !== operation.flags.length) {
      throw new Error('Each regex flag may appear only once. Remove duplicate flag letters.')
    }
  } else if (operation.tool === 'diff') {
    if (typeof operation.before !== 'string' || typeof operation.after !== 'string'
      || operation.before.length > MAX_DIFF_INPUT_UNITS || operation.after.length > MAX_DIFF_INPUT_UNITS) {
      throw new Error('Line diff accepts at most 200,000 UTF-16 code units per side. Use smaller inputs; no partial patch was returned.')
    }
  } else {
    throw new Error('Choose the regex tester or line diff workspace, then try again.')
  }
}
