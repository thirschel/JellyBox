import { useState } from 'react'
import { useLocalWorker } from '../workers/useLocalWorker'
import type { LocalWorkerAdapter } from '../workers/useLocalWorker'
import { isRecipeWorkerResponse, validateRecipeRun } from './protocol'
import type { RecipeProgress, RecipeRun, RecipeStage } from './protocol'

const adapter: LocalWorkerAdapter<RecipeRun, string, RecipeStage, RecipeProgress> = {
  createWorker: () => new Worker(new URL('./recipe.worker.ts', import.meta.url), { type: 'module', name: 'jellybox-recipe' }),
  validateRequest: validateRecipeRun,
  isResponse: isRecipeWorkerResponse,
}

export function useRecipeWorker() {
  const [trace, setTrace] = useState<readonly string[] | null>(null)
  const worker = useLocalWorker(adapter, ({ step, text }) => {
    setTrace((previous) => previous !== null && step === previous.length + 1 ? [...previous, text] : previous)
  })

  function clearTrace() {
    setTrace(null)
  }

  return {
    state: worker.state,
    trace,
    clearTrace,
    run(operation: RecipeRun) {
      setTrace(operation.debug ? [] : null)
      worker.run(operation)
    },
    cancel() {
      clearTrace()
      worker.cancel()
    },
    reset() {
      clearTrace()
      worker.reset()
    },
  }
}
