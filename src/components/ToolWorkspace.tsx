import { useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent, KeyboardEvent } from 'react'
import { DEFAULT_SETTINGS, runTool, toolExample } from '../tools/catalog'
import type { TextTool, TextToolId, ToolResult, ToolSettings } from '../tools/catalog'
import { convertTimestamp } from '../tools/timestamp'
import { useWorkspaceNavigation } from '../navigation'
import { AUTO_RUN_LIMIT, useAutomaticRun } from '../useAutomaticRun'
import { Icon } from './Icon'
import { ToolControls } from './ToolControls'
import { ResultPanel } from './ResultPanel'
import type { TextPaste } from '../smart-paste/SmartPaste'

export function ToolWorkspace({ tool, explicitRunButton, initialPaste, onOpenCsvAlternative }: {
  tool: TextTool
  explicitRunButton: boolean
  initialPaste?: TextPaste
  onOpenCsvAlternative?: (text: string) => void
}) {
  const [input, setInput] = useState(initialPaste?.text ?? '')
  const [pasteError, setPasteError] = useState(initialPaste?.error ?? '')
  const [alternative, setAlternative] = useState(initialPaste?.alternative)
  const [settings, setSettings] = useState<ToolSettings>(DEFAULT_SETTINGS)
  const [completed, setCompleted] = useState<{ result: ToolResult; revision: number } | null>(null)
  const [runError, setError] = useState('')
  const error = runError || pasteError
  const [busy, setBusy] = useState(false)
  const [hasChanges, setHasChanges] = useState(!tool.hasInput || Boolean(initialPaste && !initialPaste.error))
  const [composing, setComposing] = useState(false)
  const focusError = useRef(Boolean(initialPaste?.error))
  const revision = useRef(0)
  const formRef = useRef<HTMLFormElement>(null)
  const errorRef = useRef<HTMLParagraphElement>(null)
  const result = completed?.result ?? null
  const isContrast = tool.id === 'contrast-checker'
  const isJsonPath = tool.id === 'json-path'
  const isDateDifference = tool.id === 'date-difference'
  const isWhitespace = tool.id === 'whitespace-visualizer'
  const secondaryInput = isContrast ? settings['contrast-checker'].background
    : isJsonPath ? settings['json-path'].query : isDateDifference ? settings['date-difference'].endDate : ''
  const inputSize = input.length + secondaryInput.length + (tool.id === 'hmac' ? settings.hmac.key.length : 0)
    + (tool.id === 'random-string' && settings['random-string'].preset === 'custom' ? settings['random-string'].alphabet.length : 0)
  const generation = tool.id === 'password' ? settings.password : tool.id === 'random-string' ? settings['random-string'] : null
  const symbolWidth = tool.id === 'random-string' && settings['random-string'].preset === 'custom'
    && /[\uD800-\uDBFF][\uDC00-\uDFFF]/.test(settings['random-string'].alphabet) ? 2 : 1
  const generationSize = generation ? Number(generation.count) * (Number(generation.length) * symbolWidth + 1) - 1 : 0
  const largeRun = inputSize > AUTO_RUN_LIMIT || generationSize > AUTO_RUN_LIMIT
  const manualRun = explicitRunButton || largeRun
  const operation = useMemo(() => ({ id: tool.id, input, settings }), [tool.id, input, settings])
  const format = result?.download ?? {
    extension: tool.id === 'json' ? 'json' : 'txt',
    mimeType: tool.id === 'json' ? 'application/json' : 'text/plain',
  }

  useEffect(() => () => { revision.current += 1 }, [])
  useEffect(() => { if (error && focusError.current) errorRef.current?.focus() }, [error])

  function invalidate() {
    cancelAutomaticRun()
    focusError.current = false
    revision.current += 1
    setCompleted(null)
    setError('')
    setBusy(false)
  }
  const { publishWhenCurrent } = useWorkspaceNavigation(invalidate)
  const cancelAutomaticRun = useAutomaticRun(operation,
    !manualRun && !composing && !pasteError && hasChanges,
    (request) => { void execute(request, false) })

  function changeInput(value: string) {
    invalidate()
    setHasChanges(true)
    setPasteError('')
    setAlternative(undefined)
    setInput(value)
  }

  function update<K extends TextToolId>(id: K, value: ToolSettings[K]) {
    invalidate()
    setHasChanges(true)
    setPasteError('')
    setSettings((previous) => ({ ...previous, [id]: value }))
  }

  function loadExample() {
    changeInput(toolExample(tool.id, settings))
    if (tool.id === 'hmac' && !settings.hmac.key) {
      setSettings((previous) => ({ ...previous, hmac: { ...previous.hmac, key: 'Jefe', keyEncoding: 'utf8' } }))
    }
    if (isContrast) {
      setSettings((previous) => ({ ...previous, 'contrast-checker': { background: '#FFFFFF' } }))
    }
    if (isJsonPath) setSettings((previous) => ({ ...previous, 'json-path': { query: '$.items[*].value' } }))
    if (isDateDifference) setSettings((previous) => ({ ...previous, 'date-difference': { endDate: '2026-03-09' } }))
  }

  function clearInput() {
    changeInput('')
    setHasChanges(false)
    if (isContrast) setSettings((previous) => ({ ...previous, 'contrast-checker': { background: '' } }))
    if (isJsonPath) setSettings((previous) => ({ ...previous, 'json-path': { query: '' } }))
    if (isDateDifference) setSettings((previous) => ({ ...previous, 'date-difference': { endDate: '' } }))
  }

  function runShortcut(event: KeyboardEvent<HTMLElement>) {
    if (!event.defaultPrevented && !event.nativeEvent.isComposing && event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault()
      formRef.current?.requestSubmit()
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    void execute(operation, true)
  }

  async function execute(request: typeof operation, focusOnError: boolean) {
    cancelAutomaticRun()
    setHasChanges(false)
    focusError.current = focusOnError
    const currentRevision = ++revision.current
    setCompleted(null)
    setPasteError('')
    setError('')
    setBusy(true)
    try {
      const next = await runTool(request.id, request.input, request.settings)
      publishWhenCurrent(() => {
        if (revision.current === currentRevision) setCompleted({ result: next, revision: currentRevision })
      })
    } catch (failure) {
      publishWhenCurrent(() => {
        if (revision.current === currentRevision) {
          setError(failure instanceof Error ? failure.message : 'The browser could not complete this operation. Try again in a current browser.')
        }
      })
    } finally {
      publishWhenCurrent(() => {
        if (revision.current === currentRevision) setBusy(false)
      })
    }
  }

  function currentTime() {
    const now = convertTimestamp(Date.now().toString(), 'milliseconds')
    const source = settings.timestamp.source
    changeInput(source === 'iso' ? now.iso : source === 'seconds' ? now.seconds : now.milliseconds)
  }

  return (
    <form className="tool-form" ref={formRef} onSubmit={submit} onKeyDown={runShortcut} noValidate autoComplete="off"
      onCompositionStart={() => setComposing(true)} onCompositionEnd={() => setComposing(false)}>
      <section className="options" aria-label="Tool options">
        {isJsonPath && <label className="field json-path-query">
          <span>JSONPath expression</span>
          <textarea
            className="paste-input"
            rows={2}
            value={settings['json-path'].query}
            onChange={(event) => update('json-path', { query: event.target.value })}
            placeholder="$.items[*].value"
            spellCheck={false}
            autoCapitalize="off"
            autoComplete="off"
            aria-invalid={Boolean(error)}
            aria-describedby={error ? 'json-path-scope input-hint workspace-error' : 'json-path-scope input-hint'}
          />
        </label>}
        <ToolControls id={tool.id} settings={settings} update={update} />
      </section>

      {error && <p className="error-message" id="workspace-error" role="alert" ref={errorRef} tabIndex={-1}>{error}</p>}

      {!tool.hasInput && <div className="generator-run">
        <p>{manualRun
          ? largeRun && !explicitRunButton ? 'Large generation batch. Choose Generate when ready.' : 'Generate in this tab. Copy or download only when you choose.'
          : 'Values update on open and when options change. Generate again for fresh values.'}</p>
        <button className="button primary" type="submit" disabled={busy}>{busy ? 'Generating...' : tool.action}<Icon name="arrow_forward" /></button>
      </div>}

      <div className={`workspace-grid${tool.hasInput ? '' : ' output-only'}`}>
        {tool.hasInput && <section className="editor-panel" aria-label="Input editor">
          <div className="editor-heading">
            {isContrast || isDateDifference ? <span className="editor-label">{isContrast ? 'Colors' : 'Dates'}</span> : <label htmlFor="tool-input">{isJsonPath ? 'JSON document' : isWhitespace ? 'Source text (LF-normalized)' : 'Input'}</label>}
            <div className="compact-actions">
              <button className="text-button" type="button" onClick={loadExample}>{tool.id === 'hmac' ? 'Use public example' : 'Use example'}</button>
              <button className="text-button" type="button" onClick={clearInput} disabled={!input && !secondaryInput}>Clear</button>
            </div>
          </div>
          {isContrast ? <div className="contrast-inputs">
            <label className="field">
              <span>Foreground hex color</span>
              <input
                id="tool-input"
                type="text"
                value={input}
                onChange={(event) => changeInput(event.target.value)}
                placeholder="#000000"
                spellCheck={false}
                autoCapitalize="off"
                autoComplete="off"
                aria-invalid={Boolean(error)}
                aria-describedby={error ? 'input-hint contrast-scope workspace-error' : 'input-hint contrast-scope'}
              />
            </label>
            <label className="field">
              <span>Background hex color</span>
              <input
                type="text"
                value={settings['contrast-checker'].background}
                onChange={(event) => update('contrast-checker', { background: event.target.value })}
                placeholder="#FFFFFF"
                spellCheck={false}
                autoCapitalize="off"
                autoComplete="off"
                aria-invalid={Boolean(error)}
                aria-describedby={error ? 'input-hint contrast-scope workspace-error' : 'input-hint contrast-scope'}
              />
            </label>
          </div> : isDateDifference ? <div className="date-inputs">
            <label className="field">
              <span>Start date (YYYY-MM-DD)</span>
              <input
                id="tool-input"
                type="text"
                value={input}
                onChange={(event) => changeInput(event.target.value)}
                placeholder="YYYY-MM-DD"
                spellCheck={false}
                autoCapitalize="off"
                autoComplete="off"
                aria-invalid={Boolean(error)}
                aria-describedby={error ? 'input-hint date-difference-scope workspace-error' : 'input-hint date-difference-scope'}
              />
            </label>
            <label className="field">
              <span>End date (YYYY-MM-DD)</span>
              <input
                type="text"
                value={settings['date-difference'].endDate}
                onChange={(event) => update('date-difference', { endDate: event.target.value })}
                placeholder="YYYY-MM-DD"
                spellCheck={false}
                autoCapitalize="off"
                autoComplete="off"
                aria-invalid={Boolean(error)}
                aria-describedby={error ? 'input-hint date-difference-scope workspace-error' : 'input-hint date-difference-scope'}
              />
            </label>
          </div> : <textarea
            id="tool-input"
            className="code-editor"
            value={input}
            onChange={(event) => changeInput(event.target.value)}
            placeholder={tool.id === 'timestamp' ? 'Enter a timestamp in the selected input format...' : isJsonPath ? 'Paste one JSON value, object, or array...' : 'Type or paste your text here...'}
            spellCheck={false}
            autoCapitalize="off"
            autoComplete="off"
            aria-invalid={Boolean(error)}
            aria-describedby={`input-hint${isWhitespace ? ' whitespace-scope' : ''}${error ? ' workspace-error' : ''}`}
          />}
          <div className="editor-footer">
            <span className="input-length">{(input.length + (isContrast || isDateDifference ? secondaryInput.length : 0)).toLocaleString()} code units{isContrast || isDateDifference ? ' total' : ''}</span>
            {alternative && onOpenCsvAlternative && <button className="text-button" type="button" onClick={() => onOpenCsvAlternative(input)}>Open in JSON to CSV</button>}
            {tool.id === 'timestamp' && <button className="text-button now-button" type="button" onClick={currentTime}>Use now</button>}
            {manualRun && <button className="button primary" type="submit" disabled={busy}>{busy ? 'Working...' : tool.action}<Icon name="arrow_forward" /></button>}
          </div>
          <p className="input-hint" id="input-hint">{'inputHint' in tool ? tool.inputHint : 'Up to 2 million code units.'}{manualRun
            ? largeRun && !explicitRunButton ? ' Over 50,000 input code units: use the run button.' : ''
            : ' Runs automatically after a 300 ms pause.'} Ctrl / Cmd + Enter to run{manualRun ? '' : ' now'}.</p>
        </section>}

        <ResultPanel
          result={result}
          busy={busy}
          glyph={tool.glyph}
          placeholder={tool.hasInput
            ? manualRun ? `Enter your input, then choose "${tool.action}".` : 'Type or paste input. Results update automatically.'
            : manualRun ? 'Choose your options, then generate.' : 'Values generate automatically. Choose Generate for a fresh set.'}
          downloadName={`jellybox-${tool.id}${isWhitespace ? '-source' : ''}.${format.extension}`}
          contentType={`${format.mimeType};charset=utf-8`}
          outputKind={tool.id === 'qr' ? 'qr' : isWhitespace ? 'whitespace' : 'text'}
          isCurrentResult={() => completed !== null && revision.current === completed.revision}
        />
      </div>
    </form>
  )
}
