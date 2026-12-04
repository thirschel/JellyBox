import { describe, expect, it } from 'vitest'
import { runRecipe } from './core'
import type { RecipeStep } from './model'
import { validateRecipeRun } from './protocol'

describe('recipe execution', () => {
  it('passes text through repeated operations with independent options in order', async () => {
    const steps: RecipeStep[] = [
      { operation: 'json-format', indent: '4' },
      { operation: 'base64-encode', variant: 'url' },
      { operation: 'base64-decode', variant: 'url' },
      { operation: 'json-format', indent: 'tab' },
    ]
    await expect(runRecipe('{"value":9007199254740993,"text":"\uD83C\uDF4A"}', steps))
      .resolves.toBe('{\n\t"value": 9007199254740993,\n\t"text": "\uD83C\uDF4A"\n}')
  })

  it('stops at the failing step without starting later operations', async () => {
    const visited: number[] = []
    await expect(runRecipe('[broken', [
      { operation: 'case', mode: 'upper' },
      { operation: 'yaml-to-json' },
      { operation: 'json-minify' },
    ], (step) => visited.push(step))).rejects.toThrow('Step 2: YAML to JSON.')
    expect(visited).toEqual([1, 2])
  })

  it('enforces input and expansion limits without truncating output at the boundary', async () => {
    const steps: RecipeStep[] = [{ operation: 'url-encode' }]
    await expect(runRecipe('a'.repeat(100_001), steps)).rejects.toThrow('input exceeds 100,000')
    const atLimit = '\u00e9'.repeat(83_333) + 'aa'
    await expect(runRecipe(atLimit, steps)).resolves.toBe('%C3%A9'.repeat(83_333) + 'aa')
    await expect(runRecipe(atLimit + 'a', steps)).rejects.toThrow('Step 1: URL component encode. Output exceeds 500,000')
  })

  it('rejects unknown operations, extra settings, and oversized chains at the execution boundary', () => {
    for (const steps of [
      [{ operation: 'hmac', key: 'secret' }],
      [{ operation: 'hash', algorithm: 'SHA-256', key: 'secret' }],
      Array.from({ length: 21 }, () => ({ operation: 'json-sort' })),
    ]) {
      expect(() => validateRecipeRun({ tool: 'recipe', input: '', steps })).toThrow('1 to 20 supported steps')
    }
  })
})
