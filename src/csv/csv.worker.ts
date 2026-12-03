import { processCsv } from './core'
import type { CsvWorkerRequest, CsvWorkerResponse } from './protocol'

const worker: {
  onmessage: ((event: MessageEvent<CsvWorkerRequest>) => void) | null
  postMessage: (message: CsvWorkerResponse) => void
} = self

worker.onmessage = async ({ data }) => {
  const { id } = data
  try {
    if (!Number.isSafeInteger(id) || id < 1) throw new Error('The CSV request is invalid. Reload Jellybox and run the tool again.')
    const result = await processCsv(data, (stage) => worker.postMessage({ id, tool: 'csv', kind: 'stage', stage }))
    worker.postMessage({ id, tool: 'csv', kind: 'result', result })
  } catch (failure) {
    worker.postMessage({
      id, tool: 'csv', kind: 'error',
      message: failure instanceof Error && failure.message.length > 0 && failure.message.length <= 512
        ? failure.message
        : 'CSV processing failed. Try a smaller UTF-8 file with unique headers in a current browser.',
    })
  }
}
