import type { FileOperation, FileResult, FileStage } from './core'

export type FileWorkerRequest = FileOperation & { id: number }
export type FileWorkerResponse = (
  | { kind: 'stage'; stage: FileStage }
  | { kind: 'result'; result: FileResult }
  | { kind: 'error'; message: string }
) & { id: number; tool: FileOperation['tool'] }

export function isFileWorkerResponse(value: unknown): value is FileWorkerResponse {
  if (typeof value !== 'object' || value === null
    || !('id' in value) || typeof value.id !== 'number' || !Number.isSafeInteger(value.id) || value.id < 1
    || !('tool' in value) || (value.tool !== 'file-inspector' && value.tool !== 'file-checksum')
    || !('kind' in value)) return false

  switch (value.kind) {
    case 'stage':
      return 'stage' in value && (value.tool === 'file-inspector'
        ? value.stage === 'reading-header' || value.stage === 'inspecting-header'
        : value.stage === 'reading-file' || value.stage === 'hashing')
    case 'result':
      return 'result' in value && typeof value.result === 'object' && value.result !== null
        && 'text' in value.result && typeof value.result.text === 'string' && value.result.text.length <= 8192
        && 'message' in value.result && typeof value.result.message === 'string' && value.result.message.length <= 1024
    case 'error':
      return 'message' in value && typeof value.message === 'string' && value.message.length > 0 && value.message.length <= 512
    default:
      return false
  }
}
