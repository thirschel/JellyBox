import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NATIVE_LIMITS } from '../shared/native-pdf.js'

const native = vi.hoisted(() => ({ spawn: vi.fn(), platform: vi.fn() }))
vi.mock('node:child_process', () => ({ spawn: native.spawn }))
vi.mock('node:os', () => ({ platform: native.platform }))

import { runQpdfProcess } from './process.js'
import type { QpdfCommand } from './process.js'

class FakeChild extends EventEmitter {
  pid: number | undefined = 424242
  stdout = new PassThrough()
  stderr = new PassThrough()
}

let child: FakeChild
let alive: boolean
let kill: ReturnType<typeof vi.spyOn>

function finish(code = 0, signal: NodeJS.Signals | null = null) {
  alive = false
  child.emit('exit', code, signal)
  child.emit('close', code, signal)
}

function context(milliseconds = 30_000) {
  return { signal: new AbortController().signal, deadline: performance.now() + milliseconds }
}

beforeEach(() => {
  child = new FakeChild()
  alive = true
  native.spawn.mockReset().mockReturnValue(child)
  native.platform.mockReset().mockReturnValue('linux')
  kill = vi.spyOn(process, 'kill').mockImplementation((_pid, signal) => {
    if (signal === 0) {
      if (!alive) throw Object.assign(new Error('gone'), { code: 'ESRCH' })
    } else finish(0)
    return true
  })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

describe('fixed qpdf process boundary', () => {
  it('uses only fixed binaries, resource limits, a process group, and a clean environment', async () => {
    vi.stubEnv('LD_PRELOAD', '/untrusted/preload.so')
    vi.stubEnv('QPDF_EXECUTABLE', '/untrusted/qpdf')
    const running = runQpdfProcess({ kind: 'inspect', inputPath: '/private/job/input-1.pdf' }, context())
    child.stdout.write(Buffer.from('inspection'))
    finish()
    const result = await running
    expect(result.stdout.toString()).toBe('inspection')
    expect(native.spawn).toHaveBeenCalledExactlyOnceWith('/usr/bin/prlimit', [
      '--as=268435456:268435456', '--cpu=10:12', '--fsize=33554432:33554432',
      '--nofile=64:64', '--nproc=16:16', '--', '/usr/bin/qpdf',
      '--json=2', '--json-stream-data=none', '--json-key=pages', '--json-key=acroform', '--json-key=qpdf',
      '/private/job/input-1.pdf',
    ], {
      shell: false, detached: true, cwd: '/',
      env: { LANG: 'C', LC_ALL: 'C', PATH: '/usr/bin:/bin', TZ: 'UTC' },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
  })

  it('assembles only explicit bounded page numbers from an empty primary without page labels', async () => {
    const running = runQpdfProcess({
      kind: 'assemble',
      sources: [{ inputPath: '/private/a.pdf', pages: [3, 1, 2] }, { inputPath: '/private/b.pdf', pages: [2] }],
      outputPath: '/private/result.pdf',
    }, context())
    finish()
    await running
    expect(native.spawn.mock.calls[0]?.[1].slice(7)).toEqual([
      '--empty', '--remove-page-labels', '--pages', '/private/a.pdf', '3,1,2', '/private/b.pdf', '2', '--', '/private/result.pdf',
    ])
  })

  it.each(['win32', 'darwin'])('fails closed without spawning on %s', async (os) => {
    native.platform.mockReturnValue(os)
    await expect(runQpdfProcess({ kind: 'version' }, context())).rejects.toMatchObject({ code: 'native_unavailable' })
    expect(native.spawn).not.toHaveBeenCalled()
  })

  it.each([
    { kind: 'check', inputPath: '--help' },
    { kind: 'check', inputPath: '@request-args' },
    { kind: 'check', inputPath: '/private/../etc/passwd' },
    { kind: 'check', inputPath: '/private/source.pdf\n--help' },
    { kind: 'assemble', sources: [{ inputPath: '/a.pdf', pages: [1, 1] }], outputPath: '/out.pdf' },
    { kind: 'assemble', sources: [{ inputPath: '/a.pdf', pages: [0] }], outputPath: '/out.pdf' },
    { kind: 'assemble', sources: [{ inputPath: '/a.pdf', pages: Array.from({ length: 1001 }, (_value, index) => index + 1) }], outputPath: '/out.pdf' },
  ])('does not spawn for arguments outside its internal allowlist: $kind', async (command) => {
    await expect(runQpdfProcess(command as QpdfCommand, context())).rejects.toMatchObject({ code: 'native_unavailable' })
    expect(native.spawn).not.toHaveBeenCalled()
  })

  it('does not spawn for an already cancelled or expired job', async () => {
    const controller = new AbortController()
    controller.abort(new Error('secret cancellation reason'))
    await expect(runQpdfProcess({ kind: 'version' }, { ...context(), signal: controller.signal }))
      .rejects.toMatchObject({ code: 'cancelled' })
    await expect(runQpdfProcess({ kind: 'version' }, context(-1))).rejects.toMatchObject({ code: 'timeout' })
    expect(native.spawn).not.toHaveBeenCalled()
  })

  it.each([2, 3] as const)('leaves qpdf exit %i semantics to the adapter', async (code) => {
    const running = runQpdfProcess({ kind: 'encryption', inputPath: '/source.pdf' }, context())
    finish(code)
    expect((await running).code).toBe(code)
  })

  it.each(['SIGXCPU', 'SIGXFSZ', 'SIGKILL', 'SIGABRT'] as const)('reports %s as a generic resource/termination limit, not a claimed OOM diagnosis', async (signal) => {
    const running = runQpdfProcess({ kind: 'check', inputPath: '/source.pdf' }, context())
    finish(0, signal)
    await expect(running).rejects.toMatchObject({ code: 'resource_limit' })
  })

  it('waits for SIGKILL escalation and close/reaping before rejecting cancellation', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
    const controller = new AbortController()
    const running = runQpdfProcess({ kind: 'check', inputPath: '/source.pdf' }, { ...context(), signal: controller.signal })
    const rejected = expect(running).rejects.toMatchObject({ code: 'cancelled' })
    let settled = false
    void running.catch(() => { settled = true })
    kill.mockImplementation((_pid: number, signal: NodeJS.Signals | number) => {
      if (signal === 0 && !alive) throw Object.assign(new Error('gone'), { code: 'ESRCH' })
      if (signal === 'SIGKILL') {
        alive = false
        child.emit('exit', null, 'SIGKILL')
        setTimeout(() => child.emit('close', null, 'SIGKILL'), 30)
      }
      return true
    })
    controller.abort()
    await vi.advanceTimersByTimeAsync(249)
    expect(settled).toBe(false)
    expect(kill).toHaveBeenCalledWith(-424242, 'SIGTERM')
    expect(kill).not.toHaveBeenCalledWith(-424242, 'SIGKILL')
    await vi.advanceTimersByTimeAsync(30)
    expect(settled).toBe(false)
    await vi.advanceTimersByTimeAsync(21)
    await rejected
    expect(kill).toHaveBeenCalledWith(-424242, 'SIGKILL')
  })

  it('kills descendants even when the immediate child has already closed', async () => {
    const running = runQpdfProcess({ kind: 'check', inputPath: '/source.pdf' }, context())
    child.emit('exit', 0, null)
    child.emit('close', 0, null)
    await running
    expect(kill).toHaveBeenCalledWith(-424242, 'SIGTERM')
    expect(alive).toBe(false)
  })

  it('uses the remaining absolute deadline rather than a new per-process budget', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
    const running = runQpdfProcess({ kind: 'check', inputPath: '/source.pdf' }, context(40))
    const rejected = expect(running).rejects.toMatchObject({ code: 'timeout' })
    await vi.advanceTimersByTimeAsync(40)
    await rejected
    expect(kill).toHaveBeenCalledWith(-424242, 'SIGTERM')
  })

  it.each(['stdout', 'stderr'] as const)('stops and reaps on bounded %s overflow without exposing diagnostics', async (stream) => {
    const running = runQpdfProcess({ kind: 'inspect', inputPath: '/private/secret.pdf' }, context())
    const rejected = expect(running).rejects.toMatchObject({ code: 'resource_limit' })
    child[stream].write(Buffer.alloc((stream === 'stdout' ? NATIVE_LIMITS.jsonBytes : NATIVE_LIMITS.stderrBytes) + 1, 65))
    await rejected
    expect(kill).toHaveBeenCalledWith(-424242, 'SIGTERM')
    expect(alive).toBe(false)
    await expect(running).rejects.not.toThrow('/private/secret.pdf')
  })

  it('cleans up a stream error and strips raw spawn errors', async () => {
    const running = runQpdfProcess({ kind: 'check', inputPath: '/source.pdf' }, context())
    child.stderr.emit('error', new Error('/private/secret.pdf'))
    await expect(running).rejects.toMatchObject({ code: 'resource_limit' })
    expect(alive).toBe(false)
    child = new FakeChild()
    child.pid = undefined
    native.spawn.mockReturnValue(child)
    const unavailable = runQpdfProcess({ kind: 'version' }, context())
    child.emit('error', Object.assign(new Error('/private/runtime/path'), { code: 'ENOENT' }))
    child.emit('close', -2, null)
    await expect(unavailable).rejects.toMatchObject({ code: 'native_unavailable' })
    await expect(unavailable).rejects.not.toThrow('/private/runtime/path')
  })

  it('fails closed if the fixed launcher cannot apply limits or execute qpdf', async () => {
    const running = runQpdfProcess({ kind: 'version' }, context())
    child.stderr.write(Buffer.from('prlimit: internal path detail'))
    finish(127)
    await expect(running).rejects.toMatchObject({ code: 'native_unavailable' })
  })

  it('reports unconfirmed reaping as cleanup_failed rather than releasing a success or cancellation', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
    kill.mockImplementation(() => true)
    const controller = new AbortController()
    const running = runQpdfProcess({ kind: 'check', inputPath: '/source.pdf' }, { ...context(), signal: controller.signal })
    const rejected = expect(running).rejects.toMatchObject({ code: 'cleanup_failed' })
    controller.abort()
    await vi.advanceTimersByTimeAsync(1251)
    await rejected
    expect(kill).toHaveBeenCalledWith(-424242, 'SIGKILL')
  })
})

describe.skipIf(process.platform !== 'linux')('real Linux process-group cancellation (requires child-reaping init)', () => {
  it('kills and reaps a TERM-ignoring descendant before returning cancellation', async () => {
    kill.mockRestore()
    const actual = await vi.importActual<typeof import('node:child_process')>('node:child_process')
    let ready!: (pid: number) => void
    const descendantReady = new Promise<number>((resolve) => { ready = resolve })
    let group: number | undefined
    native.spawn.mockImplementation((_executable, _args, options) => {
      // Only this test substitutes a fixed, bounded helper for qpdf.
      const helper = actual.spawn('/bin/sh', ['-c', 'trap "" TERM; /bin/sleep 60 & printf "%s\\n" "$!"; wait'], options)
      group = helper.pid
      helper.stdout!.once('data', (data: Buffer) => ready(Number(data.toString('ascii').trim())))
      return helper
    })
    const controller = new AbortController()
    const outcome = runQpdfProcess({ kind: 'check', inputPath: '/synthetic-fixture.pdf' }, {
      signal: controller.signal, deadline: performance.now() + 2000,
    }).then(() => null, (error: unknown) => error)
    try {
      const descendant = await Promise.race([
        descendantReady,
        outcome.then((error) => { throw error ?? new Error('Helper exited before readiness') }),
      ])
      expect(Number.isSafeInteger(descendant) && descendant > 0).toBe(true)
      expect(group).toBeGreaterThan(0)
      controller.abort()
      expect(await outcome).toMatchObject({ code: 'cancelled' })
      for (const pid of [-group!, descendant]) {
        expect(() => process.kill(pid, 0)).toThrow(expect.objectContaining({ code: 'ESRCH' }))
      }
    } finally {
      controller.abort()
      await outcome
    }
  })
})
