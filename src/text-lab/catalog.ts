export const TEXT_LAB_TOOLS = [
  { id: 'regex', name: 'Regex tester', glyph: '.*', category: 'Text', description: 'Test a browser ECMAScript pattern against text. Inspect matches, captures, named groups, and UTF-16 positions.', action: 'Test pattern' },
  { id: 'diff', name: 'Line diff', glyph: '+-', category: 'Text', description: 'Compare two texts line by line and export a complete unified patch. Whitespace and final newlines matter.', action: 'Compare text' },
] as const

export type TextLabTool = typeof TEXT_LAB_TOOLS[number]

export function isTextLabTool(tool: { id: string }): tool is TextLabTool {
  return tool.id === 'regex' || tool.id === 'diff'
}
