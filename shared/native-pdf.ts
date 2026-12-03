export const NATIVE_API = '/api/native/v1'
export const NATIVE_HEADER = 'X-Jellybox-Native'
export const PDF_POLICY = 'page-assembly-v1'
export const NATIVE_LIMITS = {
  fileBytes: 16 * 1024 * 1024,
  inputBytes: 32 * 1024 * 1024,
  outputBytes: 32 * 1024 * 1024,
  reservedBytes: 128 * 1024 * 1024,
  files: 8,
  pages: 1000,
  jobs: 2,
  descriptorBytes: 16 * 1024,
  jsonBytes: 2 * 1024 * 1024,
  stderrBytes: 64 * 1024,
  deadlineMs: 30_000,
  expiryMs: 5 * 60_000,
} as const

export type PdfOperation = 'merge' | 'extract' | 'reorder'
export interface NativeJobDescriptor {
  operation: PdfOperation
  inputs: { bytes: number }[]
  pages?: number[]
}

export const NATIVE_ERRORS = {
  invalid_descriptor: { status: 400, message: 'The PDF request is invalid. Check the files and page selection.' },
  invalid_request: { status: 400, message: 'The native request is invalid. Reload Jellybox and try again.' },
  invalid_pages: { status: 422, message: 'Choose existing 1-based pages without duplicates; reorder must include every page exactly once.' },
  unsupported_input: { status: 422, message: 'Encrypted PDFs, forms, widgets, and signatures are unsupported. Use an ordinary unsigned, unencrypted PDF without forms.' },
  invalid_pdf: { status: 422, message: 'A source is not a supported, structurally valid PDF.' },
  input_warning: { status: 422, message: 'qpdf reported PDF warnings or repairs. No result was accepted. Repair the source with a trusted PDF application first.' },
  output_invalid: { status: 500, message: 'The generated PDF failed validation. No result is available.' },
  upload_incomplete: { status: 400, message: 'A PDF upload ended before its declared length. Choose the files and try again.' },
  upload_failed: { status: 400, message: 'The PDF upload failed or exceeded its declared length. No partial result is available.' },
  conflict: { status: 409, message: 'This job action is no longer available. Start a fresh PDF action.' },
  not_ready: { status: 409, message: 'The PDF result is not ready.' },
  job_unavailable: { status: 404, message: 'This job is unavailable, expired, or belongs to another action. A server restart also clears jobs.' },
  expired: { status: 410, message: 'This PDF job expired and its temporary files were removed.' },
  cancelled: { status: 409, message: 'The PDF job was cancelled.' },
  timeout: { status: 408, message: 'The PDF job exceeded its 30-second deadline and was stopped.' },
  resource_limit: { status: 422, message: 'The PDF job exceeded a native resource or output limit and was stopped. Try smaller or simpler PDFs.' },
  capacity: { status: 503, message: 'Both native job slots are occupied. Clear an earlier PDF result or wait for expiry.' },
  cleanup_failed: { status: 503, message: 'Server cleanup could not be confirmed. Native processing is paused; do not assume the temporary files were deleted.' },
  native_unavailable: { status: 503, message: 'Native PDF processing is unavailable. Use the documented Linux container and check server readiness.' },
  host_denied: { status: 421, message: 'Use the documented localhost address for this Jellybox instance.' },
  origin_denied: { status: 403, message: 'Native PDF requests must come from this exact Jellybox origin.' },
  method_not_allowed: { status: 405, message: 'This request method is not supported.' },
  not_found: { status: 404, message: 'Not found.' },
  range_not_satisfiable: { status: 416, message: 'The requested single byte range is not satisfiable.' },
} as const
export type NativeErrorCode = keyof typeof NATIVE_ERRORS
export interface NativeProblem { code: NativeErrorCode; message: string }

export class NativePdfError extends Error {
  constructor(readonly code: NativeErrorCode, message: string = NATIVE_ERRORS[code].message) {
    super(message)
    this.name = 'NativePdfError'
  }
}

export type NativeStage = 'uploading' | 'queued' | 'checking-inputs' | 'assembling' | 'checking-output'
export type NativeJobState = 'staging' | 'queued' | 'running' | 'complete' | 'failed' | 'cancelled' | 'expired'
export interface NativePdfResult {
  bytes: number
  pages: number
  inputPages: number[]
  engineVersion: string
  policy: typeof PDF_POLICY
}
export interface NativeJobStatus {
  id: string
  operation: PdfOperation
  state: NativeJobState
  stage: NativeStage
  deadlineAt: number
  expiresAt?: number
  elapsedMs?: number
  result?: NativePdfResult
  error?: NativeProblem
  cleanupConfirmed?: boolean
}
export interface NativeCreateResponse {
  job: NativeJobStatus
  slots: { id: string; bytes: number }[]
  limits: typeof NATIVE_LIMITS
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
export function isOpaqueId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{32}$/.test(value)
}
export function isNativeErrorCode(value: unknown): value is NativeErrorCode {
  return typeof value === 'string' && Object.hasOwn(NATIVE_ERRORS, value)
}
export function isPdfOperation(value: unknown): value is PdfOperation {
  return value === 'merge' || value === 'extract' || value === 'reorder'
}
function integer(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max
}
function keys(value: Record<string, unknown>, allowed: readonly string[]) {
  return Object.keys(value).every((key) => allowed.includes(key))
}

export function validateDescriptor(value: unknown): NativeJobDescriptor {
  if (!isRecord(value) || !keys(value, ['operation', 'inputs', 'pages']) || !isPdfOperation(value.operation)
    || !Array.isArray(value.inputs) || value.inputs.length > NATIVE_LIMITS.files
    || value.inputs.length < (value.operation === 'merge' ? 2 : 1)
    || (value.operation !== 'merge' && value.inputs.length !== 1)) throw new NativePdfError('invalid_descriptor')
  let total = 0
  const inputs = value.inputs.map((input: unknown) => {
    if (!isRecord(input) || !keys(input, ['bytes']) || !integer(input.bytes, 1, NATIVE_LIMITS.fileBytes)) {
      throw new NativePdfError('invalid_descriptor')
    }
    total += input.bytes
    if (total > NATIVE_LIMITS.inputBytes) throw new NativePdfError('resource_limit')
    return { bytes: input.bytes }
  })
  if (value.operation === 'merge') {
    if (value.pages !== undefined) throw new NativePdfError('invalid_descriptor')
    return { operation: value.operation, inputs }
  }
  if (!Array.isArray(value.pages) || !value.pages.length || value.pages.length > NATIVE_LIMITS.pages) throw new NativePdfError('invalid_pages')
  const pages: number[] = []
  for (const page of value.pages) {
    if (!integer(page, 1, NATIVE_LIMITS.pages)) throw new NativePdfError('invalid_pages')
    pages.push(page)
  }
  if (new Set(pages).size !== pages.length) throw new NativePdfError('invalid_pages')
  return { operation: value.operation, inputs, pages }
}

export function parsePagePlan(text: string, operation: 'extract' | 'reorder'): number[] {
  if (!text.trim() || text.length > 8000) throw new NativePdfError('invalid_pages')
  const terms = text.split(',')
  if (terms.length > NATIVE_LIMITS.pages) throw new NativePdfError('invalid_pages')
  const pages: number[] = []
  for (const term of terms) {
    const match = /^\s*([1-9]\d{0,3})(?:\s*-\s*([1-9]\d{0,3}))?\s*$/.exec(term)
    if (!match || (operation === 'reorder' && match[2] !== undefined)) throw new NativePdfError('invalid_pages')
    const first = Number(match[1])
    const last = Number(match[2] ?? match[1])
    if (last < first || last > NATIVE_LIMITS.pages || pages.length + last - first + 1 > NATIVE_LIMITS.pages) {
      throw new NativePdfError('invalid_pages')
    }
    for (let page = first; page <= last; page += 1) pages.push(page)
  }
  if (new Set(pages).size !== pages.length) throw new NativePdfError('invalid_pages')
  return pages
}

export function validateActualPages(descriptor: NativeJobDescriptor, counts: readonly number[]): number {
  if (counts.length !== descriptor.inputs.length || counts.some((count) => !integer(count, 1, NATIVE_LIMITS.pages))
    || counts.reduce((sum, count) => sum + count, 0) > NATIVE_LIMITS.pages) throw new NativePdfError('resource_limit')
  const count = counts[0]
  if (descriptor.operation === 'merge') return counts.reduce((sum, value) => sum + value, 0)
  if (!count || !descriptor.pages?.length || descriptor.pages.some((page) => page > count)
    || (descriptor.operation === 'reorder' && descriptor.pages.length !== count)) throw new NativePdfError('invalid_pages')
  return descriptor.pages.length
}

export function isNativeResult(value: unknown): value is NativePdfResult {
  return isRecord(value) && integer(value.bytes, 1, NATIVE_LIMITS.outputBytes) && integer(value.pages, 1, NATIVE_LIMITS.pages)
    && Array.isArray(value.inputPages) && value.inputPages.length > 0 && value.inputPages.length <= NATIVE_LIMITS.files
    && value.inputPages.every((page: unknown) => integer(page, 1, NATIVE_LIMITS.pages))
    && value.inputPages.reduce((sum: number, page: number) => sum + page, 0) <= NATIVE_LIMITS.pages
    && typeof value.engineVersion === 'string' && /^[\w.+ -]{1,64}$/.test(value.engineVersion) && value.policy === PDF_POLICY
}
export function isNativeProblem(value: unknown): value is NativeProblem {
  return isRecord(value) && isNativeErrorCode(value.code) && typeof value.message === 'string'
    && value.message.length > 0 && value.message.length <= 512
}
export function isNativeStatus(value: unknown): value is NativeJobStatus {
  return isRecord(value) && isOpaqueId(value.id) && isPdfOperation(value.operation)
    && typeof value.state === 'string' && ['staging', 'queued', 'running', 'complete', 'failed', 'cancelled', 'expired'].includes(value.state)
    && typeof value.stage === 'string' && ['uploading', 'queued', 'checking-inputs', 'assembling', 'checking-output'].includes(value.stage)
    && integer(value.deadlineAt, 1, Number.MAX_SAFE_INTEGER)
    && (value.expiresAt === undefined || integer(value.expiresAt, 1, Number.MAX_SAFE_INTEGER))
    && (value.elapsedMs === undefined || integer(value.elapsedMs, 0, Number.MAX_SAFE_INTEGER))
    && (value.cleanupConfirmed === undefined || typeof value.cleanupConfirmed === 'boolean')
    && (value.error === undefined || isNativeProblem(value.error))
    && (value.state === 'complete' ? isNativeResult(value.result) : value.result === undefined)
}
export function isNativeCreateResponse(value: unknown): value is NativeCreateResponse {
  if (!isRecord(value) || !isRecord(value.limits)) return false
  const limits = value.limits
  return isNativeStatus(value.job) && value.job.state === 'staging'
    && Array.isArray(value.slots) && value.slots.length >= 1 && value.slots.length <= NATIVE_LIMITS.files
    && value.slots.every((slot: unknown) => isRecord(slot) && isOpaqueId(slot.id) && integer(slot.bytes, 1, NATIVE_LIMITS.fileBytes))
    && new Set(value.slots.map((slot: { id: string }) => slot.id)).size === value.slots.length
    && Object.entries(NATIVE_LIMITS).every(([key, limit]) => limits[key] === limit)
}
