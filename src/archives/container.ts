import {
  MAX_DECLARED_BYTES, MAX_METADATA_BYTES, MAX_NAME_BYTES, MAX_ZIP_BYTES, MAX_ZIP_ENTRIES,
  ZIP_PAGE_SIZE, validateArchiveNames,
} from './model'
import type { ArchiveEntry, ArchiveListing } from './model'

export interface ZipEntry extends ArchiveEntry {
  crc: number
  dataOffset: number
}

export interface ZipDirectory {
  entries: ZipEntry[]
  declaredBytes: number
}

const LOCAL = 0x04034b50
const CENTRAL = 0x02014b50
const END = 0x06054b50
const DESCRIPTOR = 0x08074b50

export function inspectZip(bytes: Uint8Array<ArrayBuffer>): ZipDirectory {
  if (bytes.length > MAX_ZIP_BYTES) throw new Error('ZIP input must be at most 16 MiB. Choose a smaller archive.')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  function range(start: number, length: number, end = bytes.length) {
    if (!Number.isSafeInteger(start) || start < 0 || length < 0 || end > bytes.length || start + length > end) {
      throw new Error('Truncated or overlapping ZIP structure. Choose a complete, standard ZIP file.')
    }
  }
  const u16 = (offset: number) => view.getUint16(offset, true)
  const u32 = (offset: number) => view.getUint32(offset, true)
  let end = -1
  for (let offset = bytes.length - 22; offset >= Math.max(0, bytes.length - 65557); offset -= 1) {
    if (u32(offset) === END && offset + 22 + u16(offset + 20) === bytes.length) {
      end = offset
      break
    }
  }
  if (end < 0) throw new Error('No complete ZIP end record. Other archive formats, trailing bytes, and truncated ZIPs are not supported.')
  const count = u16(end + 10)
  const centralSize = u32(end + 12)
  const centralStart = u32(end + 16)
  if (count === 0xffff || centralSize === 0xffffffff || centralStart === 0xffffffff
    || (end >= 20 && u32(end - 20) === 0x07064b50)) {
    throw new Error('ZIP64 archives are not supported. Use a standard ZIP within the displayed limits.')
  }
  if (u16(end + 4) || u16(end + 6) || u16(end + 8) !== count) {
    throw new Error('Split or multidisk ZIPs are not supported. Choose one complete, single-disk archive.')
  }
  if (count > MAX_ZIP_ENTRIES) throw new Error('This ZIP has more than 200 entries, including directories. Use a smaller archive.')
  if (u16(end + 20) > 4096) throw new Error('The ZIP comment exceeds 4,096 bytes. Remove long comments and try again.')
  range(centralStart, centralSize, end)
  if (centralStart + centralSize !== end) throw new Error('ZIP directory offsets disagree. Self-extracting, ZIP64, and extended containers are not supported.')
  let metadata = 22 + u16(end + 20)
  function extra(start: number, size: number) {
    if (size > 4096) throw new Error('ZIP extra fields exceed 4,096 bytes per header. Use a simpler ZIP.')
    let fields = 0
    for (let offset = start; offset < start + size;) {
      range(offset, 4, start + size)
      const id = u16(offset)
      const length = u16(offset + 2)
      range(offset + 4, length, start + size)
      if (id === 1) throw new Error('ZIP64 extra fields are not supported.')
      if (id === 0x9901 || id === 0x0017) throw new Error('Encrypted ZIP entries are not supported. Choose an unencrypted archive.')
      if (id === 0x7075 || id === 0x6375) throw new Error('Legacy Unicode-name override fields are not supported. Re-save names as flagged UTF-8.')
      fields += 1
      if (fields > 64) throw new Error('This ZIP has too many extra metadata fields. Use a simpler ZIP.')
      offset += 4 + length
    }
  }
  function addMetadata(size: number) {
    metadata += size
    if (metadata > MAX_METADATA_BYTES) throw new Error('ZIP metadata exceeds the 256 KiB budget. Use shorter names, comments, or extra fields.')
  }
  const entries: (ZipEntry & { localOffset: number; flags: number; version: number; stamp: number; rawName: Uint8Array<ArrayBuffer> })[] = []
  let offset = centralStart
  let declaredBytes = 0
  for (let index = 0; index < count; index += 1) {
    range(offset, 46, end)
    if (u32(offset) !== CENTRAL) throw new Error('Invalid ZIP central directory. Choose a complete, standard ZIP.')
    const version = u16(offset + 6)
    const flags = u16(offset + 8)
    const method = u16(offset + 10)
    const compressedBytes = u32(offset + 20)
    const size = u32(offset + 24)
    const nameSize = u16(offset + 28)
    const extraSize = u16(offset + 30)
    const commentSize = u16(offset + 32)
    const attributes = u32(offset + 38)
    const localOffset = u32(offset + 42)
    if (compressedBytes === 0xffffffff || size === 0xffffffff || localOffset === 0xffffffff || version === 45) {
      throw new Error('ZIP64 entries are not supported.')
    }
    if (u16(offset + 34)) throw new Error('Split or multidisk ZIP entries are not supported.')
    if (flags & 0x2041) throw new Error('Encrypted ZIP entries are not supported. Choose an unencrypted archive.')
    if ((flags & ~0x080e) || (method === 0 && (flags & 6)) || version > 20 || (method !== 0 && method !== 8)) {
      throw new Error('Unsupported ZIP compression or flags. Only standard stored and DEFLATE entries are supported.')
    }
    if (!nameSize || nameSize > MAX_NAME_BYTES || commentSize > 1024) {
      throw new Error('ZIP names must be 1-1,024 bytes and entry comments at most 1,024 bytes. Use shorter metadata.')
    }
    range(offset + 46, nameSize + extraSize + commentSize, end)
    addMetadata(46 + nameSize + extraSize + commentSize)
    extra(offset + 46 + nameSize, extraSize)
    const rawName = bytes.subarray(offset + 46, offset + 46 + nameSize)
    if (!(flags & 0x0800) && rawName.some((byte) => byte >= 128)) {
      throw new Error('Legacy ZIP names must be ASCII. Re-save non-ASCII names with the ZIP UTF-8 flag; no guessed encoding or replacement characters are used.')
    }
    let name: string
    try {
      name = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(rawName)
    } catch {
      throw new Error('A ZIP name is not valid UTF-8. Re-save the archive with valid, flagged UTF-8 names.')
    }
    const directory = name.endsWith('/')
    const modeType = (attributes >>> 16) & 0xf000
    if (modeType !== 0 && modeType !== 0x8000 && modeType !== 0x4000) {
      throw new Error('Symlinks and special-file entries are not supported. Choose an archive containing only regular files and directories.')
    }
    if ((modeType === 0x4000 || Boolean(attributes & 0x10)) && !directory
      || (modeType === 0x8000 && directory) || (attributes & 8)
      || (directory && (size !== 0 || u32(offset + 16) !== 0))) {
      throw new Error('ZIP file/directory metadata disagrees. Choose a standard archive of regular files and empty directory entries.')
    }
    if (method === 0 && compressedBytes !== size) throw new Error('Stored ZIP entry sizes disagree. Choose an undamaged archive.')
    declaredBytes += size
    if (declaredBytes > MAX_DECLARED_BYTES) throw new Error('This ZIP declares more than 64 MiB uncompressed in total. Use a smaller archive.')
    entries.push({
      index, name, directory, bytes: size, compressedBytes, method,
      crc: u32(offset + 16), dataOffset: 0, localOffset, flags, version,
      stamp: u32(offset + 12), rawName,
    })
    offset += 46 + nameSize + extraSize + commentSize
  }
  if (offset !== end) throw new Error('ZIP directory length/count mismatch. Extra directory records are not supported.')
  validateArchiveNames(entries)
  const physical = [...entries].sort((a, b) => a.localOffset - b.localOffset)
  if ((physical[0]?.localOffset ?? centralStart) !== 0) throw new Error('Prepended or self-extracting ZIP data is not supported. Choose a plain ZIP.')
  for (let index = 0; index < physical.length; index += 1) {
    const entry = physical[index]!
    const start = entry.localOffset
    const boundary = physical[index + 1]?.localOffset ?? centralStart
    range(start, 30, boundary)
    if (u32(start) !== LOCAL || u16(start + 4) !== entry.version || u16(start + 6) !== entry.flags
      || u16(start + 8) !== entry.method || u32(start + 10) !== entry.stamp) {
      throw new Error('ZIP local headers disagree with the directory. Choose an undamaged standard ZIP.')
    }
    const nameSize = u16(start + 26)
    const extraSize = u16(start + 28)
    range(start + 30, nameSize + extraSize, boundary)
    addMetadata(30 + nameSize + extraSize)
    if (nameSize !== entry.rawName.length
      || !entry.rawName.every((byte, position) => bytes[start + 30 + position] === byte)) {
      throw new Error('ZIP local and directory names disagree. Choose an undamaged archive.')
    }
    extra(start + 30 + nameSize, extraSize)
    entry.dataOffset = start + 30 + nameSize + extraSize
    range(entry.dataOffset, entry.compressedBytes, boundary)
    const dataEnd = entry.dataOffset + entry.compressedBytes
    const expected = [entry.crc, entry.compressedBytes, entry.bytes]
    for (let field = 0; field < 3; field += 1) {
      const actual = u32(start + 14 + field * 4)
      if (actual !== expected[field] && (!(entry.flags & 8) || actual !== 0)) {
        throw new Error('ZIP local CRC or size disagrees with the directory. Choose an undamaged archive.')
      }
    }
    if (entry.flags & 8) {
      const length = boundary - dataEnd
      const descriptorOffset = length === 16 && u32(dataEnd) === DESCRIPTOR ? dataEnd + 4 : dataEnd
      if ((length !== 12 && length !== 16) || (length === 16 && descriptorOffset === dataEnd)
        || expected.some((value, field) => u32(descriptorOffset + field * 4) !== value)) {
        throw new Error('ZIP data descriptor CRC or sizes disagree. Choose an undamaged standard ZIP.')
      }
    } else if (dataEnd !== boundary) {
      throw new Error('ZIP entry ranges overlap or contain unexplained data. Choose a plain, undamaged ZIP.')
    }
  }
  return { entries, declaredBytes }
}

export function zipListing(directory: ZipDirectory, page: number): ArchiveListing {
  const { entries, declaredBytes } = directory
  if (page !== 0 && page * ZIP_PAGE_SIZE >= entries.length) throw new Error('This ZIP listing page no longer exists. Inspect the file again.')
  return {
    entries: entries.slice(page * ZIP_PAGE_SIZE, (page + 1) * ZIP_PAGE_SIZE)
      .map(({ index, name, directory: isDirectory, bytes, compressedBytes, method }) => ({
        index, name, directory: isDirectory, bytes, compressedBytes, method,
      })),
    page, totalEntries: entries.length, files: entries.filter((entry) => !entry.directory).length,
    directories: entries.filter((entry) => entry.directory).length, declaredBytes,
  }
}
