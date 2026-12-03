import { processArchive } from './core'
import type { ArchiveWorkerRequest, ArchiveWorkerResponse } from './protocol'

const worker: {
  onmessage: ((event: MessageEvent<ArchiveWorkerRequest>) => void) | null
  postMessage: (message: ArchiveWorkerResponse) => void
} = self

worker.onmessage = async ({ data }) => {
  const { id, tool } = data
  try {
    if (!Number.isSafeInteger(id) || id < 1) throw new Error('Invalid ZIP request. Reload Jellybox and run the tool again.')
    const result = await processArchive(data, (stage) => worker.postMessage({ id, tool, kind: 'stage', stage }))
    worker.postMessage({ id, tool, kind: 'result', result })
  } catch (failure) {
    worker.postMessage({
      id, tool, kind: 'error',
      message: failure instanceof Error && failure.message.length > 0 && failure.message.length <= 512
        ? failure.message
        : 'ZIP processing failed. Choose a smaller, standard unencrypted ZIP or fewer local files in a current browser.',
    })
  }
}
