// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LOCAL_TASK_TIMEOUT_MS, useLocalWorker } from './useLocalWorker'
import type { LocalWorkerAdapter, LocalWorkerRequest, LocalWorkerResponse } from './useLocalWorker'

type Operation = { tool: 'test'; valid: boolean }
type Response = LocalWorkerResponse<string, 'working'>

class TestWorker {
  onmessage: ((event: MessageEvent<unknown>) => void) | null = null
  onerror = null
  onmessageerror = null
  terminate = vi.fn()
  postMessage = vi.fn<(request: LocalWorkerRequest<Operation>) => void>()

  get id() {
    const request = this.postMessage.mock.lastCall?.[0]
    if (!request) throw new Error('No request')
    return request.id
  }

  send(body: Omit<Response, 'id'> & { stage?: 'working'; result?: string }, id = this.id) {
    this.onmessage?.(new MessageEvent('message', { data: { ...body, id } }))
  }
}

function setup() {
  const workers: TestWorker[] = []
  const adapter: LocalWorkerAdapter<Operation, string, 'working'> = {
    createWorker() {
      const worker = new TestWorker()
      workers.push(worker)
      return worker as unknown as Worker
    },
    validateRequest(operation) {
      if (!operation.valid) throw new Error('Choose a valid local input.')
    },
    isResponse(value): value is Response {
      return typeof value === 'object' && value !== null && 'kind' in value
        && (value.kind === 'stage' || value.kind === 'result' || value.kind === 'error')
    },
  }
  return { workers, ...renderHook(() => useLocalWorker(adapter)) }
}

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('shared local worker lifecycle', () => {
  it('keeps the active job across rerenders and progress without extending its absolute deadline', () => {
    vi.useFakeTimers()
    const { result, rerender, workers } = setup()
    act(() => result.current.run({ tool: 'test', valid: true }))
    const worker = workers[0]!
    act(() => vi.advanceTimersByTime(LOCAL_TASK_TIMEOUT_MS - 1))
    act(() => worker.send({ tool: 'test', kind: 'stage', stage: 'working' }))
    rerender()
    expect(result.current.state).toEqual({ status: 'running', stage: 'working' })
    expect(worker.terminate).not.toHaveBeenCalled()
    act(() => vi.advanceTimersByTime(1))
    expect(result.current.state).toMatchObject({ status: 'error', message: expect.stringContaining('30 seconds') })
    expect(worker.terminate).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('reports adapter validation errors before creating a worker and stops superseded work', () => {
    const { result, workers } = setup()
    act(() => result.current.run({ tool: 'test', valid: true }))
    act(() => result.current.run({ tool: 'test', valid: false }))
    expect(workers).toHaveLength(1)
    expect(workers[0]!.terminate).toHaveBeenCalledOnce()
    expect(result.current.state).toEqual({ status: 'error', message: 'Choose a valid local input.' })
  })

  it('ignores a foreign request id but rejects a mismatched tool for the current request', () => {
    const { result, workers } = setup()
    act(() => result.current.run({ tool: 'test', valid: true }))
    const worker = workers[0]!
    act(() => worker.send({ tool: 'test', kind: 'result', result: 'stale' }, worker.id + 1))
    expect(result.current.state.status).toBe('running')
    act(() => worker.send({ tool: 'another-tool', kind: 'result', result: 'wrong tool' }))
    expect(result.current.state).toMatchObject({ status: 'error', message: expect.stringContaining('invalid response') })
    expect(worker.terminate).toHaveBeenCalledOnce()
  })
})
