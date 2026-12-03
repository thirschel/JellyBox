import { processImage } from './core'
import type { ImageWorkerRequest, ImageWorkerResponse } from './protocol'

const worker: {
  onmessage: ((event: MessageEvent<ImageWorkerRequest>) => void) | null
  postMessage: (message: ImageWorkerResponse) => void
} = self

worker.onmessage = async ({ data }) => {
  const { id, tool } = data
  try {
    const result = await processImage(data, (stage) => worker.postMessage({ id, tool, kind: 'stage', stage }))
    worker.postMessage({ id, tool, kind: 'result', result })
  } catch (failure) {
    worker.postMessage({
      id, tool, kind: 'error',
      message: failure instanceof Error ? failure.message : 'Image processing failed. Choose a smaller static image in a current browser.',
    })
  }
}
