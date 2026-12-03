export const FILE_TOOLS = [
  { id: 'file-inspector', name: 'File inspector', glyph: '0x', category: 'Files', description: 'Inspect local file metadata, signature hints, and the first 256 bytes without uploading.', action: 'Inspect file' },
  { id: 'file-checksum', name: 'File checksum', glyph: '#f', category: 'Files', description: 'Calculate a SHA-256, SHA-384, or SHA-512 checksum of the original file bytes.', action: 'Calculate checksum' },
] as const

export type FileTool = typeof FILE_TOOLS[number]
export type FileToolId = FileTool['id']

export function isFileTool(tool: { id: string }): tool is FileTool {
  return FILE_TOOLS.some((item) => item.id === tool.id)
}
