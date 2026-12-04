import { useEffect, useRef, useState } from 'react'

export const LOCAL_TASK_TIMEOUT_MS = 30_000

export type LocalWorkerRequest<Operation extends { tool: string }> = Operation & { id: number }

export type LocalWorkerResponse<Result, Stage extends string, Progress = never> = { id: number; tool: string } & (
  | { kind: 'stage'; stage: Stage }
  | { kind: 'progress'; progress: Progress }
  | { kind: 'result'; result: Result }
  | { kind: 'error'; message: string }
)

export type LocalProcessingState<Result, Stage extends string> =
  | { status: 'idle' }
  | { status: 'running'; stage: 'starting' | Stage }
  | { status: 'complete'; result: Result }
  | { status: 'error'; message: string; stage?: Stage }
  | { status: 'cancelled' }

export interface LocalWorkerAdapter<Operation extends { tool: string }, Result, Stage extends string, Progress = never> {
  createWorker: () => Worker
  validateRequest: (operation: Operation) => void
  isResponse: (value: unknown) => value is LocalWorkerResponse<Result, Stage, Progress>
}

interface ActiveTask {
  worker: Worker
  timer: number
  id: number
}

export function useLocalWorker<Operation extends { tool: string }, Result, Stage extends string, Progress = never>(
  adapter: LocalWorkerAdapter<Operation, Result, Stage, Progress>,
  onProgress?: (progress: Progress) => void,
) {
  const [state, setState] = useState<LocalProcessingState<Result, Stage>>({ status: 'idle' })
  const active = useRef<ActiveTask | null>(null)
  const revision = useRef(0)

  function stop() {
    revision.current += 1
    const task = active.current
    active.current = null
    if (!task) return
    window.clearTimeout(task.timer)
    task.worker.onmessage = null
    task.worker.onerror = null
    task.worker.onmessageerror = null
    task.worker.terminate()
  }

  useEffect(() => stop, [])

  function reset() {
    stop()
    setState({ status: 'idle' })
  }

  function cancel() {
    if (!active.current) return
    stop()
    setState({ status: 'cancelled' })
  }

  function run(operation: Operation) {
    stop()
    try {
      adapter.validateRequest(operation)
    } catch (failure) {
      setState({
        status: 'error',
        message: failure instanceof Error && failure.message
          ? failure.message
          : 'This local task is invalid. Check the input and options, then try again.',
      })
      return
    }
    setState({ status: 'running', stage: 'starting' })
    const id = ++revision.current
    let lastStage: Stage | undefined
    let worker: Worker
    try {
      worker = adapter.createWorker()
    } catch {
      setState({ status: 'error', message: 'The local worker could not start. Allow same-origin workers in a current browser, then try again.' })
      return
    }

    function fail(message: string, stage?: Stage) {
      if (active.current?.id !== id) return
      stop()
      setState(stage === undefined ? { status: 'error', message } : { status: 'error', message, stage })
    }

    active.current = {
      worker, id,
      timer: window.setTimeout(() => fail('Local processing exceeded 30 seconds and was stopped. Try smaller input in a current browser.'), LOCAL_TASK_TIMEOUT_MS),
    }
    worker.onmessage = (event: MessageEvent<unknown>) => {
      if (active.current?.id !== id) return
      const value = event.data
      if (typeof value === 'object' && value !== null && 'id' in value && value.id !== id) return
      if (!adapter.isResponse(value) || value.tool !== operation.tool) {
        fail('The local worker returned an invalid response. Reload Jellybox and try again.')
        return
      }
      switch (value.kind) {
        case 'stage':
          lastStage = value.stage
          setState({ status: 'running', stage: value.stage })
          break
        case 'progress':
          onProgress?.(value.progress)
          break
        case 'result':
          stop()
          setState({ status: 'complete', result: value.result })
          break
        case 'error':
          fail(value.message, lastStage)
          break
      }
    }
    worker.onerror = (event) => {
      event.preventDefault()
      fail('The local worker failed. Try again with a smaller file in a current browser.')
    }
    worker.onmessageerror = () => fail('The browser could not read the local worker response. Reload Jellybox and try again.')
    try {
      const request: LocalWorkerRequest<Operation> = { ...operation, id }
      worker.postMessage(request)
    } catch {
      fail('The browser could not pass this file to its local worker. Choose the file again in a current browser.')
    }
  }

  return { state, run, cancel, reset }
}
