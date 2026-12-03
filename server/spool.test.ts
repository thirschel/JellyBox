import { mkdtemp, mkdir, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { PrivateSpool } from './spool'

const roots: string[] = []
afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true })
})
async function root() {
  const path = await mkdtemp(join(tmpdir(), 'jellybox-spool-test-'))
  roots.push(path)
  return path
}

describe('owned native spool', () => {
  it('cleans recognized interrupted jobs on restart without removing the root marker', async () => {
    const path = await root()
    const spool = new PrivateSpool(path)
    await spool.initialize()
    const id = 'a'.repeat(32)
    await spool.createJob(id)
    await writeFile(spool.inputPath(id, 0, true), '%PDF-partial', { mode: 0o600 })
    await writeFile(spool.outputPath(id, true), '%PDF-partial', { mode: 0o600 })
    await new PrivateSpool(path).initialize()
    expect(await readdir(path)).toEqual(['.jellybox-native-v1'])
  })

  it('refuses to adopt a nonempty directory or delete foreign job contents', async () => {
    const path = await root()
    await writeFile(join(path, 'unrelated.txt'), 'preserve me', { mode: 0o600 })
    await expect(new PrivateSpool(path).initialize()).rejects.toMatchObject({ code: 'cleanup_failed' })
    expect(await readFile(join(path, 'unrelated.txt'), 'utf8')).toBe('preserve me')
    const owned = new PrivateSpool(await root())
    await owned.initialize()
    const id = 'b'.repeat(32)
    await owned.createJob(id)
    await mkdir(join(owned.jobPath(id), 'foreign-directory'), { mode: 0o700 })
    await expect(owned.removeJob(id)).rejects.toMatchObject({ code: 'cleanup_failed' })
    expect(await readdir(owned.jobPath(id))).toContain('foreign-directory')
  })

  it.skipIf(process.platform === 'win32')('does not follow spool or job-file symlinks', async () => {
    const base = await root()
    const target = await root()
    await symlink(target, join(base, 'alias'))
    await expect(new PrivateSpool(join(base, 'alias')).initialize()).rejects.toMatchObject({ code: 'cleanup_failed' })
    const spool = new PrivateSpool(await root())
    await spool.initialize()
    const id = 'c'.repeat(32)
    await spool.createJob(id)
    await writeFile(join(target, 'protected.txt'), 'untouched', { mode: 0o600 })
    await symlink(join(target, 'protected.txt'), spool.inputPath(id, 0))
    await expect(spool.removeJob(id)).rejects.toMatchObject({ code: 'cleanup_failed' })
    expect(await readFile(join(target, 'protected.txt'), 'utf8')).toBe('untouched')
  })
})
