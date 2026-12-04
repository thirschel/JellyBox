import { useLocalWorker } from '../workers/useLocalWorker'
import type { LocalWorkerAdapter } from '../workers/useLocalWorker'
import { isRecipeWorkerResponse, validateRecipeRun } from './protocol'
import type { RecipeRun, RecipeStage } from './protocol'

const adapter: LocalWorkerAdapter<RecipeRun, string, RecipeStage> = {
  createWorker: () => new Worker(new URL('./recipe.worker.ts', import.meta.url), { type: 'module', name: 'jellybox-recipe' }),
  validateRequest: validateRecipeRun,
  isResponse: isRecipeWorkerResponse,
}

export function useRecipeWorker() {
  return useLocalWorker(adapter)
}
