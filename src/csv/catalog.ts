export const CSV_TOOLS = [
  { id: 'csv', name: 'CSV workspace', glyph: 'CSV', category: 'Data', description: 'Profile columns, filter, sort, and deduplicate local CSV or TSV. Preview a bounded table and download the complete result.', action: 'Preview' },
] as const

export type CsvTool = typeof CSV_TOOLS[number]

export function isCsvTool(tool: { id: string }): tool is CsvTool {
  return tool.id === 'csv'
}
