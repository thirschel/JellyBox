import { processImage } from './core'
import type { ImageStage } from './core'
import type { ImageWorkerRequest, ImageWorkerResponse } from './protocol'

const worker: {
  onmessage: ((event: MessageEvent<ImageWorkerRequest>) => void) | null
  postMessage: (message: ImageWorkerResponse) => void
} = self

worker.onmessage = async ({ data }) => {
  const { id, tool } = data
  try {
    const onStage = (stage: ImageStage) => worker.postMessage({ id, tool, kind: 'stage', stage })
    if (data.tool === 'image-preview') {
      worker.postMessage({ id, tool: data.tool, kind: 'result', result: await processImage(data, onStage) })
    } else {
      worker.postMessage({ id, tool: data.tool, kind: 'result', result: await processImage(data, onStage) })
    }
  } catch (failure) {
    worker.postMessage({
      id, tool, kind: 'error',
      message: failure instanceof Error ? failure.message : 'Image processing failed. Choose a smaller static image in a current browser.',
    })
  }
}
