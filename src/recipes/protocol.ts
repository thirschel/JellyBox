import { MAX_RECIPE_STEPS, RECIPE_INPUT_LIMIT, RECIPE_OUTPUT_LIMIT, recipeStepsSchema } from './model'
import type { RecipeStep } from './model'
import type { LocalWorkerRequest, LocalWorkerResponse } from '../workers/useLocalWorker'

export type RecipeRun = { tool: 'recipe'; input: string; steps: RecipeStep[] }
export type RecipeStage = `step-${number}`
export type RecipeWorkerRequest = LocalWorkerRequest<RecipeRun>
export type RecipeWorkerResponse = LocalWorkerResponse<string, RecipeStage>

export function stepStage(step: number): RecipeStage {
  return `step-${step}`
}

function isRecipeStage(value: unknown): value is RecipeStage {
  if (typeof value !== 'string') return false
  const step = Number(value.slice(5))
  return Number.isInteger(step) && step > 0 && step <= MAX_RECIPE_STEPS && value === stepStage(step)
}

export function validateRecipeRun(value: unknown): asserts value is RecipeRun {
  if (typeof value !== 'object' || value === null || !('tool' in value) || value.tool !== 'recipe'
    || !('input' in value) || typeof value.input !== 'string') {
    throw new Error('The local recipe request is invalid. Reload Jellybox and try again.')
  }
  if (value.input.length > RECIPE_INPUT_LIMIT) throw new Error('Recipe input exceeds 100,000 UTF-16 code units. Use a smaller input.')
  if (!('steps' in value) || !recipeStepsSchema.safeParse(value.steps).success) {
    throw new Error('Add 1 to 20 supported steps with valid options before running this recipe.')
  }
}

export function isRecipeWorkerResponse(value: unknown): value is RecipeWorkerResponse {
  if (typeof value !== 'object' || value === null || !('id' in value) || typeof value.id !== 'number'
    || !Number.isSafeInteger(value.id) || value.id < 1 || !('tool' in value) || value.tool !== 'recipe' || !('kind' in value)) return false
  switch (value.kind) {
    case 'stage': return 'stage' in value && isRecipeStage(value.stage)
    case 'result': return 'result' in value && typeof value.result === 'string' && value.result.length <= RECIPE_OUTPUT_LIMIT
    case 'error': return 'message' in value && typeof value.message === 'string' && value.message.length > 0 && value.message.length <= 640
    default: return false
  }
}
