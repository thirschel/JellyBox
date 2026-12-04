import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { closeSync, constants, createReadStream, fstatSync, openSync } from 'node:fs'
import type { ReadStream } from 'node:fs'
import { rename } from 'node:fs/promises'
import type { Readable } from 'node:stream'
import {
  NATIVE_ERRORS, NATIVE_LIMITS, NativePdfError, isNativeResult, validateActualPages, validateDescriptor,
} from '../shared/native-pdf.js'
import type { NativeCreateResponse, NativeErrorCode, NativeJobDescriptor, NativeJobState, NativeJobStatus, NativePdfResult } from '../shared/native-pdf.js'
import type { NativePdfAdapter } from './adapter.js'
import { PrivateSpool } from './spool.js'

interface Slot { id: string; bytes: number; index: number; state: 'empty' | 'uploading' | 'ready' }
interface Job {
  status: NativeJobStatus
  descriptor: NativeJobDescriptor
  owner: Buffer
  slots: Slot[]
  controller: AbortController
  deadline: number
  created: number
  reserved: number
  removed: boolean
  nativeUnreaped: boolean
  terminal?: { state: NativeJobState; code: NativeErrorCode }
  timer: NodeJS.Timeout
  retention?: NodeJS.Timeout
  work?: Promise<void>
  cleanup?: Promise<void>
  uploads: Set<Promise<void>>
  readers: Map<ReadStream, Promise<void>>
}
const DUMMY_OWNER = Buffer.alloc(32)
const digest = (token: string) => createHash('sha256').update(token, 'ascii').digest()
function problem(code: NativeErrorCode) { return { code, message: NATIVE_ERRORS[code].message } }
function asFailure(error: unknown): NativePdfError {
  return error instanceof NativePdfError ? error : new NativePdfError('native_unavailable')
}
function needsCleanupRetry(job: Job) {
  return !job.removed && !job.nativeUnreaped && job.status.cleanupConfirmed === false && job.status.error?.code === 'cleanup_failed'
}

export class NativeJobs {
  private readonly jobs = new Map<string, Job>()
  private active: Job | null = null
  private reserved = 0
  private slots = 0
  private unhealthy = false
  private fatalCleanupFailure = false
  private closing = false
  private retry?: NodeJS.Timeout

  constructor(
    private readonly spool: PrivateSpool,
    private readonly adapter: NativePdfAdapter,
    private readonly log: (event: string) => void = () => {},
  ) {}

  get healthy() { return !this.unhealthy && !this.closing }
  get accounting() { return { slots: this.slots, reservedBytes: this.reserved, active: this.active !== null } }

  async create(value: unknown, token: string): Promise<NativeCreateResponse> {
    if (!this.healthy) throw new NativePdfError(this.unhealthy ? 'cleanup_failed' : 'native_unavailable')
    const descriptor = validateDescriptor(value)
    const reserved = descriptor.inputs.reduce((sum, input) => sum + input.bytes, NATIVE_LIMITS.outputBytes)
    if (this.slots >= NATIVE_LIMITS.jobs || this.reserved + reserved > NATIVE_LIMITS.reservedBytes) throw new NativePdfError('capacity')
    const id = randomBytes(16).toString('hex')
    const created = performance.now()
    this.slots += 1
    this.reserved += reserved
    try {
      await this.spool.createJob(id)
    } catch {
      try {
        await this.spool.removeJob(id)
        this.slots -= 1
        this.reserved -= reserved
      } catch {
        this.fatalCleanupFailure = true
        this.unhealthy = true
        this.log('native_cleanup_failed')
        throw new NativePdfError('cleanup_failed')
      }
      throw new NativePdfError('native_unavailable')
    }
    const status: NativeJobStatus = {
      id, operation: descriptor.operation, state: 'staging', stage: 'uploading',
      deadlineAt: Date.now() + NATIVE_LIMITS.deadlineMs - Math.floor(performance.now() - created),
    }
    const job: Job = {
      status, descriptor, owner: digest(token), slots: descriptor.inputs.map((input, index) => ({
        ...input, index, id: randomBytes(16).toString('hex'), state: 'empty',
      })), controller: new AbortController(), deadline: created + NATIVE_LIMITS.deadlineMs, created,
      reserved, removed: false, nativeUnreaped: false, timer: setTimeout(() => {
        void this.terminate(job, 'timeout', 'failed').catch(() => this.log('native_cleanup_failed'))
      }, Math.max(0, NATIVE_LIMITS.deadlineMs - (performance.now() - created))),
      uploads: new Set(), readers: new Map(),
    }
    job.timer.unref()
    this.jobs.set(id, job)
    this.trimMetadata()
    return { job: this.snapshot(job), slots: job.slots.map(({ id: slotId, bytes }) => ({ id: slotId, bytes })), limits: NATIVE_LIMITS }
  }

  private snapshot(job: Job): NativeJobStatus {
    return structuredClone(job.status)
  }
  private owner(id: string, token: string): Job {
    const job = this.jobs.get(id)
    if (!timingSafeEqual(job?.owner ?? DUMMY_OWNER, digest(token)) || !job) throw new NativePdfError('job_unavailable')
    return job
  }
  private async refresh(job: Job): Promise<Job> {
    if (job.cleanup) await job.cleanup
    if (!job.removed && job.status.state === 'complete' && Date.now() >= (job.status.expiresAt ?? 0)) {
      await this.terminate(job, 'expired', 'expired')
    } else if (!job.removed && ['staging', 'queued', 'running'].includes(job.status.state) && performance.now() >= job.deadline) {
      await this.terminate(job, 'timeout', 'failed')
    }
    return job
  }
  private authorize(id: string, token: string): Promise<Job> {
    return this.refresh(this.owner(id, token))
  }
  async status(id: string, token: string) {
    const job = this.owner(id, token)
    try { await this.refresh(job) }
    catch (error) {
      if (!(error instanceof NativePdfError) || error.code !== 'cleanup_failed') throw error
    }
    return this.snapshot(job)
  }

  async upload(id: string, token: string, slotId: string, source: Readable, length: number) {
    const job = await this.authorize(id, token)
    const slot = job.slots.find((input) => input.id === slotId)
    if (!slot) {
      if (!job.removed && job.status.state === 'staging') await this.terminate(job, 'upload_failed', 'failed')
      throw new NativePdfError('job_unavailable')
    }
    if (job.status.state !== 'staging' || slot.state !== 'empty' || job.uploads.size) {
      if (!job.removed && job.status.state === 'staging') await this.terminate(job, 'conflict', 'failed')
      throw new NativePdfError('conflict')
    }
    if (length !== slot.bytes) {
      await this.terminate(job, 'upload_failed', 'failed')
      throw new NativePdfError('upload_failed')
    }
    slot.state = 'uploading'
    const writing = this.writeUpload(job, slot, source)
    job.uploads.add(writing)
    try {
      await writing
      return this.snapshot(job)
    } catch (error) {
      const failure = asFailure(job.controller.signal.aborted ? job.controller.signal.reason : error)
      await this.terminate(job, failure.code, 'failed')
      throw failure
    } finally { job.uploads.delete(writing) }
  }

  private async writeUpload(job: Job, slot: Slot, source: Readable) {
    const abort = () => source.destroy()
    job.controller.signal.addEventListener('abort', abort, { once: true })
    let handle: Awaited<ReturnType<PrivateSpool['createFile']>> | undefined
    try {
      if (job.controller.signal.aborted) throw asFailure(job.controller.signal.reason)
      handle = await this.spool.createFile(this.spool.inputPath(job.status.id, slot.index, true))
      let bytes = 0
      let header = Buffer.alloc(0)
      for await (const chunk of source) {
        if (job.controller.signal.aborted) throw asFailure(job.controller.signal.reason)
        if (!Buffer.isBuffer(chunk) || bytes + chunk.byteLength > slot.bytes) throw new NativePdfError('upload_failed')
        if (header.length < 5) header = Buffer.concat([header, chunk.subarray(0, 5 - header.length)])
        bytes += chunk.byteLength
        if (header.length === 5 && header.toString('ascii') !== '%PDF-') throw new NativePdfError('invalid_pdf')
        await handle.writeFile(chunk)
      }
      if (bytes !== slot.bytes) throw new NativePdfError('upload_incomplete')
      if (header.toString('ascii') !== '%PDF-') throw new NativePdfError('invalid_pdf')
      await handle.close()
      handle = undefined
      if (job.controller.signal.aborted) throw asFailure(job.controller.signal.reason)
      await rename(this.spool.inputPath(job.status.id, slot.index, true), this.spool.inputPath(job.status.id, slot.index))
      if (job.controller.signal.aborted) throw asFailure(job.controller.signal.reason)
      slot.state = 'ready'
    } catch (error) {
      if (error instanceof NativePdfError) throw error
      throw new NativePdfError(source.destroyed ? 'upload_incomplete' : 'upload_failed')
    } finally {
      job.controller.signal.removeEventListener('abort', abort)
      if (handle) await handle.close()
    }
  }

  async run(id: string, token: string) {
    const job = await this.authorize(id, token)
    if (!this.healthy) throw new NativePdfError('cleanup_failed')
    if (job.status.state !== 'staging' || job.slots.some((slot) => slot.state !== 'ready')) throw new NativePdfError('conflict')
    job.status.state = 'queued'
    job.status.stage = 'queued'
    this.pump()
    return this.snapshot(job)
  }

  async rejectUpload(id: string, token: string) {
    const job = await this.authorize(id, token)
    if (job.status.state !== 'staging') throw new NativePdfError('conflict')
    await this.terminate(job, 'upload_failed', 'failed')
  }

  private pump() {
    if (this.active || !this.healthy) return
    const job = [...this.jobs.values()].find((item) => item.status.state === 'queued' && !item.controller.signal.aborted)
    if (!job) return
    this.active = job
    job.status.state = 'running'
    job.status.stage = 'checking-inputs'
    const work = this.perform(job)
    job.work = work
    void work.catch(async (error: unknown) => {
      await this.terminate(job, asFailure(error).code, 'failed')
    }).catch(() => this.log('native_cleanup_failed')).finally(() => {
      this.active = null
      job.work = undefined
      this.pump()
    })
  }

  private async perform(job: Job) {
    let result: NativePdfResult
    try {
      result = await this.adapter({
        descriptor: structuredClone(job.descriptor),
        inputPaths: job.slots.map((slot) => this.spool.inputPath(job.status.id, slot.index)),
        outputPath: this.spool.outputPath(job.status.id, true),
        signal: job.controller.signal,
        deadline: job.deadline,
        onStage: (stage) => { if (!job.controller.signal.aborted) job.status.stage = stage },
      })
    } catch (error) {
      if (error instanceof NativePdfError && error.code === 'cleanup_failed') {
        job.nativeUnreaped = true
        this.unhealthy = true
        job.status.cleanupConfirmed = false
      }
      throw error
    }
    if (job.controller.signal.aborted) throw asFailure(job.controller.signal.reason)
    if (!isNativeResult(result) || validateActualPages(job.descriptor, result.inputPages) !== result.pages) throw new NativePdfError('output_invalid')
    const output = await this.spool.openRead(this.spool.outputPath(job.status.id, true))
    try {
      const stat = await output.stat()
      const header = Buffer.alloc(5)
      await output.read(header, 0, 5, 0)
      if (stat.size !== result.bytes || header.toString('ascii') !== '%PDF-') throw new NativePdfError('output_invalid')
    } finally { await output.close() }
    if (job.controller.signal.aborted) throw asFailure(job.controller.signal.reason)
    await rename(this.spool.outputPath(job.status.id, true), this.spool.outputPath(job.status.id))
    await this.spool.removeInputs(job.status.id, job.slots.length)
    const inputBytes = job.descriptor.inputs.reduce((sum, input) => sum + input.bytes, 0)
    job.reserved -= inputBytes
    this.reserved -= inputBytes
    if (job.controller.signal.aborted) throw asFailure(job.controller.signal.reason)
    clearTimeout(job.timer)
    job.status.state = 'complete'
    job.status.result = result
    job.status.elapsedMs = Math.floor(performance.now() - job.created)
    job.status.expiresAt = Date.now() + NATIVE_LIMITS.expiryMs
    job.retention = setTimeout(() => {
      void this.terminate(job, 'expired', 'expired').catch(() => this.log('native_cleanup_failed'))
    }, NATIVE_LIMITS.expiryMs)
    job.retention.unref()
  }

  async result(id: string, token: string, start: number, end: number): Promise<ReadStream> {
    const job = await this.authorize(id, token)
    if (job.status.state !== 'complete' || !job.status.result) throw new NativePdfError(job.status.state === 'expired' ? 'expired' : 'not_ready')
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start || end >= job.status.result.bytes) {
      throw new NativePdfError('range_not_satisfiable')
    }
    let fd: number
    try { fd = openSync(this.spool.outputPath(id), constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0)) }
    catch { throw new NativePdfError('job_unavailable') }
    let stream: ReadStream
    try {
      const stat = fstatSync(fd)
      if (!stat.isFile() || stat.size !== job.status.result.bytes) throw new NativePdfError('job_unavailable')
      stream = createReadStream(this.spool.outputPath(id), { fd, autoClose: true, start, end, highWaterMark: 64 * 1024 })
    } catch (error) {
      closeSync(fd)
      throw error
    }
    const closed = new Promise<void>((resolve) => stream.once('close', resolve))
    job.readers.set(stream, closed)
    void closed.then(() => job.readers.delete(stream))
    stream.on('error', () => this.log('native_result_stream_failed'))
    if (job.controller.signal.aborted) {
      stream.destroy()
      await closed
      throw new NativePdfError('job_unavailable')
    }
    return stream
  }

  async delete(id: string, token: string) {
    const job = await this.authorize(id, token)
    if (!job.removed) await this.terminate(job, 'cancelled', 'cancelled')
    return this.snapshot(job)
  }

  private async terminate(job: Job, code: NativeErrorCode, state: NativeJobState) {
    if (job.removed) return
    if (!job.controller.signal.aborted) {
      job.terminal = { state, code }
      job.status.state = state
      delete job.status.result
      job.status.error = problem(code)
      job.status.cleanupConfirmed = false
      if (code === 'cleanup_failed' && !job.nativeUnreaped) this.fatalCleanupFailure = true
      job.controller.abort(new NativePdfError(code))
    }
    clearTimeout(job.timer)
    if (job.retention) clearTimeout(job.retention)
    await this.clean(job)
  }

  private async clean(job: Job): Promise<void> {
    if (job.removed) return
    if (job.cleanup) return job.cleanup
    const cleaning = (async () => {
      for (const stream of job.readers.keys()) stream.destroy()
      await Promise.allSettled([...job.uploads, ...(job.work ? [job.work] : []), ...job.readers.values()])
      if (job.nativeUnreaped) {
        job.status.state = 'failed'
        job.status.error = problem('cleanup_failed')
        job.status.cleanupConfirmed = false
        this.log('native_cleanup_failed')
        throw new NativePdfError('cleanup_failed')
      }
      try {
        await this.spool.removeJob(job.status.id)
      } catch {
        this.unhealthy = true
        job.status.cleanupConfirmed = false
        job.status.state = 'failed'
        job.status.error = problem('cleanup_failed')
        this.log('native_cleanup_failed')
        throw new NativePdfError('cleanup_failed')
      }
      this.reserved -= job.reserved
      this.slots -= 1
      job.reserved = 0
      job.removed = true
      if (job.terminal) {
        job.status.state = job.terminal.state
        job.status.error = problem(job.terminal.code)
      }
      job.status.cleanupConfirmed = true
      job.status.expiresAt = Date.now() + NATIVE_LIMITS.expiryMs
      job.retention = setTimeout(() => this.jobs.delete(job.status.id), NATIVE_LIMITS.expiryMs)
      job.retention.unref()
      this.trimMetadata()
      if (this.unhealthy) {
        this.unhealthy = this.fatalCleanupFailure || [...this.jobs.values()].some((item) =>
          !item.removed && (item.nativeUnreaped || item.status.cleanupConfirmed === false))
      }
      this.pump()
    })()
    job.cleanup = cleaning
    try { await cleaning } finally {
      job.cleanup = undefined
      this.updateCleanupRetry()
    }
  }
  private updateCleanupRetry() {
    if (this.closing || ![...this.jobs.values()].some(needsCleanupRetry)) {
      if (this.retry) clearInterval(this.retry)
      this.retry = undefined
      return
    }
    if (this.retry) return
    this.retry = setInterval(() => {
      for (const job of this.jobs.values()) {
        if (needsCleanupRetry(job) && !job.cleanup) {
          void this.clean(job).catch(() => this.log('native_cleanup_failed'))
        }
      }
    }, 5000)
    this.retry.unref()
  }
  private trimMetadata() {
    const removed = [...this.jobs.values()].filter((job) => job.removed)
    for (const job of removed.slice(0, Math.max(0, removed.length - 16))) {
      if (job.retention) clearTimeout(job.retention)
      this.jobs.delete(job.status.id)
    }
  }

  async close() {
    this.closing = true
    this.updateCleanupRetry()
    const results = await Promise.allSettled([...this.jobs.values()].map(async (job) => {
      if (job.retention) clearTimeout(job.retention)
      if (!job.removed) await this.terminate(job, 'cancelled', 'cancelled')
      if (job.retention) clearTimeout(job.retention)
    }))
    if (this.fatalCleanupFailure || results.some((result) => result.status === 'rejected')) throw new NativePdfError('cleanup_failed')
  }
}
