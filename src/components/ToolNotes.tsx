import type { ReactNode } from 'react'

export function ToolNotes({ summary, children, id }: { summary: string; children: ReactNode; id?: string }) {
  return <div className="options-notes">
    <p className="option-note" id={id}>{summary}</p>
    <details className="tool-details">
      <summary>Limits and format rules</summary>
      {children}
    </details>
  </div>
}
