import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { NATIVE_LIMITS, validateDescriptor } from '../../shared/native-pdf'
import type { NativeJobDescriptor, NativeJobStatus, NativeStage } from '../../shared/native-pdf'
import { useLocalDownload } from '../components/useLocalDownload'
import { useWorkspaceNavigation } from '../navigation'
import {
  PdfClientError, createPdfJob, deletePdfJob, fetchPdfResult, freshCapability,
  pdfClientFailure, pollPdfJob, runPdfJob, uploadPdfInput,
} from './client'

export interface NativeCleanupNotice {
  key: string
  state: 'pending' | 'unconfirmed' | 'confirmed'
  retry?: () => void
}

interface PdfState {
  status: 'idle' | 'working' | 'complete' | 'error' | 'cancelled' | 'expired'
  stage: NativeStage | 'creating'
  uploadIndex: number
  job: NativeJobStatus | null
  error: PdfClientError | null
  downloading: boolean
  notice: string
}

const idle: PdfState = { status: 'idle', stage: 'creating', uploadIndex: 0, job: null, error: null, downloading: false, notice: '' }
let attemptSequence = 0

interface Attempt {
  readonly key: string
  readonly revision: number
  readonly token: string
  readonly descriptor: NativeJobDescriptor
  readonly controller: AbortController
  readonly publications: Set<() => void>
  id?: string
  creating: boolean
  creationRejected: boolean
  cleanupRequested: boolean
  cleanupInFlight: boolean
  cleanupConfirmed: boolean
  working: boolean
  handledFailure: boolean
  deadline?: ReturnType<typeof setTimeout>
  expiry?: ReturnType<typeof setTimeout>
  resultJob: NativeJobStatus | null
  download: AbortController | null
  downloadRevision: number
}

function pause(signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const abort = () => { clearTimeout(timer); reject(signal.reason) }
    const timer = setTimeout(() => { signal.removeEventListener('abort', abort); resolve() }, 500)
    if (signal.aborted) abort()
    else signal.addEventListener('abort', abort, { once: true })
  })
}

export function useNativePdfJob(reportCleanup: (notice: NativeCleanupNotice) => void, onLeave: () => void) {
  const [state, setState] = useState<PdfState>(idle)
  const revision = useRef(0)
  const active = useRef<Attempt | null>(null)
  const reportRef = useRef(reportCleanup)
  const leaveRef = useRef(onLeave)
  const { requestDownload, clearDownloads } = useLocalDownload()
  useLayoutEffect(() => { reportRef.current = reportCleanup; leaveRef.current = onLeave })
  const isCurrentRevision = useCallback((renderedRevision: number) => renderedRevision === revision.current, [])

  const cleanup = useCallback(function clean(attempt: Attempt) {
    attempt.cleanupRequested = true
    if (attempt.cleanupConfirmed) return
    if (!attempt.id) {
      if (attempt.creating && !attempt.creationRejected) reportRef.current({ key: attempt.key, state: 'unconfirmed' })
      else if (attempt.creationRejected) reportRef.current({ key: attempt.key, state: 'confirmed' })
      return
    }
    if (attempt.cleanupInFlight) return
    attempt.cleanupInFlight = true
    reportRef.current({ key: attempt.key, state: 'pending' })
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        const failure = new PdfClientError('cleanup_failed')
        controller.abort(failure)
        reject(failure)
      }, 5000)
    })
    void Promise.race([deletePdfJob(attempt.id, attempt.descriptor, attempt.token, controller.signal), deadline]).then(() => {
      attempt.cleanupConfirmed = true
      reportRef.current({ key: attempt.key, state: 'confirmed' })
    }).catch(() => {
      reportRef.current({ key: attempt.key, state: 'unconfirmed', retry: () => clean(attempt) })
    }).finally(() => {
      clearTimeout(timer)
      attempt.cleanupInFlight = false
    })
  }, [])

  const invalidate = useCallback(() => {
    revision.current += 1
    const attempt = active.current
    active.current = null
    if (attempt) {
      attempt.working = false
      attempt.resultJob = null
      attempt.downloadRevision += 1
      attempt.controller.abort(new PdfClientError('cancelled'))
      attempt.download?.abort(new PdfClientError('cancelled'))
      clearTimeout(attempt.deadline)
      clearTimeout(attempt.expiry)
      for (const cancel of attempt.publications) cancel()
      attempt.publications.clear()
      cleanup(attempt)
    }
    clearDownloads()
    setState(idle)
  }, [cleanup, clearDownloads])

  const navigation = useWorkspaceNavigation(() => {
    invalidate()
    leaveRef.current()
  })

  function owns(attempt: Attempt) {
    return active.current === attempt && revision.current === attempt.revision
  }

  function whenCurrent<T>(attempt: Attempt, callback: () => T | Promise<T>, signal: AbortSignal = attempt.controller.signal): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      let cancel = () => {}
      let settled = false
      const release = () => {
        signal.removeEventListener('abort', abort)
        attempt.publications.delete(cancel)
      }
      const abort = () => {
        if (settled) return
        settled = true
        cancel()
        release()
        reject(signal.reason ?? new PdfClientError('cancelled'))
      }
      signal.addEventListener('abort', abort, { once: true })
      cancel = navigation.publishWhenCurrent(() => {
        if (settled) return
        if (!owns(attempt) || signal.aborted || !navigation.isCurrent()) { abort(); return }
        settled = true
        release()
        try { resolve(callback()) } catch (failure) { reject(failure) }
      })
      if (!settled) attempt.publications.add(cancel)
      if (!owns(attempt) || signal.aborted) abort()
    })
  }

  function publishFailure(attempt: Attempt, failure: PdfClientError) {
    if (!owns(attempt) || attempt.handledFailure) return
    attempt.handledFailure = true
    attempt.working = false
    attempt.resultJob = null
    clearTimeout(attempt.deadline)
    clearTimeout(attempt.expiry)
    attempt.controller.abort(failure)
    attempt.download?.abort(failure)
    cleanup(attempt)
    const cancel = navigation.publishWhenCurrent(() => {
      if (!owns(attempt) || !navigation.isCurrent()) return
      setState({ ...idle, status: failure.code === 'expired' || failure.code === 'job_unavailable' ? 'expired' : 'error', error: failure })
    })
    attempt.publications.add(cancel)
  }

  function acceptStatus(attempt: Attempt, job: NativeJobStatus): boolean {
    if (job.cleanupConfirmed) {
      attempt.cleanupConfirmed = true
      reportRef.current({ key: attempt.key, state: 'confirmed' })
    }
    if (job.state === 'failed' || job.state === 'cancelled' || job.state === 'expired') {
      throw new PdfClientError(job.error?.code ?? 'invalid_response')
    }
    if (job.state === 'complete') {
      if (!job.result || !job.expiresAt) throw new PdfClientError('invalid_response')
      if (job.expiresAt <= Date.now()) throw new PdfClientError('expired')
      attempt.working = false
      attempt.resultJob = job
      clearTimeout(attempt.deadline)
      setState({ ...idle, status: 'complete', job, stage: job.stage })
      attempt.expiry = setTimeout(() => publishFailure(attempt, new PdfClientError('expired')),
        Math.min(NATIVE_LIMITS.expiryMs, Math.max(0, job.expiresAt - Date.now())))
      return true
    }
    if (job.state === 'staging') throw new PdfClientError('invalid_response')
    setState({ ...idle, status: 'working', job, stage: job.stage })
    return false
  }

  async function execute(attempt: Attempt, files: readonly File[]) {
    try {
      const created = await whenCurrent(attempt, () => {
        attempt.creating = true
        return createPdfJob(attempt.descriptor, attempt.token, attempt.controller.signal, (id) => {
          attempt.id = id
          if (!owns(attempt) || attempt.cleanupRequested || attempt.controller.signal.aborted) cleanup(attempt)
        })
      })
      for (let index = 0; index < files.length; index += 1) {
        const file = files[index]
        const slot = created.slots[index]
        if (!file || !slot) throw new PdfClientError('invalid_response')
        const uploaded = await whenCurrent(attempt, () => {
          setState({ ...idle, status: 'working', stage: 'uploading', uploadIndex: index + 1 })
          return uploadPdfInput(created.job.id, slot.id, file, attempt.descriptor, attempt.token, attempt.controller.signal)
        })
        await whenCurrent(attempt, () => {
          if (uploaded.state === 'failed' || uploaded.state === 'expired' || uploaded.state === 'cancelled') {
            if (uploaded.cleanupConfirmed) attempt.cleanupConfirmed = true
            throw new PdfClientError(uploaded.error?.code ?? 'invalid_response')
          }
          if (uploaded.state !== 'staging') throw new PdfClientError('invalid_response')
        })
      }
      let job = await whenCurrent(attempt, () => runPdfJob(created.job.id, attempt.descriptor, attempt.token, attempt.controller.signal))
      while (!await whenCurrent(attempt, () => acceptStatus(attempt, job))) {
        await pause(attempt.controller.signal)
        job = await whenCurrent(attempt, () => pollPdfJob(created.job.id, attempt.descriptor, attempt.token, attempt.controller.signal))
      }
    } catch (failure) {
      const error = pdfClientFailure(failure)
      if (error.creationRejected) attempt.creationRejected = true
      if (!owns(attempt) || attempt.controller.signal.aborted) { cleanup(attempt); return }
      publishFailure(attempt, error)
    }
  }

  function start(descriptor: NativeJobDescriptor, files: readonly File[], renderedRevision: number) {
    if (revision.current !== renderedRevision || active.current?.working || active.current?.download) return
    const snapshot = validateDescriptor(descriptor)
    if (snapshot.inputs.length !== files.length || snapshot.inputs.some((input, index) => input.bytes !== files[index]?.size)) {
      throw new PdfClientError('invalid_descriptor')
    }
    const token = freshCapability()
    Object.freeze(snapshot.inputs)
    if (snapshot.pages) Object.freeze(snapshot.pages)
    Object.freeze(snapshot)
    invalidate()
    const attempt: Attempt = {
      key: `native-pdf-${++attemptSequence}`, revision: revision.current, descriptor: snapshot, token,
      controller: new AbortController(), publications: new Set(), creating: false, creationRejected: false,
      cleanupRequested: false, cleanupInFlight: false, cleanupConfirmed: false, working: true,
      handledFailure: false, resultJob: null, download: null, downloadRevision: 0,
    }
    active.current = attempt
    void whenCurrent(attempt, () => {
      setState({ ...idle, status: 'working', stage: 'creating' })
      attempt.deadline = setTimeout(() => publishFailure(attempt, new PdfClientError('timeout')), NATIVE_LIMITS.deadlineMs)
      void execute(attempt, [...files])
    }).catch(() => {})
  }

  function cancel(renderedRevision: number) {
    if (revision.current !== renderedRevision || !navigation.isCurrent()) return
    invalidate()
    setState({ ...idle, status: 'cancelled', notice: 'Stopped in this tab. Server cleanup is requested separately; any pending or unconfirmed cleanup appears above. Use fresh consent for another action.' })
  }

  async function download(renderedRevision: number, job: NativeJobStatus) {
    const attempt = active.current
    if (!attempt || revision.current !== renderedRevision || attempt.resultJob !== job || attempt.id !== job.id || !job.result || attempt.download) return
    if (!job.expiresAt || job.expiresAt <= Date.now()) { publishFailure(attempt, new PdfClientError('expired')); return }
    const controller = new AbortController()
    const downloadRevision = ++attempt.downloadRevision
    attempt.download = controller
    const stillCurrent = () => owns(attempt) && attempt.resultJob === job && attempt.download === controller
      && attempt.downloadRevision === downloadRevision && !controller.signal.aborted
    const timer = setTimeout(() => controller.abort(new PdfClientError('download_timeout')), NATIVE_LIMITS.deadlineMs)
    try {
      const result = await whenCurrent(attempt, () => {
        if (!stillCurrent()) throw new PdfClientError('cancelled')
        setState((previous) => ({ ...previous, downloading: true, error: null, notice: '' }))
        return fetchPdfResult(job.id, job.result!.bytes, attempt.token, controller.signal)
      }, controller.signal)
      await whenCurrent(attempt, () => {
        if (!stillCurrent()) return
        try { requestDownload(new Blob([result], { type: 'application/pdf' }), `jellybox-${attempt.descriptor.operation}.pdf`) }
        catch { throw new PdfClientError('download_failed') }
        setState((previous) => ({ ...previous, downloading: false, notice: 'Download requested. Open this untrusted PDF only if you trust its sources. Check your browser downloads.' }))
      }, controller.signal)
    } catch (failure) {
      if (!owns(attempt) || attempt.resultJob !== job || attempt.downloadRevision !== downloadRevision) return
      const error = controller.signal.aborted ? pdfClientFailure(controller.signal.reason) : pdfClientFailure(failure)
      if (error.code === 'expired' || error.code === 'job_unavailable') { publishFailure(attempt, error); return }
      const cancel = navigation.publishWhenCurrent(() => {
        if (!owns(attempt) || attempt.resultJob !== job || attempt.downloadRevision !== downloadRevision) return
        setState((previous) => ({ ...previous, downloading: false, error }))
      })
      attempt.publications.add(cancel)
    } finally {
      clearTimeout(timer)
      if (attempt.download === controller) attempt.download = null
    }
  }

  return { state, revision: revision.current, isCurrentRevision, invalidate, start, cancel, download, ...navigation }
}
