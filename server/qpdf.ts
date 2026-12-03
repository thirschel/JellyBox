import { constants } from 'node:fs'
import { lstat, open } from 'node:fs/promises'
import {
  isRecord, NATIVE_LIMITS, NativePdfError, PDF_POLICY, validateActualPages, validateDescriptor,
} from '../shared/native-pdf.js'
import type { NativeErrorCode } from '../shared/native-pdf.js'
import type { NativePdfAdapter } from './adapter.js'
import { assertNativeActive, runQpdfProcess } from './process.js'
import type { NativeProcessContext, QpdfCommand } from './process.js'

const ENGINE_VERSION = '12.2.0'
const MAX_JSON_DEPTH = 64
const MAX_JSON_NODES = 100_000
const PDF_SIGNATURE = Buffer.from('%PDF-', 'ascii')
const PROHIBITED_KEYS = new Set([
  '/AcroForm', '/XFA', '/SigFlags', '/ByteRange', '/Perms', '/DocMDP', '/FieldMDP', '/UR3', '/DSS', '/VRI',
])
const SIGNATURE_TYPES = new Set(['/Sig', '/DocTimeStamp', '/SigRef', '/SigFieldLock', '/SV'])
const FIELD_TYPES = new Set(['/Btn', '/Tx', '/Ch', '/Sig'])
const SIGNATURE_FILTERS = new Set(['/Adobe.PPKLite', '/Entrust.PPKEF', '/CICI.SignIt', '/VeriSign.PPKVS'])
const SIGNATURE_SUBFILTERS = new Set([
  '/adbe.x509.rsa_sha1', '/adbe.pkcs7.detached', '/adbe.pkcs7.sha1', '/ETSI.CAdES.detached', '/ETSI.RFC3161',
])
const REMOVED_CATALOG_KEYS = new Set([
  '/Metadata', '/Outlines', '/PageLabels', '/Names', '/AF', '/StructTreeRoot', '/MarkInfo', '/OpenAction', '/AA',
])
let runtimeVersion: string | undefined
let runtimeCheck: Promise<void> | undefined

export function assertNativeRuntime(): Promise<void> {
  runtimeCheck ??= (async () => {
    try {
      const result = await runQpdfProcess({ kind: 'version' }, {
        signal: new AbortController().signal,
        deadline: performance.now() + 5000,
      })
      if (result.code !== 0 || result.stderr.length
        || !/^qpdf version 12\.2\.0\r?\n/.test(result.stdout.toString('utf8'))) throw new NativePdfError('native_unavailable')
      runtimeVersion = ENGINE_VERSION
    } catch (error) {
      throw new NativePdfError(error instanceof NativePdfError && error.code === 'cleanup_failed' ? 'cleanup_failed' : 'native_unavailable')
    }
  })()
  return runtimeCheck
}

function reference(value: unknown): value is `${number} ${number} R` {
  if (typeof value !== 'string' || !/^[1-9]\d{0,9} (?:0|[1-9]\d{0,4}) R$/.test(value)) return false
  const [object, generation] = value.split(' ')
  return Number(object) <= 2_147_483_647 && Number(generation) <= 65_535
}

function canonicalName(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  if (value.startsWith('/')) return value
  if (value.startsWith('n:/') && !/#(?![a-fA-F0-9]{2})/.test(value)) {
    return value.slice(2).replace(/#([a-fA-F0-9]{2})/g, (_match, byte: string) => String.fromCharCode(Number.parseInt(byte, 16)))
  }
  return undefined
}

function inspectJson(bytes: Buffer, output: boolean): number {
  if (bytes.length > NATIVE_LIMITS.jsonBytes) throw new NativePdfError('resource_limit')
  let document: unknown
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    let depth = 0
    let quoted = false
    let escaped = false
    for (const character of text) {
      if (quoted) {
        if (escaped) escaped = false
        else if (character === '\\') escaped = true
        else if (character === '"') quoted = false
      } else if (character === '"') quoted = true
      else if (character === '[' || character === '{') {
        depth += 1
        if (depth > MAX_JSON_DEPTH) throw new NativePdfError('resource_limit')
      } else if (character === ']' || character === '}') depth -= 1
    }
    document = JSON.parse(text) as unknown
  } catch (error) {
    throw new NativePdfError(error instanceof NativePdfError ? error.code : 'invalid_pdf')
  }
  const pending: { value: unknown; depth: number }[] = [{ value: document, depth: 0 }]
  let nodes = 0
  while (pending.length) {
    const item = pending.pop()!
    nodes += 1
    if (nodes > MAX_JSON_NODES || item.depth > MAX_JSON_DEPTH) throw new NativePdfError('resource_limit')
    if (typeof item.value === 'number' && !Number.isFinite(item.value)) throw new NativePdfError('invalid_pdf')
    const values = Array.isArray(item.value) ? item.value : isRecord(item.value) ? Object.values(item.value) : []
    if (nodes + pending.length + values.length > MAX_JSON_NODES) throw new NativePdfError('resource_limit')
    for (const value of values) pending.push({ value, depth: item.depth + 1 })
  }
  if (!isRecord(document) || document.version !== 2 || !Array.isArray(document.qpdf) || document.qpdf.length !== 2
    || !isRecord(document.qpdf[0]) || document.qpdf[0].jsonversion !== 2
    || typeof document.qpdf[0].pdfversion !== 'string' || !/^(?:1\.\d|2\.0)$/.test(document.qpdf[0].pdfversion)
    || typeof document.qpdf[0].calledgetallpages !== 'boolean'
    || typeof document.qpdf[0].pushedinheritedpageresources !== 'boolean'
    || !Number.isSafeInteger(document.qpdf[0].maxobjectid) || Number(document.qpdf[0].maxobjectid) < 1
    || !isRecord(document.qpdf[1]) || !Array.isArray(document.pages) || !isRecord(document.acroform)
    || typeof document.acroform.hasacroform !== 'boolean' || typeof document.acroform.needappearances !== 'boolean'
    || !Array.isArray(document.acroform.fields)) throw new NativePdfError('invalid_pdf')
  if (document.pages.length > NATIVE_LIMITS.pages) throw new NativePdfError('resource_limit')
  if (!document.pages.length) throw new NativePdfError('invalid_pdf')
  if (document.acroform.hasacroform || document.acroform.needappearances || document.acroform.fields.length) {
    throw new NativePdfError('unsupported_input')
  }

  const objects = new Map<string, unknown>()
  const dictionaries: Record<string, unknown>[] = []
  const canonicalDictionaries = new WeakMap<object, Record<string, unknown>>()
  const pdfValues: unknown[] = []
  let trailer: unknown
  for (const [key, wrapper] of Object.entries(document.qpdf[1])) {
    if (!isRecord(wrapper) || Object.keys(wrapper).length !== 1
      || (key !== 'trailer' && (!key.startsWith('obj:') || !reference(key.slice(4))))) throw new NativePdfError('invalid_pdf')
    let value: unknown
    if (Object.hasOwn(wrapper, 'value')) value = wrapper.value
    else if (isRecord(wrapper.stream) && Object.keys(wrapper.stream).length === 1 && isRecord(wrapper.stream.dict)) value = wrapper.stream.dict
    else throw new NativePdfError('invalid_pdf')
    if (key === 'trailer') {
      if (!Object.hasOwn(wrapper, 'value') || !isRecord(value)) throw new NativePdfError('invalid_pdf')
      trailer = value
    } else objects.set(key.slice(4), value)
    pdfValues.push(value)
  }
  while (pdfValues.length) {
    const value = pdfValues.pop()
    if (isRecord(value)) {
      const dictionary: Record<string, unknown> = Object.create(null) as Record<string, unknown>
      canonicalDictionaries.set(value, dictionary)
      dictionaries.push(dictionary)
      for (const [key, child] of Object.entries(value)) {
        const name = canonicalName(key)
        if (name === undefined || Object.hasOwn(dictionary, name)) throw new NativePdfError('invalid_pdf')
        dictionary[name] = child
        pdfValues.push(child)
      }
    } else if (Array.isArray(value)) {
      for (const child of value) pdfValues.push(child)
    }
    else if (typeof value === 'string') {
      if (canonicalName(value) === undefined && !reference(value) && !value.startsWith('u:')
        && !(value.startsWith('b:') && /^(?:[a-fA-F0-9]{2})*$/.test(value.slice(2)))) throw new NativePdfError('invalid_pdf')
    } else if (value !== null && typeof value !== 'boolean' && typeof value !== 'number') throw new NativePdfError('invalid_pdf')
  }
  const resolve = (initial: unknown): unknown => {
    let value = initial
    const seen = new Set<string>()
    while (reference(value)) {
      if (seen.has(value)) throw new NativePdfError('invalid_pdf')
      if (seen.size >= MAX_JSON_DEPTH) throw new NativePdfError('resource_limit')
      seen.add(value)
      value = objects.get(value) ?? null
    }
    return value
  }
  const nameOf = (value: unknown) => canonicalName(resolve(value))
  const dictionaryOf = (value: unknown) => {
    const resolved = resolve(value)
    return isRecord(resolved) ? canonicalDictionaries.get(resolved) : undefined
  }
  for (const dictionary of dictionaries) {
    if (Object.keys(dictionary).some((key) => PROHIBITED_KEYS.has(key))
      || SIGNATURE_TYPES.has(nameOf(dictionary['/Type']) ?? '')
      || nameOf(dictionary['/Subtype']) === '/Widget'
      || FIELD_TYPES.has(nameOf(dictionary['/FT']) ?? '')
      || SIGNATURE_FILTERS.has(nameOf(dictionary['/Filter']) ?? '')
      || SIGNATURE_SUBFILTERS.has(nameOf(dictionary['/SubFilter']) ?? '')
      || ['/DocMDP', '/FieldMDP', '/UR', '/UR3'].includes(nameOf(dictionary['/TransformMethod']) ?? '')) {
      throw new NativePdfError('unsupported_input')
    }
  }
  const trailerDictionary = dictionaryOf(trailer)
  if (!trailerDictionary) throw new NativePdfError('invalid_pdf')
  if (Object.hasOwn(trailerDictionary, '/Encrypt')) throw new NativePdfError('unsupported_input')
  const catalog = dictionaryOf(trailerDictionary['/Root'])
  if (!catalog || nameOf(catalog['/Type']) !== '/Catalog'
    || nameOf(dictionaryOf(catalog['/Pages'])?.['/Type']) !== '/Pages') throw new NativePdfError('invalid_pdf')
  if (output && (Object.hasOwn(trailerDictionary, '/Info')
    || Object.keys(catalog).some((key) => REMOVED_CATALOG_KEYS.has(key)))) throw new NativePdfError('output_invalid')
  const pageObjects = new Set<string>()
  for (const [index, page] of document.pages.entries()) {
    if (!isRecord(page) || !reference(page.object) || page.pageposfrom1 !== index + 1
      || pageObjects.has(page.object) || nameOf(dictionaryOf(page.object)?.['/Type']) !== '/Page') {
      throw new NativePdfError('invalid_pdf')
    }
    pageObjects.add(page.object)
  }
  return document.pages.length
}

interface FileIdentity { dev: number; ino: number; bytes: number }

async function verifyFile(
  path: string, context: NativeProcessContext, output: boolean, expectedBytes?: number, identity?: FileIdentity,
): Promise<FileIdentity> {
  const invalid = output ? 'output_invalid' : 'invalid_pdf'
  try {
    assertNativeActive(context)
    const pathInfo = await lstat(path)
    assertNativeActive(context)
    if (!pathInfo.isFile() || pathInfo.nlink !== 1) throw new NativePdfError(invalid)
    const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    try {
      const info = await handle.stat()
      if (!info.isFile() || info.nlink !== 1 || info.ino !== pathInfo.ino || info.dev !== pathInfo.dev
        || (identity !== undefined && (info.ino !== identity.ino || info.dev !== identity.dev))) throw new NativePdfError(invalid)
      if (info.size > (output ? NATIVE_LIMITS.outputBytes : NATIVE_LIMITS.fileBytes)) throw new NativePdfError('resource_limit')
      if (info.size < PDF_SIGNATURE.length || (expectedBytes !== undefined && info.size !== expectedBytes)) throw new NativePdfError(invalid)
      const signature = Buffer.alloc(PDF_SIGNATURE.length)
      const { bytesRead } = await handle.read(signature, 0, signature.length, 0)
      if (bytesRead !== signature.length || !signature.equals(PDF_SIGNATURE)) throw new NativePdfError(invalid)
      assertNativeActive(context)
      return { dev: info.dev, ino: info.ino, bytes: info.size }
    } finally {
      await handle.close()
    }
  } catch (error) {
    throw new NativePdfError(error instanceof NativePdfError ? error.code : invalid)
  }
}

async function reserveOutput(path: string, context: NativeProcessContext): Promise<FileIdentity> {
  try {
    assertNativeActive(context)
    // Reserve a fresh inode before qpdf opens its destination; never overwrite a pre-existing result.
    const handle = await open(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600)
    try {
      const info = await handle.stat()
      if (!info.isFile() || info.nlink !== 1 || info.size !== 0) throw new NativePdfError('output_invalid')
      assertNativeActive(context)
      return { dev: info.dev, ino: info.ino, bytes: 0 }
    } finally {
      await handle.close()
    }
  } catch (error) {
    throw new NativePdfError(error instanceof NativePdfError ? error.code : 'output_invalid')
  }
}

async function checked(command: QpdfCommand, context: NativeProcessContext, invalid: NativeErrorCode): Promise<Buffer> {
  const result = await runQpdfProcess(command, context)
  assertNativeActive(context)
  if (result.code === 3 || (result.code === 0 && result.stderr.length)) throw new NativePdfError('input_warning')
  if (result.code !== 0) throw new NativePdfError(invalid)
  return result.stdout
}

async function inspect(path: string, context: NativeProcessContext, output: boolean): Promise<number> {
  const bytes = await checked({ kind: 'inspect', inputPath: path }, context, output ? 'output_invalid' : 'invalid_pdf')
  try {
    const pages = inspectJson(bytes, output)
    assertNativeActive(context)
    return pages
  } catch (error) {
    const code = error instanceof NativePdfError ? error.code : 'invalid_pdf'
    throw new NativePdfError(output && (code === 'invalid_pdf' || code === 'unsupported_input') ? 'output_invalid' : code)
  }
}

export const runQpdfJob: NativePdfAdapter = async (request) => {
  try {
    assertNativeActive(request)
    if (runtimeVersion === undefined) throw new NativePdfError('native_unavailable')
    const descriptor = validateDescriptor(request.descriptor)
    if (request.inputPaths.length !== descriptor.inputs.length || new Set(request.inputPaths).size !== request.inputPaths.length
      || request.inputPaths.includes(request.outputPath)) throw new NativePdfError('invalid_request')
    const inputPaths = [...request.inputPaths]
    const outputPath = request.outputPath
    request.onStage('checking-inputs')
    const inputFiles: FileIdentity[] = []
    for (const [index, path] of inputPaths.entries()) inputFiles.push(await verifyFile(path, request, false, descriptor.inputs[index]!.bytes))
    const inputPages: number[] = []
    for (const path of inputPaths) {
      const encryption = await runQpdfProcess({ kind: 'encryption', inputPath: path }, request)
      assertNativeActive(request)
      if (encryption.code === 3) throw new NativePdfError('input_warning')
      if (encryption.code === 0) throw new NativePdfError('unsupported_input')
      // Unlike other qpdf commands, --is-encrypted returns 2 for an unencrypted file.
      if (encryption.code !== 2) throw new NativePdfError('invalid_pdf')
      await checked({ kind: 'check', inputPath: path }, request, 'invalid_pdf')
      if (encryption.stdout.length || encryption.stderr.length) throw new NativePdfError('invalid_pdf')
      inputPages.push(await inspect(path, request, false))
      if (inputPages.reduce((sum, pages) => sum + pages, 0) > NATIVE_LIMITS.pages) throw new NativePdfError('resource_limit')
    }
    const pages = validateActualPages(descriptor, inputPages)
    for (const [index, path] of inputPaths.entries()) await verifyFile(path, request, false, inputFiles[index]!.bytes, inputFiles[index])
    request.onStage('assembling')
    const outputIdentity = await reserveOutput(outputPath, request)
    await checked({
      kind: 'assemble',
      sources: inputPaths.map((inputPath, index) => ({
        inputPath,
        pages: descriptor.operation === 'merge' ? Array.from({ length: inputPages[index]! }, (_value, page) => page + 1) : descriptor.pages!,
      })),
      outputPath,
    }, request, 'output_invalid')
    request.onStage('checking-output')
    const outputFile = await verifyFile(outputPath, request, true, undefined, outputIdentity)
    await checked({ kind: 'check', inputPath: outputPath }, request, 'output_invalid')
    if (await inspect(outputPath, request, true) !== pages) throw new NativePdfError('output_invalid')
    await verifyFile(outputPath, request, true, outputFile.bytes, outputIdentity)
    assertNativeActive(request)
    return { bytes: outputFile.bytes, pages, inputPages, engineVersion: runtimeVersion, policy: PDF_POLICY }
  } catch (error) {
    throw new NativePdfError(error instanceof NativePdfError ? error.code : 'native_unavailable')
  }
}
