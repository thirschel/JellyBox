import { hashText } from '../tools/generate'
import { sortJsonKeys } from '../tools/json-sort'
import { cleanupText, convertCase, decodeBase64, decodeBase64Url, encodeBase64, encodeBase64Url, transformJson, transformUrl } from '../tools/text'
import { convertYaml } from '../tools/yaml'
import { RECIPE_OPERATIONS, RECIPE_OUTPUT_LIMIT } from './model'
import type { RecipeStep } from './model'
import { validateRecipeRun } from './protocol'
import type { RecipeProgress, RecipeRun } from './protocol'

function runStep(step: RecipeStep, input: string): string | Promise<string> {
  switch (step.operation) {
    case 'cleanup': return cleanupText(input, step)
    case 'case': return convertCase(input, step.mode)
    case 'yaml-to-json': return convertYaml(input, 'yaml-to-json')
    case 'json-to-yaml': return convertYaml(input, 'json-to-yaml')
    case 'json-sort': return sortJsonKeys(input)
    case 'json-format': return transformJson(input, 'format', step.indent)
    case 'json-minify': return transformJson(input, 'minify')
    case 'base64-encode': return step.variant === 'url' ? encodeBase64Url(input) : encodeBase64(input)
    case 'base64-decode': return step.variant === 'url' ? decodeBase64Url(input) : decodeBase64(input)
    case 'url-encode': return transformUrl(input, 'encode')
    case 'url-decode': return transformUrl(input, 'decode')
    case 'hash': return hashText(input, step.algorithm)
  }
}

export async function runRecipe(run: RecipeRun, { onStep, onIntermediate }: {
  onStep?: (step: number) => void
  onIntermediate?: (progress: RecipeProgress) => void
} = {}): Promise<string> {
  validateRecipeRun(run)
  const { input, steps, debug } = run
  let text = input
  for (const [index, step] of steps.entries()) {
    onStep?.(index + 1)
    try {
      text = await runStep(step, text)
      if (text.length > RECIPE_OUTPUT_LIMIT) {
        throw new Error('Output exceeds 500,000 UTF-16 code units. Use a smaller input or change this step.')
      }
    } catch (failure) {
      const detail = failure instanceof Error && failure.message
        ? failure.message.slice(0, 512)
        : 'This operation could not complete. Check the input and step options.'
      throw new Error(`Step ${index + 1}: ${RECIPE_OPERATIONS[step.operation].name}. ${detail}`, { cause: failure })
    }
    if (debug && index + 1 < steps.length) onIntermediate?.({ step: index + 1, text })
  }
  return text
}
