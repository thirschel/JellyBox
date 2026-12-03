import { constants } from 'node:fs'
import { lstat, mkdir, open, opendir, readFile, rmdir, unlink } from 'node:fs/promises'
import type { FileHandle } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { NativePdfError, isOpaqueId } from '../shared/native-pdf.js'

const ROOT_MARKER = '.jellybox-native-v1'
const JOB_MARKER = 'owned-v1'
const MARKER = 'Jellybox native PDF spool v1\n'
const SAFE_FILE = /^(?:owned-v1|input-[0-7]\.(?:partial|pdf)|output\.(?:partial\.pdf|pdf))$/
const PRIVATE_READ = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0)
const PRIVATE_CREATE = constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW ?? 0)

function isMissing(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT'
}
function isExisting(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'EEXIST'
}
async function privateEntry(path: string, directory: boolean) {
  const stat = await lstat(path)
  if (stat.isSymbolicLink() || (directory ? !stat.isDirectory() : !stat.isFile())
    || (process.platform !== 'win32' && ((stat.mode & 0o077) !== 0 || stat.uid !== process.getuid?.()))) {
    throw new NativePdfError('cleanup_failed')
  }
  return stat
}
async function verifyMarker(path: string) {
  const stat = await privateEntry(path, false)
  if (stat.size !== Buffer.byteLength(MARKER) || await readFile(path, 'utf8') !== MARKER) throw new NativePdfError('cleanup_failed')
}
async function boundedEntries(path: string): Promise<string[]> {
  const entries: string[] = []
  for await (const entry of await opendir(path)) {
    if (entries.length >= 32) throw new NativePdfError('cleanup_failed')
    entries.push(entry.name)
  }
  return entries
}

export class PrivateSpool {
  readonly root: string
  constructor(root: string) {
    this.root = resolve(root)
    if (dirname(this.root) === this.root) throw new NativePdfError('cleanup_failed')
  }

  async initialize() {
    try { await mkdir(this.root, { mode: 0o700 }) }
    catch (error) { if (!isExisting(error)) throw new NativePdfError('cleanup_failed') }
    await privateEntry(this.root, true)
    const entries = await boundedEntries(this.root)
    if (!entries.includes(ROOT_MARKER)) {
      if (entries.length) throw new NativePdfError('cleanup_failed')
      const marker = await this.createFile(join(this.root, ROOT_MARKER))
      try { await marker.writeFile(MARKER) } finally { await marker.close() }
    }
    await verifyMarker(join(this.root, ROOT_MARKER))
    for (const entry of entries) {
      if (entry === ROOT_MARKER) continue
      if (!entry.startsWith('job-') || !isOpaqueId(entry.slice(4))) throw new NativePdfError('cleanup_failed')
      await this.removeJob(entry.slice(4))
    }
  }

  jobPath(id: string) {
    if (!isOpaqueId(id)) throw new NativePdfError('cleanup_failed')
    return join(this.root, `job-${id}`)
  }
  inputPath(id: string, index: number, partial = false) {
    if (!Number.isInteger(index) || index < 0 || index > 7) throw new NativePdfError('cleanup_failed')
    return join(this.jobPath(id), `input-${index}.${partial ? 'partial' : 'pdf'}`)
  }
  outputPath(id: string, partial = false) {
    return join(this.jobPath(id), partial ? 'output.partial.pdf' : 'output.pdf')
  }

  async createJob(id: string) {
    const path = this.jobPath(id)
    await mkdir(path, { mode: 0o700 })
    const marker = await this.createFile(join(path, JOB_MARKER))
    try { await marker.writeFile(MARKER) } finally { await marker.close() }
  }
  createFile(path: string): Promise<FileHandle> {
    return open(path, PRIVATE_CREATE, 0o600)
  }
  async openRead(path: string): Promise<FileHandle> {
    await privateEntry(path, false)
    return open(path, PRIVATE_READ)
  }

  async removeInputs(id: string, count: number) {
    for (let index = 0; index < count; index += 1) {
      const path = this.inputPath(id, index)
      await privateEntry(path, false)
      await unlink(path)
    }
  }

  async removeJob(id: string) {
    const path = this.jobPath(id)
    try { await privateEntry(path, true) }
    catch (error) { if (isMissing(error)) return; throw error }
    const entries = await boundedEntries(path)
    // An empty directory can remain if startup stopped before the marker write.
    if (entries.length) await verifyMarker(join(path, JOB_MARKER))
    for (const entry of entries) {
      if (!SAFE_FILE.test(entry)) throw new NativePdfError('cleanup_failed')
      await privateEntry(join(path, entry), false)
    }
    for (const entry of entries) if (entry !== JOB_MARKER) await unlink(join(path, entry))
    if (entries.includes(JOB_MARKER)) await unlink(join(path, JOB_MARKER))
    await rmdir(path)
  }
}
