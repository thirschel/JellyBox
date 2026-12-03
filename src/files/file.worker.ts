import { processFile } from './core'
import type { FileWorkerRequest, FileWorkerResponse } from './protocol'

const worker: {
  onmessage: ((event: MessageEvent<FileWorkerRequest>) => void) | null
  postMessage: (message: FileWorkerResponse) => void
} = self

worker.onmessage = async ({ data }) => {
  const { id, tool } = data
  try {
    const result = await processFile(data, (stage) => worker.postMessage({ id, tool, kind: 'stage', stage }))
    worker.postMessage({ id, tool, kind: 'result', result })
  } catch (failure) {
    worker.postMessage({
      id, tool, kind: 'error',
      message: failure instanceof Error ? failure.message : 'File processing failed. Try a smaller file in a current browser.',
    })
  }
}
