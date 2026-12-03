export const ARCHIVE_TOOLS = [
  { id: 'zip-create', name: 'ZIP creator', glyph: '+Z', category: 'Files', description: 'Create a flat ZIP from selected local files, preserving their bytes. No folders or uploads.', action: 'Create ZIP' },
  { id: 'zip-extract', name: 'ZIP extractor', glyph: 'Z-', category: 'Files', description: 'Inspect a bounded ZIP, then download one selected regular file after size and CRC checks.', action: 'Inspect ZIP' },
] as const

export type ArchiveTool = typeof ARCHIVE_TOOLS[number]

export function isArchiveTool(tool: { id: string }): tool is ArchiveTool {
  return ARCHIVE_TOOLS.some((item) => item.id === tool.id)
}
