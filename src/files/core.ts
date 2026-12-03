import { SHA_ALGORITHMS } from '../tools/generate'
import type { ShaAlgorithm } from '../tools/generate'

export const MAX_FILE_BYTES = 16 * 1024 * 1024
export const HEADER_BYTES = 256

export type FileOperation =
  | { tool: 'file-inspector'; file: File }
  | { tool: 'file-checksum'; file: File; algorithm: ShaAlgorithm }

export type FileStage = 'reading-header' | 'inspecting-header' | 'reading-file' | 'hashing'

export interface FileResult {
  text: string
  message: string
}

const FILE_API_ERROR = 'Local files require the browser File, Blob.slice(), and arrayBuffer() APIs. Use a current browser.'
const CRYPTO_ERROR = 'File checksums need Web Crypto in a secure context. Open Jellybox over HTTPS or localhost in a current browser.'

export function validateFile(value: unknown): asserts value is File {
  if (typeof globalThis.File !== 'function' || typeof globalThis.Blob !== 'function') {
    throw new Error(FILE_API_ERROR)
  }
  if (!(value instanceof File)) {
    throw new Error('Select an actual local file, not text, a folder, or another kind of object.')
  }
  if (typeof value.arrayBuffer !== 'function' || typeof value.slice !== 'function'
    || typeof Blob.prototype.arrayBuffer !== 'function' || typeof Blob.prototype.slice !== 'function') {
    throw new Error(FILE_API_ERROR)
  }
  if (!Number.isSafeInteger(value.size) || value.size < 0) {
    throw new Error('The file size must be a finite, safe, nonnegative whole number of bytes. Select the file again.')
  }
  if (value.size > MAX_FILE_BYTES) {
    throw new Error('Files must be at most 16 MiB (16777216 bytes). Choose a smaller file.')
  }
  if (typeof value.name !== 'string' || value.name.length > 1024) {
    throw new Error('The file name must be a string of at most 1024 UTF-16 code units. Rename the file and try again.')
  }
  if (typeof value.type !== 'string' || value.type.length > 255) {
    throw new Error('The declared MIME type must be a string of at most 255 UTF-16 code units. Choose another file.')
  }
  if (!Number.isFinite(value.lastModified) || Number.isNaN(new Date(value.lastModified).getTime())) {
    throw new Error('The file last-modified time is outside the valid Date range. Select the file again.')
  }
}

export function validateFileSelection(files: readonly File[] | FileList): File {
  if (files.length === 0) throw new Error('Select one local file to continue.')
  if (files.length !== 1) throw new Error('Select only one local file; multiple files are not supported.')
  const file = files[0]
  validateFile(file)
  return file
}

function matches(header: Uint8Array, signature: readonly number[], offset = 0): boolean {
  return signature.every((byte, index) => header[offset + index] === byte)
}

export function detectSignature(header: Uint8Array): string {
  if (matches(header, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'PNG'
  if (matches(header, [0xff, 0xd8, 0xff])) return 'JPEG'
  if (matches(header, [0x47, 0x49, 0x46, 0x38, 0x37, 0x61])) return 'GIF87a'
  if (matches(header, [0x47, 0x49, 0x46, 0x38, 0x39, 0x61])) return 'GIF89a'
  if (matches(header, [0x25, 0x50, 0x44, 0x46, 0x2d])) return 'PDF'
  if (matches(header, [0x50, 0x4b, 0x03, 0x04])
    || matches(header, [0x50, 0x4b, 0x05, 0x06])
    || matches(header, [0x50, 0x4b, 0x07, 0x08])) return 'ZIP'
  if (matches(header, [0x1f, 0x8b, 0x08])) return 'gzip'
  if (matches(header, [0x52, 0x49, 0x46, 0x46])) {
    if (matches(header, [0x57, 0x45, 0x42, 0x50], 8)) return 'WebP'
    if (matches(header, [0x57, 0x41, 0x56, 0x45], 8)) return 'WAV'
  }
  return 'Unknown'
}

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

function hexDump(header: Uint8Array): string {
  const bounded = header.subarray(0, HEADER_BYTES)
  const lines: string[] = []
  for (let offset = 0; offset < bounded.length; offset += 16) {
    const line = bounded.subarray(offset, offset + 16)
    const hexadecimal = Array.from(line, (byte) => byte.toString(16).padStart(2, '0')).join(' ')
    const ascii = Array.from(line, (byte) => byte >= 0x20 && byte <= 0x7e ? String.fromCharCode(byte) : '.').join('')
    lines.push(`${offset.toString(16).padStart(4, '0')}  ${hexadecimal.padEnd(47, ' ')}  |${ascii}|`)
  }
  return lines.join('\n') || '(empty)'
}

function boundedResult(text: string, message: string): FileResult {
  if (text.length > 8192) {
    throw new Error('The file report exceeds its 8192-code-unit limit. Choose a file with shorter metadata and try again.')
  }
  return { text, message }
}

export async function processFile(
  operation: FileOperation,
  onStage: (stage: FileStage) => void,
): Promise<FileResult> {
  if (!operation || (operation.tool !== 'file-inspector' && operation.tool !== 'file-checksum')) {
    throw new Error('Choose File inspector or File checksum.')
  }
  const { file } = operation
  validateFile(file)

  if (operation.tool === 'file-inspector') {
    onStage('reading-header')
    let header: Uint8Array
    try {
      header = new Uint8Array(await file.slice(0, HEADER_BYTES).arrayBuffer()).subarray(0, HEADER_BYTES)
    } catch {
      throw new Error('Unable to read the file header. Select the file again and retry in a current browser.')
    }
    onStage('inspecting-header')
    const text = [
      `File name: ${JSON.stringify(file.name)}`,
      `Size: ${file.size} bytes`,
      `Last modified: ${new Date(file.lastModified).toISOString()}`,
      `Declared MIME: ${file.type || 'Not supplied'}`,
      `Detected signature: ${detectSignature(header)}`,
      'Signature matches are hints, not proof of a valid, complete file format.',
      `Header bytes: ${header.byteLength} (maximum ${HEADER_BYTES})`,
      'Hex / ASCII:',
      hexDump(header),
    ].join('\n')
    return boundedResult(text, `Inspected ${header.byteLength} header bytes locally. Signature matches are hints, not complete format validation.`)
  }

  const { algorithm } = operation
  if (!SHA_ALGORITHMS.includes(algorithm)) throw new Error('Choose SHA-256, SHA-384, or SHA-512 for file checksums.')
  const subtle = globalThis.crypto?.subtle
  if (globalThis.isSecureContext === false || typeof subtle?.digest !== 'function') throw new Error(CRYPTO_ERROR)

  onStage('reading-file')
  let bytes: ArrayBuffer
  try {
    bytes = await file.arrayBuffer()
  } catch {
    throw new Error('Unable to read the file. Select it again and retry; it may have changed or access may have been lost.')
  }
  onStage('hashing')
  let text: string
  try {
    text = hex(new Uint8Array(await subtle.digest(algorithm, bytes)))
  } catch {
    throw new Error('Unable to compute the file checksum. Retry in a current browser over HTTPS or localhost.')
  }
  return boundedResult(text, `${algorithm} checksum of ${bytes.byteLength} raw bytes (not re-encoded text).`)
}
