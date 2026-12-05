import { useEffect, useMemo, useRef, useState } from 'react'
import { Icon } from '../components/Icon'
import { ResultPanel } from '../components/ResultPanel'
import type { ToolResult } from '../tools/catalog'
import { useWorkspaceNavigation } from '../navigation'
import { AUTO_RUN_LIMIT, useAutomaticRun } from '../useAutomaticRun'
import type { TextLabTool } from './catalog'
import type { TextLabOperation } from './model'
import { textLabCapabilityError, useTextLabWorker } from './useTextLabWorker'
import type { TextLabProcessingState } from './useTextLabWorker'
import { readRegexMatches, RegexEditor, RegexMatches, RegexPatternEditor, RegexReference } from './RegexPreview'

function stageLabel(state: TextLabProcessingState): string {
  if (state.status !== 'running') return ''
  switch (state.stage) {
    case 'starting': return 'Starting local text worker...'
    case 'compiling': return 'Compiling the pattern in its worker...'
    case 'matching': return 'Finding matches and bounded captures...'
    case 'comparing': return 'Comparing lines within edit and time limits...'
    case 'exporting': return 'Building the complete local result...'
  }
}

export function TextLabWorkspace({ tool, explicitRunButton }: { tool: TextLabTool; explicitRunButton: boolean }) {
  const [input, setInput] = useState('')
  const [after, setAfter] = useState('')
  const [pattern, setPattern] = useState('')
  const [flags, setFlags] = useState('g')
  const [hasChanges, setHasChanges] = useState(false)
  const [composing, setComposing] = useState(false)
  const focusError = useRef(explicitRunButton)
  const { state, run, cancel, reset } = useTextLabWorker()
  const revision = useRef(0)
  const formRef = useRef<HTMLFormElement>(null)
  const errorRef = useRef<HTMLParagraphElement>(null)
  const isRegex = tool.id === 'regex'
  const largeRun = input.length + (isRegex ? pattern.length : after.length) > AUTO_RUN_LIMIT
  const manualRun = explicitRunButton || largeRun
  const operation = useMemo<TextLabOperation>(() => isRegex
    ? { tool: 'regex', input, pattern, flags } : { tool: 'diff', before: input, after },
  [isRegex, input, pattern, flags, after])
  const busy = state.status === 'running'
  const capabilityError = textLabCapabilityError()
  const error = (state.status === 'error' ? state.message : '') || capabilityError
  const renderedRevision = revision.current
  const completed = state.status === 'complete' ? state.result : null
  const matches = useMemo(() => completed?.tool === 'regex' ? readRegexMatches(completed.text) : null, [completed])
  const result = useMemo<ToolResult | null>(() => completed?.tool === 'regex' ? {
    text: completed.text,
    message: completed.matchCount === 0
      ? 'No matches. The complete search finished; this JSON contains an empty matches array.'
      : `${completed.matchCount.toLocaleString()} match${completed.matchCount === 1 ? '' : 'es'}. All positions and lengths use zero-based UTF-16 code units; unmatched groups are null. Captures are numbered from 1.`,
  } : completed?.tool === 'diff' ? {
    text: completed.text,
    message: completed.hunks === 0
      ? 'No differences in LF-normalized text. There is no patch to export.'
      : `Complete unified patch: ${completed.additions.toLocaleString()} added and ${completed.deletions.toLocaleString()} removed lines in ${completed.hunks.toLocaleString()} hunk${completed.hunks === 1 ? '' : 's'}. Fixed paths: a/input.txt and b/input.txt; three context lines.`,
  } : null, [completed])

  useEffect(() => () => { revision.current += 1 }, [])
  useEffect(() => {
    if (error && focusError.current) {
      focusError.current = false
      errorRef.current?.focus()
    }
  }, [error, renderedRevision])

  function invalidate() {
    cancelAutomaticRun()
    focusError.current = false
    revision.current += 1
    reset()
  }
  const { isCurrent } = useWorkspaceNavigation(invalidate)
  const cancelAutomaticRun = useAutomaticRun(operation, !manualRun && !composing && !capabilityError && hasChanges,
    (request) => execute(request, false))

  function change() {
    invalidate()
    setHasChanges(true)
  }

  function execute(request: TextLabOperation, focusOnError: boolean) {
    invalidate()
    setHasChanges(false)
    focusError.current = focusOnError
    run(request)
  }

  function example() {
    change()
    if (isRegex) {
      setPattern('(?<word>[A-Za-z]+)')
      setFlags('g')
      setInput('Hello, Jellybox!\nHello, browser.')
    } else {
      setInput('Hello, Jellybox!\nKeep this line.\n')
      setAfter('Hello, browser!\nKeep this line.\nOne more line.\n')
    }
  }

  function clear() {
    invalidate()
    setHasChanges(false)
    setInput('')
    setAfter('')
    setPattern('')
  }

  const runControls = <>
    {busy && <button className="button" type="button" onClick={() => {
      cancelAutomaticRun()
      setHasChanges(false)
      revision.current += 1
      cancel()
    }}>Cancel</button>}
    {manualRun && <button className="button primary" type="submit" disabled={busy || Boolean(capabilityError)}>{busy ? 'Working...' : tool.action}<Icon name="arrow" /></button>}
  </>

  const resultPanel = <ResultPanel
    result={result}
    busy={busy}
    glyph={tool.glyph}
    heading={isRegex ? 'Match information' : undefined}
    placeholder={manualRun
      ? isRegex ? 'Enter a pattern and test text, then select Test pattern. Empty patterns and empty test text are valid.' : 'Enter both texts, then select Compare text. Empty text is valid on either side.'
      : isRegex ? 'Enter a pattern and test text. Results update automatically; empty patterns and text are valid.' : 'Enter texts to compare. Results update automatically; either side can be empty.'}
    status={stageLabel(state)}
    downloadName={isRegex ? 'jellybox-regex.json' : 'jellybox-diff.patch'}
    contentType={isRegex ? 'application/json;charset=utf-8' : 'text/x-patch;charset=utf-8'}
    isCurrentResult={() => completed !== null && revision.current === renderedRevision && isCurrent()}
  >{isRegex && completed ? matches
    ? <RegexMatches matches={matches} pattern={pattern} />
    : <p className="error-message" role="alert">Could not read match information. Download the complete JSON to inspect the result.</p>
    : undefined}</ResultPanel>

  return <form className={`tool-form text-lab-workspace${isRegex ? ' regex-workspace' : ''}`} ref={formRef} autoComplete="off" noValidate onSubmit={(event) => {
    event.preventDefault()
    if (busy) return
    execute(operation, true)
  }} onCompositionStart={() => setComposing(true)} onCompositionEnd={() => setComposing(false)} onKeyDown={(event) => {
    if (!event.nativeEvent.isComposing && event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault()
      formRef.current?.requestSubmit()
    }
  }}>
    <section className="options" aria-label="Text tool options">
      {isRegex ? <>
        <label className="field text-lab-pattern">
          <span className="mono-label">Pattern (no / delimiters)</span>
          <RegexPatternEditor pattern={pattern} onChange={(value) => { change(); setPattern(value) }} />
        </label>
        <label className="field text-lab-flags">
          <span className="mono-label">Flags</span>
          <input type="text" value={flags} spellCheck={false} autoCapitalize="off" aria-describedby="text-lab-guidance"
            onChange={(event) => { change(); setFlags(event.target.value) }} />
        </label>
        <p className="option-note full-width" id="text-lab-guidance">Enter an ECMAScript pattern without / delimiters. Use g for successive matches; supported flags are g i m s u y.</p>
      </> : <p className="option-note stand-alone" id="text-lab-guidance">Compare text with line endings normalized to LF. Other whitespace and the final newline count as differences.</p>}
    </section>

    {error && <p className="error-message" id="text-lab-error" role="alert" ref={errorRef} tabIndex={-1}>{error}</p>}

    <div className={`workspace-grid${isRegex ? ' regex-grid' : ''}`}>
      <section className="editor-panel" aria-label={isRegex ? 'Regex test input' : 'Before text input'}>
        <div className="editor-heading">
          <label htmlFor="text-lab-input">{isRegex ? 'Test text' : 'Before text'}</label>
          <div className="compact-actions">
            <button className="text-button" type="button" onClick={example}>Use example</button>
            <button className="text-button" type="button" onClick={clear} disabled={!input && !after && !pattern}>Clear inputs</button>
          </div>
        </div>
        {isRegex ? <RegexEditor input={input} matches={matches ?? []} error={Boolean(error)}
          onChange={(value) => { change(); setInput(value) }} /> : <textarea id="text-lab-input" className="code-editor" value={input} spellCheck={false} autoCapitalize="off"
          placeholder={isRegex ? 'Type or paste text to search...' : 'Type or paste the original text...'}
          aria-invalid={Boolean(error)} aria-describedby={error ? 'text-lab-guidance text-lab-error' : 'text-lab-guidance'}
          onChange={(event) => { change(); setInput(event.target.value) }} />}
        <div className="editor-footer">
          <span className="input-length">{input.length.toLocaleString()} / {isRegex ? '100,000' : '200,000'} UTF-16 units</span>
          {isRegex && runControls}
        </div>
      </section>

      {isRegex ? <aside className="regex-sidebar" aria-label="Regex information">{resultPanel}<RegexReference /></aside> : <section className="editor-panel" aria-label="After text input">
        <div className="editor-heading"><label htmlFor="text-lab-after">After text</label></div>
        <textarea id="text-lab-after" className="code-editor" value={after} spellCheck={false} autoCapitalize="off"
          placeholder="Type or paste the updated text..." aria-invalid={Boolean(error)}
          aria-describedby={error ? 'text-lab-guidance text-lab-error' : 'text-lab-guidance'}
          onChange={(event) => { change(); setAfter(event.target.value) }} />
        <div className="editor-footer"><span className="input-length">{after.length.toLocaleString()} / 200,000 UTF-16 units</span></div>
      </section>}
    </div>

    {!isRegex && <>
      <div className="text-lab-run"><span className="input-length">Complete patch only. No shortened exports.</span>{runControls}</div>
      {resultPanel}
    </>}
    <p className="input-hint">{manualRun
      ? largeRun && !explicitRunButton ? 'Over 50,000 combined input code units: use the run button.' : 'Use the run button when ready.'
      : 'Runs automatically after a 300 ms pause.'} Ctrl / Cmd + Enter to run now.</p>
    {state.status === 'cancelled' && <p className="action-notice" role="status">Cancelled. The worker stopped and discarded its result. Run again when ready.</p>}
    <details className="csv-limits">
      <summary>{isRegex ? 'Regex limits and matching rules' : 'Diff limits and patch rules'}</summary>
      {isRegex ? <>
        <p>ECMAScript RegExp, not PCRE or .NET. Supported flags: g i m s u y. No flag: first match only. g: successive matches. y: consecutive matches starting at index 0, stopping at the first gap. Empty matches advance one UTF-16 unit, or one Unicode code point with u. Slashes are literal pattern characters, not delimiters.</p>
        <p>Pattern: 2,000 UTF-16 units; test text: 100,000. At most 1,000 matches, 100 numbered captures per match, 10,000 total capture entries (numbered and named entries count separately), and 500,000 units of complete JSON. Exceeding any limit rejects the result, not a silently truncated count.</p>
        <p>Matches and every participating capture include value, zero-based UTF-16 index, and UTF-16 length. Unmatched captures are null; named groups are null when absent. Capture array positions correspond to groups 1, 2, and so on. g and y both repeat; with both flags, sticky anchoring still applies. Zero-width matches at the end appear once. Empty patterns are valid. No replacement engine or arbitrary JavaScript.</p>
      </> : <>
        <p>Textareas and this comparison normalize CRLF / CR line endings to LF. All other whitespace and the final newline are significant. This is text comparison, not byte-for-byte file comparison.</p>
        <p>Each side: 200,000 UTF-16 units and 10,000 lines. A terminating LF ends the last line; it does not add another empty line. At most 2,000 inserted plus deleted lines and a 2-second comparison-algorithm budget; exceeding either returns an error, never a partial patch. The complete patch is limited to 1,000,000 UTF-16 units.</p>
        <p>The full result is copied or downloaded, with fixed a/input.txt and b/input.txt paths, three context lines, and standard missing-final-newline markers. No differences means no patch. UTF-8 downloads require well-formed Unicode; unpaired UTF-16 surrogates are rejected, not replaced. No trimming, case folding, or Unicode normalization.</p>
      </>}
      <p>Every run uses one short-lived module worker with a 30-second absolute deadline, including regex compilation and execution. Cancel, input/options changes, and navigation discard old work and exports. Ctrl / Cmd + Enter runs the tool. Everything stays in this tab unless you choose Copy or Download.</p>
    </details>
  </form>
}
