import { MAX_FILE_BYTES, validateFile } from '../files/core'

export const MAX_ZIP_BYTES = MAX_FILE_BYTES
export const MAX_CREATE_FILES = 50
export const MAX_ZIP_ENTRIES = 200
export const MAX_DECLARED_BYTES = 64 * 1024 * 1024
export const MAX_NAME_BYTES = 1024
export const MAX_NAME_TOTAL_BYTES = 64 * 1024
export const MAX_METADATA_BYTES = 256 * 1024
export const ZIP_PAGE_SIZE = 100

export type ArchiveStage = 'reading' | 'inspecting' | 'compressing' | 'extracting' | 'verifying'
export type ArchiveOperation =
  | { tool: 'zip-create'; files: File[] }
  | { tool: 'zip-extract'; file: File; action: 'inspect'; page: number }
  | { tool: 'zip-extract'; file: File; action: 'extract'; page: number; entryIndex: number }

export interface ArchiveEntry {
  index: number
  name: string
  directory: boolean
  bytes: number
  compressedBytes: number
  method: 0 | 8
}

export interface ArchiveListing {
  entries: ArchiveEntry[]
  page: number
  totalEntries: number
  files: number
  directories: number
  declaredBytes: number
}

export type ArchiveResult =
  | { kind: 'created'; blob: Blob; filename: 'jellybox.zip'; files: number; sourceBytes: number }
  | { kind: 'listing'; listing: ArchiveListing }
  | { kind: 'extracted'; listing: ArchiveListing; entryIndex: number; blob: Blob; filename: string }

export function archiveName(name: string, directory: boolean, flat = false): string {
  if (!name || name.length > MAX_NAME_BYTES || /[\p{Cc}\p{Cf}\\:<>"|?*]/u.test(name)
    || name.startsWith('/') || (directory ? !name.endsWith('/') : name.endsWith('/'))) {
    throw new Error('Unsafe ZIP name. Use relative names without controls, absolute paths, backslashes, or reserved filename characters.')
  }
  const body = directory ? name.slice(0, -1) : name
  const parts = body.split('/')
  if (!body || parts.length > 16 || (flat && parts.length !== 1)) {
    throw new Error('ZIP names must be safe relative paths with at most 16 parts. Creation accepts flat filenames only, not folders.')
  }
  const encoder = new TextEncoder()
  const encoded = encoder.encode(name)
  if (encoded.length > MAX_NAME_BYTES
    || new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(encoded) !== name) {
    throw new Error('ZIP names must contain valid Unicode and at most 1,024 UTF-8 bytes. Rename the file and try again.')
  }
  for (const part of parts) {
    if (!part || part === '.' || part === '..' || part.trim() !== part || part.endsWith('.')
      || encoder.encode(part).length > 255
      || /^(?:con|prn|aux|nul|com[0-9\u00b9\u00b2\u00b3]|lpt[0-9\u00b9\u00b2\u00b3])(?:\.|$)/iu.test(part)) {
      throw new Error('Unsafe ZIP path component. Remove empty, dot, traversal, reserved device, trailing-dot/space, or overlong names.')
    }
  }
  return body.normalize('NFC').toLowerCase()
}

export function validateArchiveNames(entries: readonly { name: string; directory: boolean }[], flat = false) {
  const names: { key: string; directory: boolean }[] = []
  let nameBytes = 0
  for (const entry of entries) {
    const key = archiveName(entry.name, entry.directory, flat)
    nameBytes += new TextEncoder().encode(entry.name).length
    if (nameBytes > MAX_NAME_TOTAL_BYTES) throw new Error('ZIP names exceed the 64 KiB aggregate name budget. Use shorter names.')
    if (names.some((previous) => previous.key === key
      || (!previous.directory && key.startsWith(`${previous.key}/`))
      || (!entry.directory && previous.key.startsWith(`${key}/`)))) {
      throw new Error('Duplicate or colliding ZIP names. Names must remain distinct after NFC normalization and lowercase comparison, including file/folder prefixes.')
    }
    names.push({ key, directory: entry.directory })
  }
}

export function validateArchiveFiles(files: readonly File[] | FileList): File[] {
  if (files.length < 1 || files.length > MAX_CREATE_FILES) throw new Error('Choose between 1 and 50 local files. Folders are not supported.')
  const selected = Array.from(files)
  let bytes = 0
  for (const file of selected) {
    validateFile(file)
    if (file.webkitRelativePath) throw new Error('Folders are not supported. Select individual local files instead.')
    bytes += file.size
    if (bytes > MAX_ZIP_BYTES) throw new Error('Selected files exceed 16 MiB in total. Choose fewer or smaller files.')
  }
  validateArchiveNames(selected.map((file) => ({ name: file.name, directory: false })), true)
  return selected
}

export function validateArchiveOperation(value: unknown): asserts value is ArchiveOperation {
  if (typeof value !== 'object' || value === null || !('tool' in value)) {
    throw new Error('Choose ZIP creator or ZIP extractor.')
  }
  if (value.tool === 'zip-create' && 'files' in value && Array.isArray(value.files)) {
    validateArchiveFiles(value.files)
    return
  }
  if (value.tool !== 'zip-extract' || !('file' in value) || !('action' in value) || !('page' in value)
    || !Number.isInteger(value.page) || typeof value.page !== 'number' || value.page < 0 || value.page > 1
    || (value.action !== 'inspect' && value.action !== 'extract')) {
    throw new Error('Choose Inspect ZIP or select one regular entry to download.')
  }
  validateFile(value.file)
  if (value.action === 'extract' && (!('entryIndex' in value) || typeof value.entryIndex !== 'number'
    || !Number.isInteger(value.entryIndex) || value.entryIndex < 0 || value.entryIndex >= MAX_ZIP_ENTRIES)) {
    throw new Error('Select one regular entry from the current ZIP listing.')
  }
}
