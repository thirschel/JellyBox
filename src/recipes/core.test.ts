import { describe, expect, it } from 'vitest'
import { runRecipe } from './core'
import type { RecipeStep } from './model'
import { isRecipeWorkerResponse, validateRecipeRun } from './protocol'
import type { RecipeProgress } from './protocol'

describe('recipe execution', () => {
  it('passes text through repeated operations with independent options in order', async () => {
    const steps: RecipeStep[] = [
      { operation: 'json-format', indent: '4' },
      { operation: 'base64-encode', variant: 'url' },
      { operation: 'base64-decode', variant: 'url' },
      { operation: 'json-format', indent: 'tab' },
    ]
    await expect(runRecipe({ tool: 'recipe', input: '{"value":9007199254740993,"text":"\uD83C\uDF4A"}', steps, debug: false }))
      .resolves.toBe('{\n\t"value": 9007199254740993,\n\t"text": "\uD83C\uDF4A"\n}')
  })

  it('stops at the failing step without starting later operations', async () => {
    const visited: number[] = []
    const outputs: RecipeProgress[] = []
    await expect(runRecipe({ tool: 'recipe', input: '[broken', debug: true, steps: [
      { operation: 'case', mode: 'upper' },
      { operation: 'yaml-to-json' },
      { operation: 'json-minify' },
    ] }, { onStep: (step) => visited.push(step), onIntermediate: (output) => outputs.push(output) })).rejects.toThrow('Step 2: YAML to JSON.')
    expect(visited).toEqual([1, 2])
    expect(outputs).toEqual([{ step: 1, text: '[BROKEN' }])
  })

  it('enforces input and expansion limits without truncating output at the boundary', async () => {
    const steps: RecipeStep[] = [{ operation: 'url-encode' }]
    const execute = (input: string) => runRecipe({ tool: 'recipe', input, steps, debug: false })
    await expect(execute('a'.repeat(100_001))).rejects.toThrow('input exceeds 100,000')
    const atLimit = '\u00e9'.repeat(83_333) + 'aa'
    await expect(execute(atLimit)).resolves.toBe('%C3%A9'.repeat(83_333) + 'aa')
    await expect(execute(atLimit + 'a')).rejects.toThrow('Step 1: URL component encode. Output exceeds 500,000')
  })

  it('sends full bounded intermediate text only for debug runs, without repeating the final result', async () => {
    const steps: RecipeStep[] = [{ operation: 'url-encode' }, { operation: 'url-decode' }]
    const input = '\u00e9'.repeat(83_333) + 'aa'
    const outputs: RecipeProgress[] = []
    const events = { onIntermediate: (output: RecipeProgress) => outputs.push(output) }
    await expect(runRecipe({ tool: 'recipe', input, steps, debug: false }, events)).resolves.toBe(input)
    expect(outputs).toEqual([])
    await expect(runRecipe({ tool: 'recipe', input, steps, debug: true }, events)).resolves.toBe(input)
    expect(outputs).toEqual([{ step: 1, text: '%C3%A9'.repeat(83_333) + 'aa' }])
    const response = { id: 1, tool: 'recipe', kind: 'progress' }
    expect(isRecipeWorkerResponse({ ...response, progress: outputs[0] })).toBe(true)
    expect(isRecipeWorkerResponse({ ...response, progress: { step: 1, text: 'a'.repeat(500_001) } })).toBe(false)
  })

  it('rejects unknown operations, extra settings, and oversized chains at the execution boundary', () => {
    for (const steps of [
      [{ operation: 'hmac', key: 'secret' }],
      [{ operation: 'hash', algorithm: 'SHA-256', key: 'secret' }],
      Array.from({ length: 21 }, () => ({ operation: 'json-sort' })),
    ]) {
      expect(() => validateRecipeRun({ tool: 'recipe', input: '', steps, debug: false })).toThrow('1 to 20 supported steps')
    }
  })
})
