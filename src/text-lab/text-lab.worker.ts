import { compareLines } from './diff'
import { testRegex } from './regex'
import type { TextLabWorkerRequest, TextLabWorkerResponse } from './protocol'
import type { TextLabStage } from './model'

const worker: {
  onmessage: ((event: MessageEvent<TextLabWorkerRequest>) => void) | null
  postMessage: (message: TextLabWorkerResponse) => void
} = self

worker.onmessage = ({ data }) => {
  const { id, tool } = data
  try {
    if (!Number.isSafeInteger(id) || id < 1 || (tool !== 'regex' && tool !== 'diff')) throw new Error('The text request is invalid. Reload Jellybox and run the tool again.')
    const onStage = (stage: TextLabStage) => worker.postMessage({ id, tool, kind: 'stage', stage })
    const result = data.tool === 'regex' ? testRegex(data, onStage) : compareLines(data, onStage)
    worker.postMessage({ id, tool, kind: 'result', result })
  } catch (failure) {
    worker.postMessage({
      id, tool, kind: 'error',
      message: failure instanceof Error && failure.message.length > 0 && failure.message.length <= 512
        ? failure.message
        : 'Local text processing failed. Try a smaller input in a current browser.',
    })
  }
}
