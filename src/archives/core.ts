import { Deflate } from 'fflate'
import { inspectZip, zipListing } from './container'
import type { ZipEntry } from './container'
import { MAX_ZIP_BYTES, validateArchiveOperation } from './model'
import type { ArchiveOperation, ArchiveResult, ArchiveStage } from './model'

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, value) => {
  let crc = value
  for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0)
  return crc >>> 0
})

function updateCrc(crc: number, bytes: Uint8Array): number {
  for (const byte of bytes) crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ byte) & 255]!
  return crc >>> 0
}

async function readSlice(file: File, start: number, end: number): Promise<Uint8Array<ArrayBuffer>> {
  let buffer: ArrayBuffer
  try {
    buffer = await file.slice(start, end).arrayBuffer()
  } catch {
    throw new Error('Unable to read local file bytes. Select the file again; it may have changed or access may have been lost.')
  }
  if (buffer.byteLength !== end - start) throw new Error('The file byte count changed while reading. Select the file again and retry.')
  return new Uint8Array(buffer)
}

async function createZip(files: File[], onStage: (stage: ArchiveStage) => void): Promise<ArchiveResult> {
  const names = files.map((file) => new TextEncoder().encode(file.name))
  const overhead = 22 + names.reduce((total, name) => total + 76 + 2 * name.length, 0)
  const localParts: BlobPart[] = []
  const centralParts: BlobPart[] = []
  let compressedTotal = 0
  let offset = 0
  onStage('compressing')
  for (const [index, file] of files.entries()) {
    const name = names[index]!
    const parts: Uint8Array<ArrayBuffer>[] = []
    let compressedSize = 0
    let crc = 0xffffffff
    const compressor = new Deflate({ level: 6 }, (chunk) => {
      compressedTotal += chunk.length
      if (overhead + compressedTotal > MAX_ZIP_BYTES) {
        throw new Error('The output ZIP exceeds 16 MiB, including ZIP headers. Choose fewer or smaller files; no input was dropped or truncated.')
      }
      compressedSize += chunk.length
      parts.push(new Uint8Array(chunk))
    })
    if (file.size === 0) compressor.push(new Uint8Array(0), true)
    for (let start = 0; start < file.size; start += 65536) {
      const end = Math.min(file.size, start + 65536)
      const chunk = await readSlice(file, start, end)
      crc = updateCrc(crc, chunk)
      compressor.push(chunk, end === file.size)
    }
    crc = (crc ^ 0xffffffff) >>> 0
    const local = new Uint8Array(30 + name.length)
    const header = new DataView(local.buffer)
    header.setUint32(0, 0x04034b50, true)
    header.setUint16(4, 20, true)
    header.setUint16(6, 0x0800, true)
    header.setUint16(8, 8, true)
    header.setUint16(12, 33, true)
    header.setUint32(14, crc, true)
    header.setUint32(18, compressedSize, true)
    header.setUint32(22, file.size, true)
    header.setUint16(26, name.length, true)
    local.set(name, 30)
    localParts.push(local, ...parts)

    const central = new Uint8Array(46 + name.length)
    const record = new DataView(central.buffer)
    record.setUint32(0, 0x02014b50, true)
    record.setUint16(4, 0x0314, true)
    central.set(local.subarray(4, 26), 6)
    record.setUint16(28, name.length, true)
    record.setUint32(38, (0o100644 << 16) >>> 0, true)
    record.setUint32(42, offset, true)
    central.set(name, 46)
    centralParts.push(central)
    offset += local.length + compressedSize
  }
  const centralSize = names.reduce((total, name) => total + 46 + name.length, 0)
  const end = new Uint8Array(22)
  const record = new DataView(end.buffer)
  record.setUint32(0, 0x06054b50, true)
  record.setUint16(8, files.length, true)
  record.setUint16(10, files.length, true)
  record.setUint32(12, centralSize, true)
  record.setUint32(16, offset, true)
  onStage('verifying')
  const blob = new Blob([...localParts, ...centralParts, end], { type: 'application/zip' })
  if (blob.size !== overhead + compressedTotal || blob.size > MAX_ZIP_BYTES) throw new Error('ZIP output size verification failed. Choose smaller files and try again.')
  return { kind: 'created', blob, filename: 'jellybox.zip', files: files.length, sourceBytes: files.reduce((total, file) => total + file.size, 0) }
}

async function extractEntry(bytes: Uint8Array<ArrayBuffer>, entry: ZipEntry): Promise<Blob> {
  if (entry.directory) throw new Error('Directories cannot be downloaded. Select one regular file.')
  if (entry.bytes > MAX_ZIP_BYTES) throw new Error('The selected file declares more than 16 MiB. Choose a smaller regular entry.')
  const compressed = bytes.subarray(entry.dataOffset, entry.dataOffset + entry.compressedBytes)
  const parts: Uint8Array<ArrayBuffer>[] = []
  let size = 0
  let crc = 0xffffffff
  function accept(chunk: Uint8Array) {
    if (size + chunk.length > MAX_ZIP_BYTES || size + chunk.length > entry.bytes) return false
    size += chunk.length
    crc = updateCrc(crc, chunk)
    parts.push(new Uint8Array(chunk))
    return true
  }
  if (entry.method === 0) {
    if (!accept(compressed)) throw new Error('Stored ZIP output exceeds its declared size or the 16 MiB limit. No partial result was kept.')
  } else {
    let decoder: DecompressionStream
    try {
      decoder = new DecompressionStream('deflate-raw')
    } catch {
      throw new Error('DEFLATE extraction needs native raw streaming decompression. Use a current browser; there is no unbounded or upload fallback.')
    }
    let offset = 0
    // Small compressed pulls plus stream backpressure bound expansion in flight.
    const source = new ReadableStream<Uint8Array<ArrayBuffer>>({
      pull(controller) {
        if (offset === compressed.length) {
          controller.close()
          return
        }
        const end = Math.min(offset + 1024, compressed.length)
        controller.enqueue(compressed.subarray(offset, end))
        offset = end
      },
    }, { highWaterMark: 0 })
    const reader = source.pipeThrough(decoder).getReader()
    let chunks = 0
    for (;;) {
      let next: ReadableStreamReadResult<Uint8Array<ArrayBuffer>>
      try {
        next = await reader.read()
      } catch {
        throw new Error('Invalid DEFLATE stream: truncated, malformed, or trailing compressed data. No partial result was kept. Choose an undamaged ZIP.')
      }
      if (next.done) break
      chunks += 1
      if (chunks > 32768 || !accept(next.value)) {
        const message = 'Inflated ZIP output exceeds its declared size, chunk budget, or the 16 MiB limit. No partial result was kept.'
        try {
          await reader.cancel()
        } catch {
          throw new Error(`${message} The decoder also failed while stopping. Choose a smaller entry or an undamaged ZIP.`)
        }
        throw new Error(message)
      }
    }
  }
  if (size !== entry.bytes) throw new Error('Extracted size disagrees with ZIP metadata. No partial result was kept. Choose an undamaged archive.')
  if (((crc ^ 0xffffffff) >>> 0) !== entry.crc) throw new Error('ZIP CRC-32 verification failed. No download was created. Choose an undamaged archive.')
  return new Blob(parts, { type: 'application/octet-stream' })
}

export async function processArchive(operation: ArchiveOperation, onStage: (stage: ArchiveStage) => void): Promise<ArchiveResult> {
  validateArchiveOperation(operation)
  if (operation.tool === 'zip-create') return createZip(operation.files, onStage)
  onStage('reading')
  const bytes = await readSlice(operation.file, 0, operation.file.size)
  onStage('inspecting')
  const directory = inspectZip(bytes)
  const listing = zipListing(directory, operation.page)
  if (operation.action === 'inspect') return { kind: 'listing', listing }
  const entry = directory.entries[operation.entryIndex]
  if (!entry || !listing.entries.some((item) => item.index === entry.index)) {
    throw new Error('Select one regular entry from the displayed page. Inspect the file again.')
  }
  onStage('extracting')
  const blob = await extractEntry(bytes, entry)
  onStage('verifying')
  return { kind: 'extracted', listing, entryIndex: entry.index, filename: entry.name.split('/').at(-1)!, blob }
}
