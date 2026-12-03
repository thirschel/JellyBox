import type { PdfOperation } from '../../shared/native-pdf'

export const NATIVE_PDF_TOOLS = [
  { id: 'pdf-merge', operation: 'merge', name: 'PDF merge', glyph: 'PDF+', category: 'Native PDF (server)', description: 'Combine an explicitly ordered list of 2-8 PDFs into one PDF on this server.', action: 'Merge PDFs on server' },
  { id: 'pdf-extract', operation: 'extract', name: 'PDF extract', glyph: 'PDF/', category: 'Native PDF (server)', description: 'Extract chosen 1-based pages and forward ranges into one PDF on this server.', action: 'Extract pages on server' },
  { id: 'pdf-reorder', operation: 'reorder', name: 'PDF reorder', glyph: 'PDF↕', category: 'Native PDF (server)', description: 'Reorder one PDF with an exact permutation of every page on this server.', action: 'Reorder pages on server' },
] as const satisfies readonly { id: string; operation: PdfOperation; name: string; glyph: string; category: string; description: string; action: string }[]

export type NativePdfTool = typeof NATIVE_PDF_TOOLS[number]

export function isNativePdfTool(tool: { id: string }): tool is NativePdfTool {
  return NATIVE_PDF_TOOLS.some((item) => item.id === tool.id)
}
