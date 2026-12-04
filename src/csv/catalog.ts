export const CSV_TOOLS = [
  { id: 'csv', name: 'CSV workspace', glyph: 'CSV', category: 'Data', description: 'Profile columns, find duplicate source records, filter, sort, and deduplicate local CSV or TSV. Preview bounded tables and download complete results.', action: 'Preview' },
] as const

export type CsvTool = typeof CSV_TOOLS[number]

export function isCsvTool(tool: { id: string }): tool is CsvTool {
  return tool.id === 'csv'
}
