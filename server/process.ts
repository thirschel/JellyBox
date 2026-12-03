import { spawn } from 'node:child_process'
import { platform } from 'node:os'
import { posix } from 'node:path'
import { NATIVE_LIMITS, NativePdfError } from '../shared/native-pdf.js'

export type QpdfCommand =
  | { kind: 'version' }
  | { kind: 'encryption' | 'check' | 'inspect'; inputPath: string }
  | { kind: 'assemble'; sources: readonly { inputPath: string; pages: readonly number[] }[]; outputPath: string }

export interface NativeProcessContext {
  signal: AbortSignal
  deadline: number
}

export interface NativeProcessResult {
  code: 0 | 2 | 3
  stdout: Buffer
  stderr: Buffer
}

const QPDF = '/usr/bin/qpdf'
const PRLIMIT = '/usr/bin/prlimit'
const TERM_GRACE_MS = 250
const KILL_GRACE_MS = 1000
const REAP_POLL_MS = 20
const SMALL_STDOUT_BYTES = 64 * 1024
const LIMIT_ARGUMENTS = [
  '--as=268435456:268435456',
  '--cpu=10:12',
  '--fsize=33554432:33554432',
  '--nofile=64:64',
  '--nproc=16:16',
  '--',
  QPDF,
] as const
const ENVIRONMENT = Object.freeze({ LANG: 'C', LC_ALL: 'C', PATH: '/usr/bin:/bin', TZ: 'UTC' })

export function assertNativeActive(context: NativeProcessContext): void {
  if (context.signal.aborted) throw new NativePdfError('cancelled')
  if (!Number.isFinite(context.deadline) || performance.now() >= context.deadline) throw new NativePdfError('timeout')
}

function ownedPath(value: string): string {
  if (typeof value !== 'string' || value.length > 4096 || !posix.isAbsolute(value)
    || /[\u0000\r\n]/.test(value) || posix.normalize(value) !== value || value === '/') {
    throw new NativePdfError('native_unavailable')
  }
  return value
}

function commandArguments(command: QpdfCommand): string[] {
  switch (command.kind) {
    case 'version':
      return ['--version']
    case 'encryption':
      return ['--is-encrypted', ownedPath(command.inputPath)]
    case 'check':
      return ['--check', ownedPath(command.inputPath)]
    case 'inspect':
      return [
        '--json=2', '--json-stream-data=none',
        '--json-key=pages', '--json-key=acroform', '--json-key=qpdf',
        ownedPath(command.inputPath),
      ]
    case 'assemble': {
      if (!Array.isArray(command.sources) || !command.sources.length || command.sources.length > NATIVE_LIMITS.files) {
        throw new NativePdfError('native_unavailable')
      }
      const outputPath = ownedPath(command.outputPath)
      const args = ['--empty', '--remove-page-labels', '--pages']
      let totalPages = 0
      for (const source of command.sources) {
        const inputPath = ownedPath(source.inputPath)
        if (inputPath === outputPath || !Array.isArray(source.pages) || !source.pages.length || source.pages.length > NATIVE_LIMITS.pages
          || source.pages.some((page: unknown) => typeof page !== 'number' || !Number.isSafeInteger(page) || page < 1 || page > NATIVE_LIMITS.pages)
          || new Set(source.pages).size !== source.pages.length) throw new NativePdfError('native_unavailable')
        totalPages += source.pages.length
        if (totalPages > NATIVE_LIMITS.pages) throw new NativePdfError('resource_limit')
        args.push(inputPath, source.pages.join(','))
      }
      args.push('--', outputPath)
      return args
    }
    default:
      throw new NativePdfError('native_unavailable')
  }
}

function groupExists(pid: number): boolean {
  try {
    process.kill(-pid, 0)
    return true
  } catch (error) {
    return !(typeof error === 'object' && error !== null && 'code' in error && error.code === 'ESRCH')
  }
}

function signalGroup(pid: number, signal: NodeJS.Signals): void {
  try {
    process.kill(-pid, signal)
  } catch {
    // Reaping below, rather than a successful signal send, confirms termination.
  }
}

async function stopAndReap(pid: number | undefined, isClosed: () => boolean): Promise<boolean> {
  if (pid === undefined) return true
  const reaped = () => isClosed() && !groupExists(pid)
  if (reaped()) return true
  signalGroup(pid, 'SIGTERM')
  const waitUntil = async (deadline: number) => {
    while (!reaped()) {
      const remaining = deadline - performance.now()
      if (remaining <= 0) return false
      await new Promise<void>((resolve) => setTimeout(resolve, Math.min(REAP_POLL_MS, remaining)))
    }
    return true
  }
  if (await waitUntil(performance.now() + TERM_GRACE_MS)) return true
  signalGroup(pid, 'SIGKILL')
  return waitUntil(performance.now() + KILL_GRACE_MS)
}

export async function runQpdfProcess(command: QpdfCommand, context: NativeProcessContext): Promise<NativeProcessResult> {
  if (platform() !== 'linux') throw new NativePdfError('native_unavailable')
  assertNativeActive(context)
  const args = commandArguments(command)
  const stdoutBuffer = Buffer.alloc(command.kind === 'inspect' ? NATIVE_LIMITS.jsonBytes : SMALL_STDOUT_BYTES)
  const stderrBuffer = Buffer.alloc(NATIVE_LIMITS.stderrBytes)
  let child
  try {
    child = spawn(PRLIMIT, [...LIMIT_ARGUMENTS, ...args], {
      shell: false,
      detached: true,
      cwd: '/',
      env: { ...ENVIRONMENT },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
  } catch {
    throw new NativePdfError('native_unavailable')
  }

  let stdoutBytes = 0
  let stderrBytes = 0
  let closed = false
  let exited = false
  let exitCode: number | null = null
  let exitSignal: NodeJS.Signals | null = null
  let failure: NativePdfError | undefined
  let wake!: () => void
  const stopped = new Promise<void>((resolve) => { wake = resolve })
  const fail = (code: 'cancelled' | 'timeout' | 'resource_limit' | 'native_unavailable') => {
    failure ??= new NativePdfError(code)
    wake()
  }
  const onStdout = (chunk: Buffer) => {
    if (failure) return
    if (!Buffer.isBuffer(chunk) || chunk.length > stdoutBuffer.length - stdoutBytes) {
      fail('resource_limit')
      return
    }
    stdoutBytes += chunk.copy(stdoutBuffer, stdoutBytes)
  }
  const onStderr = (chunk: Buffer) => {
    if (failure) return
    if (!Buffer.isBuffer(chunk) || chunk.length > stderrBuffer.length - stderrBytes) {
      fail('resource_limit')
      return
    }
    stderrBytes += chunk.copy(stderrBuffer, stderrBytes)
  }
  const onError = () => fail('native_unavailable')
  const onStreamError = () => fail('resource_limit')
  const onAbort = () => fail('cancelled')
  const onExit = (code: number | null, signal: NodeJS.Signals | null) => {
    exited = true
    exitCode = code
    exitSignal = signal
    wake()
  }
  const onClose = (code: number | null, signal: NodeJS.Signals | null) => {
    closed = true
    exitCode = code
    exitSignal = signal
    wake()
  }
  child.stdout.on('data', onStdout)
  child.stderr.on('data', onStderr)
  child.stdout.on('error', onStreamError)
  child.stderr.on('error', onStreamError)
  child.on('error', onError)
  child.once('exit', onExit)
  child.once('close', onClose)
  context.signal.addEventListener('abort', onAbort, { once: true })
  const timer = setTimeout(() => fail('timeout'), Math.max(0, Math.min(NATIVE_LIMITS.deadlineMs, context.deadline - performance.now())))
  if (context.signal.aborted) onAbort()

  try {
    await stopped
    if (!await stopAndReap(child.pid, () => closed)) throw new NativePdfError('cleanup_failed')
    if (failure) throw failure
    assertNativeActive(context)
    if (exitSignal !== null) throw new NativePdfError('resource_limit')
    if (!exited || (exitCode !== 0 && exitCode !== 2 && exitCode !== 3)) throw new NativePdfError('native_unavailable')
    return { code: exitCode, stdout: stdoutBuffer.subarray(0, stdoutBytes), stderr: stderrBuffer.subarray(0, stderrBytes) }
  } finally {
    clearTimeout(timer)
    context.signal.removeEventListener('abort', onAbort)
    child.stdout.off('data', onStdout)
    child.stderr.off('data', onStderr)
    child.stdout.off('error', onStreamError)
    child.stderr.off('error', onStreamError)
    child.off('error', onError)
    child.off('exit', onExit)
    child.off('close', onClose)
    child.stdout.destroy()
    child.stderr.destroy()
  }
}
