import { useRef, useState } from 'react'
import { MAX_FILE_BYTES, validateFile } from '../files/core'
import { CSV_TOOLS } from '../csv/catalog'
import { TEXT_TOOLS } from '../tools/catalog'
import { assertWellFormed } from '../tools/text'
import { classifyPaste } from './classify'
import type { PasteDecision } from './classify'

const targets = [...TEXT_TOOLS.filter((tool) => tool.hasInput), ...CSV_TOOLS]
type Target = typeof targets[number]['id']
export type TextPaste = { tool: Exclude<Target, 'csv'>; text: string; error?: string; alternative?: 'json-csv' }
export type PasteHandoff = TextPaste | { tool: 'csv'; file: File }

export function SmartPaste({ onOpen }: { onOpen: (paste: PasteHandoff) => void }) {
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const [text, setText] = useState('')
  const [decision, setDecision] = useState<PasteDecision | null>(null)
  const [selected, setSelected] = useState('')
  const [error, setError] = useState('')

  function replace(value: string) {
    setText(value)
    setDecision(null)
    setSelected('')
    setError('')
  }

  function open(tool: Target, value: string, match?: Extract<PasteDecision, { kind: 'open' }>) {
    if (tool !== 'csv') {
      onOpen({ tool, text: value, error: match?.error, alternative: match?.alternative })
      return
    }
    let file: File
    try {
      if (value.length > MAX_FILE_BYTES) throw new Error('CSV input must be at most 16 MiB. Choose another tool or use a smaller paste.')
      assertWellFormed(value)
      file = new File([value], 'pasted.csv', { type: 'text/csv;charset=utf-8' })
      validateFile(file)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not open this paste as a local CSV file.')
      return
    }
    onOpen({ tool, file })
  }

  return <section className="home-paste" aria-labelledby="home-paste-title">
    <div className="home-paste-heading">
      <label className="mono-label home-paste-title" id="home-paste-title" htmlFor="smart-paste">Smart paste router</label>
      {text && <button className="text-button" type="button" onClick={() => { replace(''); inputRef.current?.focus() }}>Clear paste</button>}
    </div>
    <p className="home-tool-description" id="paste-hint">Paste JSON, CSV, or a JWT. A clear match opens its tool. Each paste replaces the previous text.</p>
    <textarea ref={inputRef} id="smart-paste" className="paste-input" rows={3} value={text} placeholder="Paste text here"
      aria-describedby="paste-hint" autoComplete="off" autoCapitalize="off" spellCheck={false}
      onChange={(event) => replace(event.target.value)}
      onPaste={(event) => {
        event.preventDefault()
        const value = event.clipboardData.getData('text/plain')
        if (!value || event.clipboardData.files.length) {
          setError('Smart Paste accepts plain text. Paste text here, or open a file workspace for files.')
          return
        }
        replace(value)
        const match = classifyPaste(value)
        setDecision(match)
        if (match.kind === 'open') open(match.tool, value, match)
      }}
    />
    {error && <p className="error-message" role="alert">{error}</p>}
    {decision && decision.kind !== 'open' && <p className="home-tool-description" role="status">{decision.message}</p>}
    {decision?.kind === 'choose' && <div className="home-paste-actions">
      {decision.tools.map((id) => <button key={id} type="button" className="button" onClick={() => open(id, text)}>
        Open {targets.find((tool) => tool.id === id)?.name}
      </button>)}
    </div>}
    {text && <form className="home-paste-actions" onSubmit={(event) => {
      event.preventDefault()
      const tool = targets.find((item) => item.id === selected)
      if (tool) open(tool.id, text)
    }}>
      <label className="field"><span>Choose a local tool</span>
        <select value={selected} onChange={(event) => setSelected(event.target.value)}>
          <option value="">Select a tool</option>
          {targets.map((tool) => <option key={tool.id} value={tool.id}>{tool.name}</option>)}
        </select>
      </label>
      <button className="button primary" type="submit" disabled={!selected}>Open with paste</button>
    </form>}
  </section>
}
