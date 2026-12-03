import type { LocalWorkerRequest, LocalWorkerResponse } from '../workers/useLocalWorker'
import { MAX_CREATE_FILES, MAX_DECLARED_BYTES, MAX_ZIP_BYTES, MAX_ZIP_ENTRIES, ZIP_PAGE_SIZE, validateArchiveNames } from './model'
import type { ArchiveListing, ArchiveOperation, ArchiveResult, ArchiveStage } from './model'

export type ArchiveWorkerRequest = LocalWorkerRequest<ArchiveOperation>
export type ArchiveWorkerResponse = LocalWorkerResponse<ArchiveResult, ArchiveStage>

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function count(value: unknown, maximum: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= maximum
}

function listing(value: unknown): value is ArchiveListing {
  if (!record(value) || !count(value.totalEntries, MAX_ZIP_ENTRIES) || !count(value.files, value.totalEntries)
    || !count(value.directories, value.totalEntries) || value.files + value.directories !== value.totalEntries
    || !count(value.declaredBytes, MAX_DECLARED_BYTES) || !count(value.page, 1)
    || (value.page > 0 && value.page * ZIP_PAGE_SIZE >= value.totalEntries)
    || !Array.isArray(value.entries) || value.entries.length !== Math.min(ZIP_PAGE_SIZE, value.totalEntries - value.page * ZIP_PAGE_SIZE)) return false
  const page = value.page
  const entries = value.entries
  const names: { name: string; directory: boolean }[] = []
  let files = 0
  let directories = 0
  let bytes = 0
  if (!entries.every((entry: unknown, index) => {
    if (!record(entry) || entry.index !== page * ZIP_PAGE_SIZE + index
      || typeof entry.name !== 'string' || typeof entry.directory !== 'boolean'
      || !count(entry.bytes, MAX_DECLARED_BYTES) || !count(entry.compressedBytes, MAX_ZIP_BYTES)
      || (entry.method !== 0 && entry.method !== 8)
      || (entry.directory && entry.bytes !== 0)
      || (entry.method === 0 && entry.bytes !== entry.compressedBytes)) return false
    files += entry.directory ? 0 : 1
    directories += entry.directory ? 1 : 0
    bytes += entry.bytes
    names.push({ name: entry.name, directory: entry.directory })
    return true
  })) return false
  if (files > value.files || directories > value.directories || bytes > value.declaredBytes
    || (entries.length === value.totalEntries
      && (files !== value.files || directories !== value.directories || bytes !== value.declaredBytes))) return false
  try {
    validateArchiveNames(names)
  } catch {
    return false
  }
  return true
}

function blob(value: unknown, type: string, allowEmpty = true): value is Blob {
  return typeof Blob === 'function' && value instanceof Blob && value.type === type
    && value.size <= MAX_ZIP_BYTES && (allowEmpty || value.size >= 22)
}

function result(value: unknown, tool: string): value is ArchiveResult {
  if (!record(value)) return false
  if (tool === 'zip-create') return value.kind === 'created' && value.filename === 'jellybox.zip'
    && count(value.files, MAX_CREATE_FILES) && value.files > 0 && count(value.sourceBytes, MAX_ZIP_BYTES)
    && blob(value.blob, 'application/zip', false)
  if (tool !== 'zip-extract' || !listing(value.listing)) return false
  if (value.kind === 'listing') return !('blob' in value)
  if (value.kind !== 'extracted' || !count(value.entryIndex, MAX_ZIP_ENTRIES - 1)
    || !blob(value.blob, 'application/octet-stream')) return false
  const entry = value.listing.entries.find((item) => item.index === value.entryIndex)
  return Boolean(entry && !entry.directory && value.blob.size === entry.bytes && value.filename === entry.name.split('/').at(-1))
}

export function isArchiveWorkerResponse(value: unknown): value is ArchiveWorkerResponse {
  if (!record(value) || !count(value.id, Number.MAX_SAFE_INTEGER) || value.id === 0
    || (value.tool !== 'zip-create' && value.tool !== 'zip-extract')) return false
  if (value.kind === 'stage') return typeof value.stage === 'string'
    && ['reading', 'inspecting', 'compressing', 'extracting', 'verifying'].includes(value.stage)
  if (value.kind === 'error') return typeof value.message === 'string' && value.message.length > 0 && value.message.length <= 512
  return value.kind === 'result' && result(value.result, value.tool)
}
