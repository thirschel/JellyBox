import { randomBytes } from 'node:crypto'
import { mkdtemp, open, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough, Readable } from 'node:stream'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NATIVE_LIMITS, NativePdfError, PDF_POLICY } from '../shared/native-pdf'
import type { NativeCreateResponse } from '../shared/native-pdf'
import type { NativePdfAdapter } from './adapter'
import { NativeJobs } from './jobs'
import { PrivateSpool } from './spool'

const PDF = Buffer.from('%PDF-1.7\nsynthetic source\n%%EOF\n')
const OUTPUT = Buffer.from('%PDF-1.7\nsynthetic result\n%%EOF\n')
const OWNER = randomBytes(32).toString('base64url')
const WRONG = randomBytes(32).toString('base64url')
const resources: { root: string; jobs: NativeJobs; expectCloseFailure: boolean }[] = []
afterEach(async () => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  for (const { root, jobs, expectCloseFailure } of resources.splice(0)) {
    try {
      if (expectCloseFailure) await expect(jobs.close()).rejects.toMatchObject({ code: 'cleanup_failed' })
      else await jobs.close()
    } finally { await rm(root, { recursive: true, force: true }) }
  }
})
const adapter: NativePdfAdapter = async ({ outputPath }) => {
  await writeFile(outputPath, OUTPUT, { mode: 0o600, flag: 'wx' })
  return { bytes: OUTPUT.length, pages: 1, inputPages: [1], engineVersion: 'qpdf 12.2.0', policy: PDF_POLICY }
}
async function setup(run: NativePdfAdapter = adapter, expectCloseFailure = false) {
  const root = await mkdtemp(join(tmpdir(), 'jellybox-jobs-test-'))
  const spool = new PrivateSpool(root)
  await spool.initialize()
  const jobs = new NativeJobs(spool, run)
  resources.push({ root, jobs, expectCloseFailure })
  return { root, spool, jobs }
}
function create(jobs: NativeJobs, bytes = PDF.length) {
  return jobs.create({ operation: 'extract', inputs: [{ bytes }], pages: [1] }, OWNER)
}
async function upload(jobs: NativeJobs, created: NativeCreateResponse) {
  const slot = created.slots[0]
  if (!slot) throw new Error('Missing fixture upload slot')
  await jobs.upload(created.job.id, OWNER, slot.id, Readable.from([PDF]), PDF.length)
}
async function complete(jobs: NativeJobs, id: string) {
  for (let attempt = 0; attempt < 1000; attempt += 1) {
    const status = await jobs.status(id, OWNER)
    if (status.state === 'complete' || status.state === 'failed') return status
    await new Promise((resolve) => setTimeout(resolve, 2))
  }
  throw new Error('Fixture job did not settle')
}

describe('bounded native lifecycle', () => {
  it('does not poll for cleanup while idle, staging, or retaining cleaned metadata', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    const { jobs } = await setup()
    expect(vi.getTimerCount()).toBe(0)
    const created = await create(jobs)
    expect(vi.getTimerCount()).toBe(0)
    await jobs.delete(created.job.id, OWNER)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('reserves both staging slots before upload and never grants another owner status or mutation access', async () => {
    const { jobs } = await setup()
    const descriptor = { operation: 'merge', inputs: [{ bytes: NATIVE_LIMITS.fileBytes }, { bytes: NATIVE_LIMITS.fileBytes }] }
    const first = await jobs.create(descriptor, OWNER)
    await jobs.create(descriptor, OWNER)
    expect(jobs.accounting).toMatchObject({ slots: 2, reservedBytes: 128 * 1024 * 1024 })
    await expect(create(jobs)).rejects.toMatchObject({ code: 'capacity' })
    await expect(jobs.status(first.job.id, WRONG)).rejects.toMatchObject({ code: 'job_unavailable' })
    await expect(jobs.delete(first.job.id, WRONG)).rejects.toMatchObject({ code: 'job_unavailable' })
    await expect(jobs.upload(first.job.id, WRONG, first.slots[0]?.id ?? '', Readable.from([PDF]), PDF.length)).rejects.toMatchObject({ code: 'job_unavailable' })
    await jobs.delete(first.job.id, OWNER)
    expect(jobs.accounting.slots).toBe(1)
  })

  it('publishes only a verified bounded output, removes sources and confirms explicit deletion', async () => {
    const { jobs, spool } = await setup()
    const created = await create(jobs)
    await upload(jobs, created)
    await jobs.run(created.job.id, OWNER)
    expect((await complete(jobs, created.job.id)).result?.pages).toBe(1)
    expect(await readdir(spool.jobPath(created.job.id))).toEqual(['output.pdf', 'owned-v1'])
    expect(jobs.accounting.reservedBytes).toBe(NATIVE_LIMITS.outputBytes)
    const stream = await jobs.result(created.job.id, OWNER, 0, OUTPUT.length - 1)
    const bytes: Buffer[] = []
    for await (const chunk of stream) bytes.push(Buffer.from(chunk))
    expect(Buffer.concat(bytes)).toEqual(OUTPUT)
    expect(await jobs.delete(created.job.id, OWNER)).toMatchObject({ state: 'cancelled', cleanupConfirmed: true })
    expect(jobs.accounting).toEqual({ slots: 0, reservedBytes: 0, active: false })
  })

  it('rejects short, excessive, and invalid PDF uploads and removes partial files', async () => {
    const { jobs, root } = await setup()
    for (const body of [PDF.subarray(0, -1), Buffer.concat([PDF, Buffer.from('extra')]), Buffer.alloc(PDF.length, 0x78)]) {
      const created = await create(jobs)
      await expect(jobs.upload(created.job.id, OWNER, created.slots[0]?.id ?? '', Readable.from([body]), PDF.length)).rejects.toBeInstanceOf(NativePdfError)
      expect(await jobs.status(created.job.id, OWNER)).toMatchObject({ state: 'failed', cleanupConfirmed: true })
      expect(jobs.accounting.slots).toBe(0)
    }
    expect(await readdir(root)).toEqual(['.jellybox-native-v1'])
  })

  it('cancels a partial upload without waiting for the client and releases its reservation', async () => {
    const { jobs } = await setup()
    const created = await create(jobs)
    const source = new PassThrough()
    source.write(PDF.subarray(0, 8))
    const writing = jobs.upload(created.job.id, OWNER, created.slots[0]?.id ?? '', source, PDF.length)
    const rejected = expect(writing).rejects.toMatchObject({ code: 'cancelled' })
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(await jobs.delete(created.job.id, OWNER)).toMatchObject({ cleanupConfirmed: true })
    await rejected
    expect(source.destroyed).toBe(true)
    expect(jobs.accounting.reservedBytes).toBe(0)
  })

  it('preserves the timeout reason when the deadline aborts an incomplete upload', async () => {
    const { jobs } = await setup()
    const created = await create(jobs)
    const source = new PassThrough()
    source.write(PDF.subarray(0, 8))
    const writing = jobs.upload(created.job.id, OWNER, created.slots[0]?.id ?? '', source, PDF.length)
    const rejected = expect(writing).rejects.toMatchObject({ code: 'timeout' })
    await new Promise((resolve) => setTimeout(resolve, 10))
    const now = performance.now()
    const clock = vi.spyOn(performance, 'now').mockReturnValue(now + NATIVE_LIMITS.deadlineMs + 1)
    try {
      expect(await jobs.status(created.job.id, OWNER)).toMatchObject({
        state: 'failed', cleanupConfirmed: true, error: { code: 'timeout' },
      })
      await rejected
    } finally { clock.mockRestore() }
  })

  it('closes an active bounded result descriptor before confirming deletion', async () => {
    const { jobs } = await setup(async ({ outputPath }) => {
      const handle = await open(outputPath, 'wx', 0o600)
      try {
        await handle.writeFile(OUTPUT)
        await handle.truncate(NATIVE_LIMITS.outputBytes)
      } finally { await handle.close() }
      return { bytes: NATIVE_LIMITS.outputBytes, pages: 1, inputPages: [1], engineVersion: 'qpdf 12.2.0', policy: PDF_POLICY }
    })
    const created = await create(jobs)
    await upload(jobs, created)
    await jobs.run(created.job.id, OWNER)
    expect((await complete(jobs, created.job.id)).state).toBe('complete')
    const stream = await jobs.result(created.job.id, OWNER, 0, NATIVE_LIMITS.outputBytes - 1)
    expect(await jobs.delete(created.job.id, OWNER)).toMatchObject({ cleanupConfirmed: true })
    expect(stream.closed).toBe(true)
    expect(jobs.accounting.reservedBytes).toBe(0)
  })

  it('waits for native cancellation before confirming deletion and running the next job', async () => {
    let active = 0
    let maximum = 0
    const delayed: NativePdfAdapter = async ({ signal }) => {
      active += 1
      maximum = Math.max(maximum, active)
      try {
        await new Promise<void>((_resolve, reject) => signal.addEventListener('abort', () => {
          setTimeout(() => reject(new NativePdfError('cancelled')), 10)
        }, { once: true }))
        throw new Error('Unexpected successful fixture run')
      } finally { active -= 1 }
    }
    const { jobs } = await setup(delayed)
    const first = await create(jobs)
    const second = await create(jobs)
    await upload(jobs, first)
    await upload(jobs, second)
    await jobs.run(first.job.id, OWNER)
    expect(await jobs.run(second.job.id, OWNER)).toMatchObject({ state: 'queued' })
    await jobs.delete(first.job.id, OWNER)
    await jobs.delete(second.job.id, OWNER)
    expect(active).toBe(0)
    expect(maximum).toBe(1)
  })

  it('holds queued work and terminal status until cancellation filesystem cleanup confirms', async () => {
    let starts = 0
    const { jobs, spool } = await setup(async (request) => {
      starts += 1
      if (starts !== 1) return adapter(request)
      return new Promise<never>((_resolve, reject) => {
        request.signal.addEventListener('abort', () => reject(new NativePdfError('cancelled')), { once: true })
      })
    })
    const first = await create(jobs)
    const second = await create(jobs)
    await upload(jobs, first)
    await upload(jobs, second)
    await jobs.run(first.job.id, OWNER)
    await jobs.run(second.job.id, OWNER)
    const originalRemove = spool.removeJob.bind(spool)
    let release!: () => void
    let entered!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    const removing = new Promise<void>((resolve) => { entered = resolve })
    vi.spyOn(spool, 'removeJob').mockImplementationOnce(async (id) => {
      entered()
      await gate
      await originalRemove(id)
    })
    const deleting = jobs.delete(first.job.id, OWNER)
    let observed: Promise<Awaited<ReturnType<NativeJobs['status']>>> | undefined
    try {
      await removing
      let published = false
      observed = jobs.status(first.job.id, OWNER).then((status) => { published = true; return status })
      await new Promise((resolve) => setTimeout(resolve, 20))
      expect(starts).toBe(1)
      expect(published).toBe(false)
      release()
      expect(await deleting).toMatchObject({ state: 'cancelled', cleanupConfirmed: true })
      expect(await observed).toMatchObject({ state: 'cancelled', cleanupConfirmed: true })
    } finally {
      release()
      await deleting
      if (observed) await observed
    }
  })

  it('expires both staging deadlines and completed artifacts using actual elapsed limits', async () => {
    const { jobs } = await setup()
    const staging = await create(jobs)
    const now = performance.now()
    const clock = vi.spyOn(performance, 'now').mockReturnValue(now + NATIVE_LIMITS.deadlineMs + 1)
    expect(await jobs.status(staging.job.id, OWNER)).toMatchObject({ state: 'failed', error: { code: 'timeout' }, cleanupConfirmed: true })
    clock.mockRestore()
    const created = await create(jobs)
    await upload(jobs, created)
    await jobs.run(created.job.id, OWNER)
    const ready = await complete(jobs, created.job.id)
    const date = vi.spyOn(Date, 'now').mockReturnValue((ready.expiresAt ?? Date.now()) + 1)
    expect(await jobs.status(created.job.id, OWNER)).toMatchObject({ state: 'expired', cleanupConfirmed: true })
    await expect(jobs.result(created.job.id, OWNER, 0, 1)).rejects.toMatchObject({ code: 'expired' })
    date.mockRestore()
  })

  it('does not turn a malformed adapter output or warning into a downloadable PDF', async () => {
    const { jobs } = await setup(async ({ outputPath }) => {
      await writeFile(outputPath, 'not a PDF', { mode: 0o600 })
      return { bytes: 9, pages: 1, inputPages: [1], engineVersion: 'qpdf 12.2.0', policy: PDF_POLICY }
    })
    const created = await create(jobs)
    await upload(jobs, created)
    await jobs.run(created.job.id, OWNER)
    expect(await complete(jobs, created.job.id)).toMatchObject({ state: 'failed', error: { code: 'output_invalid' } })
    await expect(jobs.result(created.job.id, OWNER, 0, 1)).rejects.toMatchObject({ code: 'not_ready' })
  })

  it('keeps accounting and pauses new work when cleanup cannot be confirmed', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    const { jobs, spool } = await setup()
    const created = await create(jobs)
    const removing = vi.spyOn(spool, 'removeJob')
      .mockRejectedValueOnce(new Error('synthetic filesystem failure'))
      .mockRejectedValueOnce(new Error('synthetic retry failure'))
    await expect(jobs.delete(created.job.id, OWNER)).rejects.toMatchObject({ code: 'cleanup_failed' })
    expect(jobs.healthy).toBe(false)
    expect(jobs.accounting.slots).toBe(1)
    expect(await jobs.status(created.job.id, OWNER)).toMatchObject({ cleanupConfirmed: false, error: { code: 'cleanup_failed' } })
    await expect(create(jobs)).rejects.toMatchObject({ code: 'cleanup_failed' })
    expect(vi.getTimerCount()).toBe(1)
    await vi.advanceTimersByTimeAsync(5_000 - 1)
    expect(removing).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(removing).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(5_000)
    expect(await jobs.status(created.job.id, OWNER)).toMatchObject({
      state: 'cancelled', cleanupConfirmed: true, error: { code: 'cancelled' },
    })
    expect(removing).toHaveBeenCalledTimes(3)
    expect(vi.getTimerCount()).toBe(0)
    expect(jobs.accounting.reservedBytes).toBe(0)
    expect(jobs.healthy).toBe(true)
    await create(jobs)
  })

  it('stops cleanup retries on shutdown even when filesystem cleanup still fails', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    const { jobs, spool } = await setup()
    const created = await create(jobs)
    const removing = vi.spyOn(spool, 'removeJob').mockRejectedValue(new Error('synthetic cleanup failure'))
    await expect(jobs.delete(created.job.id, OWNER)).rejects.toMatchObject({ code: 'cleanup_failed' })
    expect(vi.getTimerCount()).toBe(1)
    await expect(jobs.close()).rejects.toMatchObject({ code: 'cleanup_failed' })
    expect(vi.getTimerCount()).toBe(0)
    await vi.advanceTimersByTimeAsync(15_000)
    expect(removing).toHaveBeenCalledTimes(2)
  })

  it('does not release native capacity or files when process-tree reaping is unconfirmed', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    const { jobs, spool } = await setup(async () => { throw new NativePdfError('cleanup_failed') }, true)
    const removing = vi.spyOn(spool, 'removeJob')
    const created = await create(jobs)
    await upload(jobs, created)
    await jobs.run(created.job.id, OWNER)
    const state = await complete(jobs, created.job.id)
    expect(jobs.healthy).toBe(false)
    expect(state).toMatchObject({ state: 'failed', cleanupConfirmed: false, error: { code: 'cleanup_failed' } })
    expect(jobs.accounting.slots).toBe(1)
    expect(vi.getTimerCount()).toBe(0)
    expect(removing).not.toHaveBeenCalled()
    await expect(jobs.delete(created.job.id, OWNER)).rejects.toMatchObject({ code: 'cleanup_failed' })
    await expect(create(jobs)).rejects.toMatchObject({ code: 'cleanup_failed' })
  })

  it('resumes an already-consented queue only after the last transient cleanup failure recovers', async () => {
    let starts = 0
    const { jobs, spool } = await setup(async (request) => {
      starts += 1
      if (starts !== 1) return adapter(request)
      return new Promise<never>((_resolve, reject) => {
        request.signal.addEventListener('abort', () => reject(new NativePdfError('cancelled')), { once: true })
      })
    })
    const first = await create(jobs)
    const second = await create(jobs)
    await upload(jobs, first)
    await upload(jobs, second)
    await jobs.run(first.job.id, OWNER)
    await jobs.run(second.job.id, OWNER)
    const failure = vi.spyOn(spool, 'removeJob').mockRejectedValueOnce(new Error('synthetic transient filesystem failure'))
    await expect(jobs.delete(first.job.id, OWNER)).rejects.toMatchObject({ code: 'cleanup_failed' })
    expect(jobs.healthy).toBe(false)
    expect(starts).toBe(1)
    failure.mockRestore()
    await jobs.delete(first.job.id, OWNER)
    expect(jobs.healthy).toBe(true)
    expect((await complete(jobs, second.job.id)).state).toBe('complete')
    expect(starts).toBe(2)
  })

  it('does not resume processing while any other filesystem cleanup remains unconfirmed', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    const { jobs, spool } = await setup()
    const first = await create(jobs)
    const second = await create(jobs)
    const failure = vi.spyOn(spool, 'removeJob')
      .mockRejectedValueOnce(new Error('synthetic first cleanup failure'))
      .mockRejectedValueOnce(new Error('synthetic second cleanup failure'))
    const attempts = await Promise.allSettled([jobs.delete(first.job.id, OWNER), jobs.delete(second.job.id, OWNER)])
    expect(attempts.every((attempt) => attempt.status === 'rejected')).toBe(true)
    expect(vi.getTimerCount()).toBe(1)
    failure.mockRestore()
    await jobs.delete(first.job.id, OWNER)
    expect(jobs.healthy).toBe(false)
    expect(vi.getTimerCount()).toBe(1)
    await expect(create(jobs)).rejects.toMatchObject({ code: 'cleanup_failed' })
    await vi.advanceTimersByTimeAsync(5_000)
    expect(await jobs.status(second.job.id, OWNER)).toMatchObject({ cleanupConfirmed: true })
    expect(jobs.healthy).toBe(true)
    expect(jobs.accounting.slots).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('never clears a failed create rollback latch when another known job cleans successfully', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    const { jobs, spool } = await setup(adapter, true)
    const existing = await create(jobs)
    const making = vi.spyOn(spool, 'createJob').mockRejectedValueOnce(new Error('synthetic create failure'))
    const removing = vi.spyOn(spool, 'removeJob').mockRejectedValueOnce(new Error('synthetic rollback failure'))
    await expect(create(jobs)).rejects.toMatchObject({ code: 'cleanup_failed' })
    making.mockRestore()
    removing.mockRestore()
    await jobs.delete(existing.job.id, OWNER)
    expect(jobs.healthy).toBe(false)
    expect(vi.getTimerCount()).toBe(0)
    await expect(create(jobs)).rejects.toMatchObject({ code: 'cleanup_failed' })
  })

  it('fails and removes an owner job for an inconsistent upload slot without affecting another owner', async () => {
    const { jobs } = await setup()
    const created = await create(jobs)
    await upload(jobs, created)
    const slot = created.slots[0]?.id ?? ''
    const unknown = `${slot[0] === 'a' ? 'b' : 'a'}${slot.slice(1)}`
    await expect(jobs.upload(created.job.id, WRONG, unknown, Readable.from([PDF]), PDF.length))
      .rejects.toMatchObject({ code: 'job_unavailable' })
    expect((await jobs.status(created.job.id, OWNER)).state).toBe('staging')
    await expect(jobs.upload(created.job.id, OWNER, unknown, Readable.from([PDF]), PDF.length))
      .rejects.toMatchObject({ code: 'job_unavailable' })
    expect(await jobs.status(created.job.id, OWNER)).toMatchObject({
      state: 'failed', cleanupConfirmed: true, error: { code: 'upload_failed' },
    })
    expect(jobs.accounting.reservedBytes).toBe(0)
  })
})
