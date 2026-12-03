import { randomFillSync } from 'node:crypto'
import { crc32, deflateRawSync } from 'node:zlib'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { inspectZip, zipListing } from './container'
import { processArchive } from './core'
import { MAX_ZIP_BYTES, archiveName, validateArchiveFiles } from './model'

interface FixtureEntry {
  name: string
  data?: Uint8Array<ArrayBuffer>
  compressed?: Uint8Array<ArrayBuffer>
  method?: number
  flags?: number
  size?: number
  attributes?: number
  rawName?: Uint8Array<ArrayBuffer>
  extra?: Uint8Array<ArrayBuffer>
  descriptor?: 'signed' | 'unsigned'
}

const text = (value: string) => new TextEncoder().encode(value)

function fixture(entries: FixtureEntry[]) {
  const localParts: Uint8Array<ArrayBuffer>[] = []
  const centralParts: Uint8Array<ArrayBuffer>[] = []
  const locals: number[] = []
  const centrals: number[] = []
  let localSize = 0
  let centralSize = 0
  for (const entry of entries) {
    const data = entry.data ?? text('fixture')
    const method = entry.method ?? 0
    const compressed = entry.compressed ?? (method === 8 ? new Uint8Array(deflateRawSync(data)) : data)
    const name = entry.rawName ?? text(entry.name)
    const extra = entry.extra ?? new Uint8Array(0)
    const flags = (entry.flags ?? 0x0800) | (entry.descriptor ? 8 : 0)
    const checksum = crc32(data)
    const size = entry.size ?? data.length
    const local = new Uint8Array(30 + name.length + extra.length)
    const a = new DataView(local.buffer)
    a.setUint32(0, 0x04034b50, true)
    a.setUint16(4, 20, true)
    a.setUint16(6, flags, true)
    a.setUint16(8, method, true)
    if (!entry.descriptor) {
      a.setUint32(14, checksum, true)
      a.setUint32(18, compressed.length, true)
      a.setUint32(22, size, true)
    }
    a.setUint16(26, name.length, true)
    a.setUint16(28, extra.length, true)
    local.set(name, 30)
    local.set(extra, 30 + name.length)
    const descriptor = new Uint8Array(entry.descriptor === 'signed' ? 16 : entry.descriptor === 'unsigned' ? 12 : 0)
    if (descriptor.length) {
      const d = new DataView(descriptor.buffer)
      const start = descriptor.length === 16 ? 4 : 0
      if (start) d.setUint32(0, 0x08074b50, true)
      d.setUint32(start, checksum, true)
      d.setUint32(start + 4, compressed.length, true)
      d.setUint32(start + 8, size, true)
    }
    const central = new Uint8Array(46 + name.length + extra.length)
    const b = new DataView(central.buffer)
    b.setUint32(0, 0x02014b50, true)
    b.setUint16(4, 0x0314, true)
    b.setUint16(6, 20, true)
    b.setUint16(8, flags, true)
    b.setUint16(10, method, true)
    b.setUint32(16, checksum, true)
    b.setUint32(20, compressed.length, true)
    b.setUint32(24, size, true)
    b.setUint16(28, name.length, true)
    b.setUint16(30, extra.length, true)
    b.setUint32(38, entry.attributes ?? (entry.name.endsWith('/') ? ((0o40755 << 16) | 16) >>> 0 : (0o100644 << 16) >>> 0), true)
    b.setUint32(42, localSize, true)
    central.set(name, 46)
    central.set(extra, 46 + name.length)
    locals.push(localSize)
    centrals.push(centralSize)
    localParts.push(local, compressed, descriptor)
    centralParts.push(central)
    localSize += local.length + compressed.length + descriptor.length
    centralSize += central.length
  }
  const end = new Uint8Array(22)
  const c = new DataView(end.buffer)
  c.setUint32(0, 0x06054b50, true)
  c.setUint16(8, entries.length, true)
  c.setUint16(10, entries.length, true)
  c.setUint32(12, centralSize, true)
  c.setUint32(16, localSize, true)
  return {
    bytes: new Uint8Array(Buffer.concat([...localParts, ...centralParts, end])),
    locals, centrals: centrals.map((offset) => offset + localSize), end: localSize + centralSize,
  }
}

function changed(source: ReturnType<typeof fixture>, offset: number, value: number, width: 2 | 4 = 4) {
  const bytes = new Uint8Array(source.bytes)
  const view = new DataView(bytes.buffer)
  if (width === 2) view.setUint16(offset, value, true)
  else view.setUint32(offset, value, true)
  return bytes
}

async function extract(bytes: Uint8Array<ArrayBuffer>, entryIndex = 0, page = 0) {
  const result = await processArchive({ tool: 'zip-extract', file: new File([bytes], 'source.zip'), action: 'extract', page, entryIndex }, () => {})
  if (result.kind !== 'extracted') throw new Error('Expected extracted entry')
  return result
}

afterEach(() => vi.unstubAllGlobals())

describe('ZIP creation and selected-entry interoperability', () => {
  it('preserves arbitrary bytes, Unicode names, empty files, and prototype-looking names', async () => {
    const inputs = [
      new File([new Uint8Array([0, 255, 128, 10, 13, 0])], '\u732b.bin'),
      new File([], 'empty.txt'), new File(['constructor-data'], '__proto__'),
    ]
    const stages: string[] = []
    const result = await processArchive({ tool: 'zip-create', files: inputs }, (stage) => stages.push(stage))
    expect(result.kind).toBe('created')
    if (result.kind !== 'created') return
    expect(result.blob.type).toBe('application/zip')
    const bytes = new Uint8Array(await result.blob.arrayBuffer())
    const directory = inspectZip(bytes)
    expect(directory.entries.map((entry) => entry.name)).toEqual(inputs.map((file) => file.name))
    for (const [index, input] of inputs.entries()) {
      const output = await extract(bytes, index)
      expect(output.filename).toBe(input.name)
      expect(output.blob.type).toBe('application/octet-stream')
      expect(new Uint8Array(await output.blob.arrayBuffer())).toEqual(new Uint8Array(await input.arrayBuffer()))
    }
    const view = new DataView(bytes.buffer)
    expect(view.getUint16(10, true)).toBe(0)
    expect(view.getUint16(12, true)).toBe(33)
    const central = view.getUint32(bytes.length - 6, true)
    expect(view.getUint32(central + 38, true) >>> 16).toBe(0o100644)
    expect(stages).toEqual(['compressing', 'verifying'])
  })

  it.each([0, 8])('extracts one nested regular entry with compression %s and a safe leaf download name', async (method) => {
    const archive = fixture([
      { name: 'folder/', data: new Uint8Array(0), method },
      { name: 'folder/\u65e5\u672c.txt', data: text('\u732b\r\n\u0000'), method },
      { name: 'unchosen.html', compressed: new Uint8Array([255]), data: text('unchecked'), method: 8 },
    ])
    const result = await extract(archive.bytes, 1)
    expect(result.filename).toBe('\u65e5\u672c.txt')
    expect(await result.blob.text()).toBe('\u732b\r\n\u0000')
    expect(result.listing.totalEntries).toBe(3)
    expect(result.listing.directories).toBe(1)
  })

  it.each(['signed', 'unsigned'] as const)('checks and supports %s data descriptors', async (descriptor) => {
    const archive = fixture([{ name: 'a', data: text('descriptor data'), method: 8, descriptor }])
    expect(await (await extract(archive.bytes)).blob.text()).toBe('descriptor data')
    const lastDescriptorByte = archive.centrals[0]! - 1
    archive.bytes[lastDescriptorByte] = 1
    expect(() => inspectZip(archive.bytes)).toThrow(/descriptor/i)
  })

  it('keeps stored extraction available without native raw-DEFLATE support and reports unsupported DEFLATE visibly', async () => {
    vi.stubGlobal('DecompressionStream', undefined)
    expect(await (await extract(fixture([{ name: 'a', data: text('stored') }]).bytes)).blob.text()).toBe('stored')
    await expect(extract(fixture([{ name: 'a', method: 8 }]).bytes)).rejects.toThrow(/native raw streaming decompression/)
  })

  it('lists malformed compressed content without inflating it, but fails when that entry is selected', async () => {
    const archive = fixture([{ name: 'bad', method: 8, compressed: new Uint8Array([255]) }])
    expect(inspectZip(archive.bytes).entries).toHaveLength(1)
    await expect(extract(archive.bytes)).rejects.toThrow(/Invalid DEFLATE/)
  })

  it('permits an empty ZIP listing and paginates all 200 entries without silently dropping names', async () => {
    expect(zipListing(inspectZip(fixture([]).bytes), 0)).toMatchObject({ entries: [], totalEntries: 0 })
    const archive = fixture(Array.from({ length: 200 }, (_, index) => ({ name: `file-${index}`, data: new Uint8Array(0) })))
    const directory = inspectZip(archive.bytes)
    expect(zipListing(directory, 0).entries).toHaveLength(100)
    const last = zipListing(directory, 1)
    expect(last.entries).toHaveLength(100)
    expect(last.entries.at(-1)?.index).toBe(199)
    expect((await extract(archive.bytes, 199, 1)).blob.size).toBe(0)
    await expect(extract(archive.bytes, 199, 0)).rejects.toThrow(/displayed page/)
    expect(() => inspectZip(fixture(Array.from({ length: 201 }, (_, index) => ({ name: `f-${index}` }))).bytes)).toThrow(/200 entries/)
  })
})

describe('ZIP paths, names and creator admission', () => {
  it.each([
    '../a', '/root', 'C:a', 'C:/a', 'a\\b', 'a\u0000b', 'a\nb', 'a\u0085b', 'a\u202eb',
    'a//b', './a', 'a/../b', 'a.', 'a ', ' a', 'CON.txt', 'aux', 'LPT1.bin', 'COM\u00b9.bin',
    'bad?name', 'a/<b>', 'a//', 'a/'.repeat(17) + 'b', 'a'.repeat(256),
  ])('rejects unsafe archive path %j before extraction', (name) => {
    expect(() => inspectZip(fixture([{ name, data: new Uint8Array(0) }]).bytes)).toThrow(/unsafe|path|names|component/i)
  })

  it.each([
    ['same', 'same'], ['Readme', 'README'], ['caf\u00e9', 'cafe\u0301'], ['a', 'a/b'],
    ['a/b', 'A'], ['a', 'a/'],
  ])('rejects duplicate/colliding paths %j and %j', (a, b) => {
    expect(() => inspectZip(fixture([{ name: a, data: new Uint8Array(0) }, { name: b, data: new Uint8Array(0) }]).bytes)).toThrow(/colliding/)
  })

  it('uses strict flagged UTF-8 or unflagged ASCII, without BOM removal or replacement corruption', async () => {
    const ascii = fixture([{ name: 'ascii.txt', flags: 0 }])
    expect(await (await extract(ascii.bytes)).blob.text()).toBe('fixture')
    expect(() => inspectZip(fixture([{ name: 'legacy', flags: 0, rawName: new Uint8Array([233]) }]).bytes)).toThrow(/Legacy ZIP names/)
    expect(() => inspectZip(fixture([{ name: 'invalid', rawName: new Uint8Array([192, 175]) }]).bytes)).toThrow(/valid UTF-8/)
    expect(() => inspectZip(fixture([{ name: '\ufeffname' }]).bytes)).toThrow(/Unsafe/)
    expect(() => archiveName('broken\ud800', false)).toThrow(/valid Unicode/)
  })

  it('rejects folders and nested creator names while accepting empty files and 50 distinct inputs', () => {
    const inputs = Array.from({ length: 50 }, (_, index) => new File([], `file-${index}`))
    expect(validateArchiveFiles(inputs)).toHaveLength(50)
    expect(() => validateArchiveFiles([...inputs, new File([], 'extra')])).toThrow(/1 and 50/)
    expect(() => validateArchiveFiles([])).toThrow(/1 and 50/)
    expect(() => validateArchiveFiles([new File([], 'nested/a')])).toThrow(/flat filenames/)
    const folderFile = new File([], 'a')
    Object.defineProperty(folderFile, 'webkitRelativePath', { value: 'folder/a' })
    expect(() => validateArchiveFiles([folderFile])).toThrow(/Folders/)
    expect(() => validateArchiveFiles([new File([], 'a'), new File([], 'A')])).toThrow(/colliding/)
  })

  it('rejects per-file and aggregate source overflows before reading any bytes', () => {
    const oversize = new File([], 'big')
    Object.defineProperty(oversize, 'size', { value: MAX_ZIP_BYTES + 1 })
    const read = vi.spyOn(oversize, 'slice')
    expect(() => validateArchiveFiles([oversize])).toThrow(/16 MiB/)
    expect(read).not.toHaveBeenCalled()
    const left = new File([], 'left')
    const right = new File([], 'right')
    Object.defineProperty(left, 'size', { value: MAX_ZIP_BYTES })
    Object.defineProperty(right, 'size', { value: 1 })
    expect(() => validateArchiveFiles([left, right])).toThrow(/in total/)
  })

  it('fails the whole creation if incompressible input fits but ZIP output exceeds 16 MiB', async () => {
    const bytes = randomFillSync(new Uint8Array(MAX_ZIP_BYTES))
    await expect(processArchive({ tool: 'zip-create', files: [new File([bytes], 'random.bin')] }, () => {}))
      .rejects.toThrow(/output ZIP exceeds 16 MiB/)
  }, 15000)
})

describe('ZIP structural and resource failures', () => {
  it.each([1, 0x40, 0x2000])('rejects encrypted flag 0x%s', (flags) => {
    expect(() => inspectZip(fixture([{ name: 'a', flags }]).bytes)).toThrow(/Encrypted/)
  })

  it.each([9, 12, 14, 99])('rejects unsupported compression %s', (method) => {
    expect(() => inspectZip(fixture([{ name: 'a', method }]).bytes)).toThrow(/compression/)
  })

  it.each([0xa000, 0x1000, 0x6000])('rejects symlink/special-file type 0x%s', (mode) => {
    expect(() => inspectZip(fixture([{ name: 'a', attributes: (mode << 16) >>> 0 }]).bytes)).toThrow(/Symlinks and special-file/)
  })

  it('rejects ZIP64, split disks, Unicode override and malformed extra fields', () => {
    const source = fixture([{ name: 'a' }])
    expect(() => inspectZip(changed(source, source.end + 10, 0xffff, 2))).toThrow(/ZIP64/)
    expect(() => inspectZip(changed(source, source.end + 4, 1, 2))).toThrow(/multidisk/)
    expect(() => inspectZip(changed(source, source.centrals[0]! + 34, 1, 2))).toThrow(/multidisk/)
    expect(() => inspectZip(changed(source, source.centrals[0]! + 24, 0xffffffff))).toThrow(/ZIP64/)
    for (const id of [1, 0x7075, 0x9901]) {
      const extra = new Uint8Array(4)
      new DataView(extra.buffer).setUint16(0, id, true)
      expect(() => inspectZip(fixture([{ name: 'a', extra }]).bytes)).toThrow(/ZIP64|Unicode-name|Encrypted/)
    }
    expect(() => inspectZip(fixture([{ name: 'a', extra: new Uint8Array([2]) }]).bytes)).toThrow(/Truncated/)
    expect(() => inspectZip(fixture([{ name: 'a', extra: new Uint8Array([2, 0, 255, 255]) }]).bytes)).toThrow(/Truncated/)
  })

  it('checks bounds before metadata parsing and rejects declared aggregate/selected limits', async () => {
    const huge = fixture([{ name: 'large', method: 8, size: MAX_ZIP_BYTES + 1 }])
    expect(inspectZip(huge.bytes).entries[0]?.bytes).toBe(MAX_ZIP_BYTES + 1)
    await expect(extract(huge.bytes)).rejects.toThrow(/declares more than 16 MiB/)
    const many = fixture(Array.from({ length: 5 }, (_, i) => ({ name: String(i), method: 8, size: MAX_ZIP_BYTES })))
    expect(() => inspectZip(many.bytes)).toThrow(/64 MiB/)
    const overInput = new Uint8Array(MAX_ZIP_BYTES + 1)
    expect(() => inspectZip(overInput)).toThrow(/16 MiB/)
    expect(() => inspectZip(new Uint8Array(0))).toThrow(/end record/)
    const comment = fixture([{ name: 'a' }])
    expect(() => inspectZip(changed(comment, comment.centrals[0]! + 32, 1025, 2))).toThrow(/comments/)
  })

  it('accepts inclusive 16 MiB selected output and 64 MiB aggregate declared limits', async () => {
    const data = new Uint8Array(MAX_ZIP_BYTES)
    const output = await extract(fixture([{ name: 'exact.bin', data, method: 8 }]).bytes)
    expect(output.blob.size).toBe(MAX_ZIP_BYTES)
    expect(Buffer.compare(Buffer.from(await output.blob.arrayBuffer()), Buffer.from(data))).toBe(0)
    const aggregate = fixture(Array.from({ length: 4 }, (_, index) => ({ name: `file-${index}`, method: 8, size: MAX_ZIP_BYTES })))
    expect(inspectZip(aggregate.bytes).declaredBytes).toBe(64 * 1024 * 1024)
  })

  it('enforces exact per-name, combined-name, extra-field and aggregate metadata budgets', () => {
    const path = (index: number) => [
      `entry-${String(index).padStart(3, '0')}-${'a'.repeat(245)}`,
      'b'.repeat(255), 'c'.repeat(255), 'd'.repeat(254), 'z',
    ].join('/')
    expect(text(path(0)).length).toBe(1024)
    const names = Array.from({ length: 64 }, (_, index) => ({ name: path(index), data: new Uint8Array(0) }))
    expect(inspectZip(fixture(names).bytes).entries).toHaveLength(64)
    expect(() => inspectZip(fixture([...names, { name: path(64), data: new Uint8Array(0) }]).bytes)).toThrow(/64 KiB/)
    expect(() => inspectZip(fixture([{ name: `${path(0)}z` }]).bytes)).toThrow(/1-1,024 bytes/)
    const extra = new Uint8Array(4096)
    new DataView(extra.buffer).setUint16(0, 0xdead, true)
    new DataView(extra.buffer).setUint16(2, 4092, true)
    expect(inspectZip(fixture(Array.from({ length: 31 }, (_, index) => ({ name: String(index), extra }))).bytes).entries).toHaveLength(31)
    expect(() => inspectZip(fixture(Array.from({ length: 32 }, (_, index) => ({ name: String(index), extra }))).bytes)).toThrow(/256 KiB/)
    expect(() => inspectZip(fixture([{ name: 'a', extra: new Uint8Array(4097) }]).bytes)).toThrow(/4,096 bytes/)
    expect(inspectZip(fixture([{ name: 'a', extra: new Uint8Array(64 * 4) }]).bytes).entries).toHaveLength(1)
    expect(() => inspectZip(fixture([{ name: 'a', extra: new Uint8Array(65 * 4) }]).bytes)).toThrow(/too many extra/)
  })

  it('rejects truncated headers, local/directory disagreement, overlapping offsets and unexplained bytes', () => {
    const source = fixture([{ name: 'a' }, { name: 'b' }])
    expect(() => inspectZip(source.bytes.subarray(0, -1))).toThrow(/end record/)
    expect(() => inspectZip(changed(source, source.centrals[0]! + 42, 0xfffffffe))).toThrow(/Truncated|overlapping|Prepended/)
    expect(() => inspectZip(changed(source, source.centrals[1]! + 42, 0))).toThrow(/Truncated|overlapping/)
    expect(() => inspectZip(changed(source, source.end + 12, 1))).toThrow(/directory offsets/)
    const nameMismatch = new Uint8Array(source.bytes)
    nameMismatch[30] = 98
    expect(() => inspectZip(nameMismatch)).toThrow(/names disagree/)
    expect(() => inspectZip(changed(source, 6, 0, 2))).toThrow(/headers disagree/)
    expect(() => inspectZip(changed(source, 14, 1))).toThrow(/CRC or size/)
    const extended = new Uint8Array([...source.bytes, 0])
    expect(() => inspectZip(extended)).toThrow(/end record/)
  })

  it('rejects an out-of-container next-entry boundary before descriptor or extra-field reads', () => {
    const source = fixture([{ name: 'a', method: 8, descriptor: 'signed' }, { name: 'b' }])
    const bytes = changed(source, source.centrals[0]! + 20, 1000)
    new DataView(bytes.buffer).setUint32(source.centrals[1]! + 42, 31 + 1000 + 16, true)
    expect(() => inspectZip(bytes)).toThrow(/Truncated or overlapping ZIP structure/)
  })

  it('verifies CRC even when both headers agree on a wrong checksum', async () => {
    const source = fixture([{ name: 'a', method: 8 }])
    const bytes = changed(source, 14, 123)
    new DataView(bytes.buffer).setUint32(source.centrals[0]! + 16, 123, true)
    expect(inspectZip(bytes).entries).toHaveLength(1)
    await expect(extract(bytes)).rejects.toThrow(/CRC-32 verification failed/)
  })

  it('stops on lying small sizes and high-ratio output without returning a partial Blob', async () => {
    const source = fixture([{ name: 'bomb', method: 8, data: new Uint8Array(20 * 1024 * 1024), size: 1 }])
    expect(source.bytes.length).toBeLessThan(32768)
    expect(inspectZip(source.bytes).declaredBytes).toBe(1)
    await expect(extract(source.bytes)).rejects.toThrow(/exceeds its declared size/)
    const tooSmall = fixture([{ name: 'a', method: 8, data: text('short'), size: 6 }])
    await expect(extract(tooSmall.bytes)).rejects.toThrow(/Extracted size disagrees/)
  })

  it.each(['truncated', 'trailing', 'bad-nlen'] as const)('rejects %s DEFLATE despite plausible directory metadata', async (kind) => {
    const data = text('raw deflate'.repeat(50))
    const raw = new Uint8Array(deflateRawSync(data))
    const compressed = kind === 'truncated' ? raw.slice(0, -1)
      : kind === 'trailing' ? new Uint8Array([...raw, 0])
        : new Uint8Array([1, 1, 0, 0, 0, 65])
    await expect(extract(fixture([{ name: 'a', data, method: 8, compressed }]).bytes)).rejects.toThrow(/Invalid DEFLATE/)
  })

  it('preserves an actionable output-budget error when a damaged decoder also rejects cancellation', async () => {
    const data = new Uint8Array(100).fill(65)
    const compressed = new Uint8Array([...deflateRawSync(data), 255, 255])
    await expect(extract(fixture([{ name: 'a', data, method: 8, compressed, size: 1 }]).bytes))
      .rejects.toThrow(/Inflated ZIP output exceeds|Invalid DEFLATE/)
  })

  it('reports read failures and changed byte counts without returning success-shaped results', async () => {
    const file = new File(['a'], 'a')
    vi.spyOn(file, 'slice').mockImplementation(() => new Blob([]))
    await expect(processArchive({ tool: 'zip-create', files: [file] }, () => {})).rejects.toThrow(/byte count changed/)
    vi.spyOn(file, 'slice').mockImplementation(() => { throw new Error('access lost') })
    await expect(processArchive({ tool: 'zip-create', files: [file] }, () => {})).rejects.toThrow(/Unable to read local/)
  })
})
