import { useEffect, useMemo, useRef, useState } from 'react'
import type { Ref } from 'react'
import { Icon } from '../components/Icon'
import { ResultPanel } from '../components/ResultPanel'
import { CaseModeControl, CleanupControls, Select } from '../components/ToolControls'
import { useWorkspaceNavigation } from '../navigation'
import { SHA_ALGORITHMS } from '../tools/generate'
import { MAX_RECIPE_STEPS, RECIPE_INPUT_LIMIT, RECIPE_NAME_LIMIT, RECIPE_OPERATIONS } from './model'
import type { RecipeStep, SavedRecipe } from './model'
import { stepStage } from './protocol'
import { useRecipeReorder } from './useRecipeReorder'
import { useRecipeWorker } from './useRecipeWorker'

const operations = Object.values(RECIPE_OPERATIONS)

function stepLabel(step: RecipeStep, index: number) {
  return `Step ${index + 1}: ${RECIPE_OPERATIONS[step.operation].name}`
}

function TraceArrow() {
  return <div className="recipe-trace-arrow" aria-hidden="true"><Icon name="arrow_forward" size={16} /></div>
}

function StepOptions({ step, onChange }: { step: RecipeStep; onChange: (next: RecipeStep) => void }) {
  switch (step.operation) {
    case 'case':
      return <CaseModeControl mode={step.mode} onChange={(mode) => onChange({ ...step, mode })} />
    case 'cleanup':
      return <CleanupControls options={step} onChange={(options) => onChange({ operation: 'cleanup', ...options })} />
    case 'json-format':
      return <Select label="Indentation" value={step.indent} options={[
        { value: '2', label: '2 spaces' }, { value: '4', label: '4 spaces' }, { value: 'tab', label: 'Tabs' },
      ]} onChange={(indent) => onChange({ ...step, indent })} />
    case 'base64-encode':
    case 'base64-decode':
      return <Select label="Alphabet" value={step.variant} options={[
        { value: 'standard', label: 'Standard Base64' }, { value: 'url', label: 'Base64URL' },
      ]} onChange={(variant) => onChange({ ...step, variant })} />
    case 'hash':
      return <Select label="Algorithm" value={step.algorithm} options={SHA_ALGORITHMS.map((value) => ({ value, label: value }))}
        onChange={(algorithm) => onChange({ ...step, algorithm })} />
    default: return null
  }
}

export function RecipeWorkspace({ initialRecipe, headingRef, onSave, onDelete }: {
  initialRecipe?: SavedRecipe
  headingRef: Ref<HTMLHeadingElement>
  onSave: (name: string, steps: RecipeStep[], previous: SavedRecipe | null) => SavedRecipe
  onDelete: (recipe: SavedRecipe) => void
}) {
  const [saved, setSaved] = useState(initialRecipe ?? null)
  const [name, setName] = useState(initialRecipe?.name ?? '')
  const [entries, setEntries] = useState(() => initialRecipe?.steps.map((step, key) => ({ key, step })) ?? [])
  const nextKey = useRef(entries.length)
  const [input, setInput] = useState('')
  const [debug, setDebug] = useState(false)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [notice, setNotice] = useState<{ message: string; error: boolean } | null>(null)
  const [moveNotice, setMoveNotice] = useState('')
  const formRef = useRef<HTMLFormElement>(null)
  const errorRef = useRef<HTMLParagraphElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const addRef = useRef<HTMLButtonElement>(null)
  const deleteRef = useRef<HTMLButtonElement>(null)
  const cancelDeleteRef = useRef<HTMLButtonElement>(null)
  const revision = useRef(0)
  const { state, trace, clearTrace, run, cancel, reset } = useRecipeWorker()
  const reorder = useRecipeReorder(moveStep)
  function invalidate() {
    revision.current += 1
    reset()
  }
  const { isCurrent } = useWorkspaceNavigation(() => { reorder.cancelDrag(); invalidate() })
  const steps = entries.map(({ step }) => step)
  const atLimit = entries.length >= MAX_RECIPE_STEPS
  const dirty = saved ? name !== saved.name || JSON.stringify(steps) !== JSON.stringify(saved.steps) : Boolean(name || entries.length)
  const busy = state.status === 'running'
  const runError = state.status === 'error' ? state : null
  const renderedRevision = revision.current
  const completed = state.status === 'complete' ? state.result : null
  const failedIndex = runError?.stage ? Number(runError.stage.slice(5)) - 1 : -1
  const failedStep = steps[failedIndex]
  const debugTrace = debug && trace !== null && (completed !== null || (runError && (trace.length > 0 || failedStep))) ? trace : null
  const finalStep = steps.at(-1)
  const format = finalStep && RECIPE_OPERATIONS[finalStep.operation].format
  const result = useMemo(() => completed === null ? null : {
    text: completed,
    message: `Completed ${entries.length} ${entries.length === 1 ? 'step' : 'steps'}.`,
  }, [completed, entries.length])
  const matches = operations.filter(({ name: label }) => label.toLowerCase().includes(query.trim().toLowerCase()))
  const resultPanel = <ResultPanel result={result} busy={busy} glyph="{}" placeholder="Run the recipe to see its final output."
    heading={debugTrace && finalStep ? `${stepLabel(finalStep, steps.length - 1)} | Final result` : undefined}
    status={busy && state.stage !== 'starting' ? `Running step ${state.stage.slice(5)} of ${steps.length}...` : 'Starting local recipe worker...'}
    downloadName={`jellybox-recipe.${format ?? 'txt'}`} contentType={`${format ? `application/${format}` : 'text/plain'};charset=utf-8`}
    isCurrentResult={() => completed !== null && revision.current === renderedRevision && isCurrent()} />

  useEffect(() => { if (pickerOpen) searchRef.current?.focus() }, [pickerOpen])
  useEffect(() => { if (runError) errorRef.current?.focus() }, [runError])
  useEffect(() => { if (confirmDelete) cancelDeleteRef.current?.focus() }, [confirmDelete])

  function closePicker() {
    setPickerOpen(false)
    setQuery('')
    addRef.current?.focus()
  }

  function changeEntries(next: typeof entries) {
    reorder.cancelDrag()
    invalidate()
    setEntries(next)
    setNotice(null)
    setMoveNotice('')
  }

  function addStep(step: RecipeStep) {
    if (atLimit) return
    changeEntries([...entries, { key: nextKey.current++, step }])
    closePicker()
  }

  function moveStep(from: number, to: number) {
    const entry = entries[from]
    if (!entry || !entries[to]) return
    const next = entries.filter((_, position) => position !== from)
    next.splice(to, 0, entry)
    changeEntries(next)
    setMoveNotice(`${RECIPE_OPERATIONS[entry.step.operation].name} moved to step ${to + 1} of ${next.length}.`)
  }

  function save() {
    try {
      const recipe = onSave(name, steps, saved)
      setSaved(recipe)
      setName(recipe.name)
      setNotice({ message: 'Tool saved. Reopen it from My Tools on Home.', error: false })
    } catch (failure) {
      setNotice({ message: failure instanceof Error ? failure.message : 'The tool could not be saved.', error: true })
    }
  }

  function remove() {
    if (!saved) return
    try {
      onDelete(saved)
    } catch (failure) {
      setNotice({ message: failure instanceof Error ? failure.message : 'The tool could not be deleted.', error: true })
    }
  }

  return <div className="workspace recipe-workspace">
    <header className="workspace-heading">
      <div className="workspace-title">
        <span className="workspace-glyph" aria-hidden="true"><Icon name="schema" size={28} /></span>
        <h1 ref={headingRef} tabIndex={-1}>{saved?.name ?? 'Build-A-Tool'}</h1>
        <p>Run a series of text transforms, then save the steps as a tool you can use again.</p>
      </div>
      <div className="recipe-save">
        <label className="field">
          <span>Tool name</span>
          <input type="text" value={name} maxLength={RECIPE_NAME_LIMIT} autoComplete="off" placeholder="e.g. Clean up JSON"
            onChange={(event) => { setName(event.target.value); setNotice(null) }} />
        </label>
        <div className="recipe-debug-bar">
          <label className="checkbox">
            <input type="checkbox" checked={debug} disabled={busy} aria-describedby="recipe-debug-hint" onChange={(event) => {
              setDebug(event.target.checked)
              clearTrace()
            }} />
            <span>Debug</span>
          </label>
          <p className="option-note" id="recipe-debug-hint">
            {debug && !busy && debugTrace === null ? 'Run the recipe to see the full output of each step.' : 'Show the full text after each step.'}
          </p>
        </div>
        <div className="compact-actions recipe-save-actions">
          <button className="button" type="button" onClick={save} disabled={!name.trim() || !steps.length || !dirty}>Save tool</button>
          {saved && <button className="text-button" type="button" ref={deleteRef} aria-expanded={confirmDelete}
            onClick={() => setConfirmDelete(true)}>Delete tool</button>}
        </div>
      </div>
      {dirty && !notice && <p className="option-note">Unsaved recipe. Save to keep your name and steps.</p>}
      {confirmDelete && saved && <section className="recipe-confirmation" role="group" aria-label="Confirm tool deletion">
        <p>Delete the saved tool <strong>{saved.name}</strong> from this browser? This cannot be undone.</p>
        <div className="compact-actions">
          <button className="button" type="button" ref={cancelDeleteRef} onClick={() => {
            setConfirmDelete(false)
            deleteRef.current?.focus()
          }}>Keep tool</button>
          <button className="button settings-danger" type="button" onClick={remove}>Delete saved tool</button>
        </div>
      </section>}
      {notice && <p className={notice.error ? 'error-message' : 'option-note'} role={notice.error ? 'alert' : 'status'}>{notice.message}</p>}
    </header>

    <form className="tool-form recipe-layout" ref={formRef} autoComplete="off" noValidate onSubmit={(event) => {
      event.preventDefault()
      if (busy || !steps.length || !isCurrent()) return
      invalidate()
      run({ tool: 'recipe', input, steps, debug })
    }} onKeyDown={(event) => {
      if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
        event.preventDefault()
        formRef.current?.requestSubmit()
      }
    }}>
      <section className="recipe-steps" aria-labelledby="recipe-steps-heading">
        <div className="recipe-steps-heading">
          <h2 id="recipe-steps-heading">Recipe steps</h2>
          <span className="mono-label">{entries.length} / {MAX_RECIPE_STEPS}</span>
        </div>
        {!entries.length && <p className="option-note">Add a step to start. Each step receives the previous step&apos;s output.</p>}
        <p className="recipe-move-status" role="status">{moveNotice}</p>
        {entries.length > 0 && <ol className="recipe-step-list" role="list" ref={reorder.listRef}>
          {entries.map(({ key, step }, index) => {
            const stage = stepStage(index + 1)
            const running = busy && state.stage === stage
            const failure = runError?.stage === stage
            return <li key={key} className="recipe-step" data-state={failure ? 'failed' : running ? 'running' : undefined}
              aria-current={running ? 'step' : undefined}>
              <div className="recipe-step-heading">
                <div className="recipe-step-label">
                  {entries.length > 1 && <span className="recipe-grip" title="Drag to reorder" aria-hidden="true"
                    onPointerDown={(event) => reorder.startDrag(event, index)}>
                    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor"
                      strokeWidth="2" strokeLinecap="round" focusable="false">
                      <path d="M5 3h.1m5.9 0h.1M5 8h.1m5.9 0h.1M5 13h.1m5.9 0h.1" />
                    </svg>
                  </span>}
                  <h3><span className="recipe-step-index" aria-hidden="true">{index + 1}</span> {RECIPE_OPERATIONS[step.operation].name}</h3>
                </div>
                <div className="recipe-step-actions">
                  <button className="icon-button recipe-up" type="button" title="Move up" aria-label={`Move step ${index + 1} up`} aria-disabled={index === 0}
                    onClick={() => reorder.move(index, index - 1)}><Icon name="expand_more" size={16} /></button>
                  <button className="icon-button" type="button" title="Move down" aria-label={`Move step ${index + 1} down`} aria-disabled={index === entries.length - 1}
                    onClick={() => reorder.move(index, index + 1)}><Icon name="expand_more" size={16} /></button>
                  <button className="icon-button" type="button" title="Remove" aria-label={`Remove step ${index + 1}`} onClick={() => {
                    addRef.current?.focus()
                    changeEntries(entries.filter((entry) => entry.key !== key))
                  }}><Icon name="close" size={16} /></button>
                </div>
              </div>
              <StepOptions step={step} onChange={(next) => changeEntries(entries.map((entry) => entry.key === key ? { key, step: next } : entry))} />
              {failure && <p className="error-message" ref={errorRef} tabIndex={-1} role="alert">{runError.message}</p>}
            </li>
          })}
        </ol>}
        <button className="button recipe-add" type="button" ref={addRef} aria-disabled={atLimit} aria-expanded={pickerOpen}
          onClick={() => { if (!atLimit) pickerOpen ? closePicker() : setPickerOpen(true) }}>Add step</button>
        {atLimit && <p className="option-note">Remove a step before adding another.</p>}
        {pickerOpen && <div className="recipe-picker">
          <div className="search-field">
            <Icon name="search" />
            <input ref={searchRef} type="search" aria-label="Find a recipe step" placeholder="Find a recipe step" value={query}
              onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.preventDefault()
                  closePicker()
                } else if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey && !event.nativeEvent.isComposing) {
                  event.preventDefault()
                  if (matches[0]) addStep(matches[0].initial)
                }
              }} />
          </div>
          {matches.length ? <ul>{matches.map(({ name: operationName, initial }) => <li key={initial.operation}>
            <button type="button" className="text-button" onClick={() => addStep(initial)}>{operationName}</button>
          </li>)}</ul> : <p className="option-note" role="status">No matching steps.</p>}
        </div>}
      </section>

      <div className="recipe-io">
        {runError && !runError.stage && <p className="error-message" ref={errorRef} tabIndex={-1} role="alert">{runError.message}</p>}
        <section className="editor-panel" aria-label="Recipe input">
          <div className="editor-heading">
            <label htmlFor="recipe-input">Input</label>
            <button className="text-button" type="button" disabled={!input} onClick={() => { invalidate(); setInput('') }}>Clear input</button>
          </div>
          <textarea id="recipe-input" className="code-editor" value={input} spellCheck={false} autoCapitalize="off"
            placeholder="Type or paste text to run through your recipe" onChange={(event) => { invalidate(); setInput(event.target.value) }} />
          <div className="editor-footer">
            <span className="input-length">{input.length.toLocaleString()} / {RECIPE_INPUT_LIMIT.toLocaleString()} UTF-16 units</span>
            <div className="compact-actions">
              {busy && <button className="button" type="button" onClick={cancel}>Cancel run</button>}
              <button className="button primary" type="submit" disabled={!steps.length || busy}>Run recipe<Icon name="arrow_forward" /></button>
            </div>
          </div>
        </section>
        {state.status === 'cancelled' && <p className="option-note" role="status">Run cancelled.</p>}
        <section className="recipe-output" aria-label="Recipe output">
          {debugTrace !== null ? <ol className="recipe-trace" role="list" aria-label="Debug trace">
            {debugTrace.map((text, index) => {
              const entry = entries[index]
              if (!entry) return null
              const id = `recipe-trace-output-${entry.key}`
              return <li key={entry.key}>
                {index > 0 && <TraceArrow />}
                <div className="editor-panel">
                  <div className="editor-heading"><label htmlFor={id}>{stepLabel(entry.step, index)}</label></div>
                  <textarea id={id} className="code-editor output-editor recipe-trace-text" value={text}
                    readOnly rows={4} wrap="off" spellCheck={false} autoComplete="off" placeholder="This step produced no text." />
                </div>
              </li>
            })}
            <li>
              {debugTrace.length > 0 && <TraceArrow />}
              {runError ? <section className="editor-panel recipe-trace-failed" aria-label="Recipe stopped">
                <div className="editor-heading">
                  <span className="editor-label">{failedStep ? stepLabel(failedStep, failedIndex) : 'Recipe stopped'}</span>
                  <strong>Failed</strong>
                </div>
                <p>No final output. {runError.message}</p>
              </section> : resultPanel}
            </li>
          </ol> : resultPanel}
        </section>
      </div>
    </form>
    <footer className="workspace-footer"><Icon name="shield" />
      <p>Input, intermediate values, and output stay in this tab. Saving keeps only the tool name, steps, and settings in this browser.</p>
    </footer>
  </div>
}
