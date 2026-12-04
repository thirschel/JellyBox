import { runRecipe } from './core'
import { stepStage } from './protocol'
import type { RecipeWorkerRequest, RecipeWorkerResponse } from './protocol'

const worker: {
  onmessage: ((event: MessageEvent<RecipeWorkerRequest>) => void) | null
  postMessage: (message: RecipeWorkerResponse) => void
} = self

worker.onmessage = async ({ data }) => {
  const { id } = data
  const reply = { id, tool: 'recipe' as const }
  try {
    if (!Number.isSafeInteger(id) || id < 1 || data.tool !== 'recipe') throw new Error('The recipe request is invalid.')
    const result = await runRecipe(data, {
      onStep: (step) => worker.postMessage({ ...reply, kind: 'stage', stage: stepStage(step) }),
      onIntermediate: (progress) => worker.postMessage({ ...reply, kind: 'progress', progress }),
    })
    worker.postMessage({ ...reply, kind: 'result', result })
  } catch (failure) {
    worker.postMessage({
      ...reply,
      kind: 'error',
      message: failure instanceof Error && failure.message ? failure.message : 'Local recipe processing failed. Try again in a current browser.',
    })
  }
}
