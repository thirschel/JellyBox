import { useEffect, useRef, useState } from 'react'
import type { Ref } from 'react'
import { version } from '../../package.json'
import { isTheme } from '../preferences'
import type { Preferences, Theme } from '../preferences'
import { useWorkspaceNavigation } from '../navigation'
import { savedFilesError, useSavedFiles } from '../saved-files/SavedFilesProvider'
import { getSavedFile, MAX_SAVED_BYTES, MAX_SAVED_FILES } from '../saved-files/store'
import type { ToolId } from '../tools/catalog'
import { TOOLS } from '../tools/catalog'
import { Icon } from './Icon'
import { McpSettingsSection } from './McpSettingsSection'

type Confirmation = { kind: 'disable' | 'clear' | 'reset' } | { kind: 'delete'; id: number; name: string }

const themes: { value: Theme; label: string; icon: 'light_mode' | 'dark_mode' | 'dock_to_right' }[] = [
  { value: 'light', label: 'Light', icon: 'light_mode' },
  { value: 'dark', label: 'Dark', icon: 'dark_mode' },
  { value: 'system', label: 'System', icon: 'dock_to_right' },
]

function bytes(value: number) {
  if (value === 0) return '0 bytes'
  if (value < 1024) return `${value} bytes`
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KiB`
  return `${(value / (1024 * 1024)).toFixed(1)} MiB`
}

export function SettingsScreen({ preferences, preferenceBytes, onTheme, onExplicitRunButton, onReset, onOpenFile, headingRef }: {
  preferences: Preferences
  preferenceBytes: number | null
  onTheme: (theme: Theme) => void
  onExplicitRunButton: (enabled: boolean) => void
  onReset: () => void
  onOpenFile: (tool: ToolId, file: File) => void
  headingRef: Ref<HTMLHeadingElement>
}) {
  const context = useSavedFiles()
  if (!context) throw new Error('Settings needs SavedFilesProvider.')
  const storage = context
  const { snapshot, refresh } = storage
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const { isCurrent } = useWorkspaceNavigation()

  useEffect(() => {
    // Failed reads are displayed by the shared storage notice.
    void refresh().catch(() => undefined)
  }, [refresh])
  useEffect(() => {
    if (!confirmation) return
    const origin = document.activeElement
    cancelRef.current?.focus()
    return () => { if (origin instanceof HTMLElement && origin.isConnected) origin.focus() }
  }, [confirmation])

  async function perform(action: () => Promise<void>, message = '') {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await action()
      if (isCurrent()) {
        setConfirmation(null)
        setNotice(message)
      }
    } catch (failure) {
      if (isCurrent()) setError(savedFilesError(failure))
    } finally {
      if (isCurrent()) setBusy(false)
    }
  }

  async function confirm() {
    if (!confirmation) return
    const action = confirmation
    await perform(async () => {
      if (action.kind === 'disable') await storage.setEnabled(false)
      else if (action.kind === 'clear') await storage.clear()
      else if (action.kind === 'delete') await storage.remove(action.id)
      else {
        const [copies, settings] = await Promise.allSettled([
          storage.setEnabled(false),
          Promise.resolve().then(onReset),
        ])
        if (copies.status === 'rejected') {
          const preferencesResult = settings.status === 'fulfilled' ? 'Preferences were reset and saved tools deleted.' : `Local data reset was incomplete: ${savedFilesError(settings.reason)}`
          throw new Error(`${preferencesResult} Saved-file deletion and disabling could not be confirmed. ${savedFilesError(copies.reason)} Check browser storage permissions and retry.`)
        }
        if (settings.status === 'rejected') {
          throw new Error(`Saved copies were deleted and saving is off, but local data reset was incomplete. ${savedFilesError(settings.reason)}`)
        }
      }
    }, action.kind === 'reset' ? 'Jellybox preferences reset. Saved tools and file copies deleted. Automatic saving is off.'
      : action.kind === 'disable' ? 'Automatic saving is off. Saved copies were deleted.'
        : action.kind === 'clear' ? 'All saved copies were deleted.' : 'Saved copy deleted.')
  }

  const fileBytes = snapshot?.files.reduce((sum, file) => sum + file.size, 0) ?? 0
  const confirmationText = confirmation?.kind === 'reset'
    ? 'Reset theme to System, turn off Explicit run button, remove favorites, clear recent tools, delete saved tools, turn off automatic saving, and delete all saved file copies? This affects only Jellybox data in this browser, not files on your device or temporary server files.'
    : confirmation?.kind === 'disable'
      ? 'Turn off automatic saving and delete all saved copies? Original files on your device are not changed.'
      : confirmation?.kind === 'clear'
        ? 'Delete all saved copies? Automatic saving will stay on if enabled. Original files on your device are not changed.'
        : confirmation?.kind === 'delete' ? `Delete the saved copy of "${confirmation.name}"? The original file on your device is not changed.` : ''
  const confirmationLabel = confirmation?.kind === 'reset' ? 'Reset Jellybox data'
    : confirmation?.kind === 'disable' ? 'Stop saving and delete copies'
      : confirmation?.kind === 'clear' ? 'Delete all saved copies' : 'Delete saved copy'

  return <div className="settings">
    <header className="settings-heading">
      <h1 ref={headingRef} tabIndex={-1}>Settings</h1>
      <p>Make Jellybox yours. Preferences and saved copies stay in this browser, on this device.</p>
    </header>

    <section className="settings-section" aria-labelledby="appearance-heading">
      <h2 id="appearance-heading">Appearance</h2>
      <div className="settings-row">
        <div className="settings-copy"><h3>Theme</h3><p>Choose a light or dark workspace, or follow your device.</p></div>
        <fieldset className="theme-options">
          <legend className="settings-sr-only">Theme</legend>
          {themes.map((theme) => <label className="theme-option" key={theme.value}>
            <input type="radio" name="theme" value={theme.value} checked={preferences.theme === theme.value}
              onChange={(event) => { if (isTheme(event.target.value)) onTheme(event.target.value) }} />
            <span className={`theme-preview theme-preview-${theme.value}`} aria-hidden="true"><span /><span /></span>
            <span className="theme-option-label"><Icon name={theme.icon} size={16} />{theme.label}</span>
          </label>)}
        </fieldset>
      </div>
    </section>

    <section className="settings-section" aria-labelledby="execution-heading">
      <h2 id="execution-heading">Tool behavior</h2>
      <div className="settings-row">
        <div className="settings-copy"><h3 id="explicit-run-heading">Explicit run button</h3>
          <p id="explicit-run-description">Off by default. Text tools (including regex and diff) and generators run after a 300 ms pause in edits. Turn on to require a button or Ctrl / Cmd + Enter.</p>
          <p>In automatic mode, generators also run on open and keep Generate for fresh values. File-based tools, PDFs, recipes, and inputs or generation batches over 50,000 UTF-16 code units stay manual.</p>
        </div>
        <label className="settings-toggle">
          <input type="checkbox" role="switch" aria-labelledby="explicit-run-heading" aria-describedby="explicit-run-description"
            checked={preferences.explicitRunButton} onChange={(event) => onExplicitRunButton(event.target.checked)} />
          <span>{preferences.explicitRunButton ? 'On' : 'Off'}</span>
        </label>
      </div>
    </section>

    <section className="settings-section" aria-labelledby="saved-heading">
      <h2 id="saved-heading">Saved files</h2>
      <div className="settings-row">
        <div className="settings-copy"><h3>Automatically keep file copies</h3>
          <p>Off by default. When on, newly opened files in browser-local file tools are saved here, including their names and contents.</p>
          <p>Keep the latest {MAX_SAVED_FILES} files, up to {bytes(MAX_SAVED_BYTES)} total. Oldest copies are removed when full. Existing tool limits still apply.</p>
        </div>
        <label className="settings-toggle">
          <input type="checkbox" role="switch" aria-label="Automatically keep file copies" checked={snapshot?.enabled ?? false}
            disabled={busy || !snapshot} onChange={(event) => {
              if (!event.target.checked) setConfirmation({ kind: 'disable' })
              else void perform(() => storage.setEnabled(true), 'Automatic saving is on for files opened from now on.')
            }} />
          <span>{!snapshot ? 'Not loaded' : snapshot.enabled ? 'On' : 'Off'}</span>
        </label>
      </div>
      <p className="settings-hint">Only original inputs are kept, not generated outputs, text pastes, or files opened in native PDF tools. Reopening does not run a tool. Browser cleanup can remove copies; this is not a backup.</p>
      <div className="settings-list-heading">
        <p>{snapshot ? `${storage.notice ? 'Last loaded: ' : ''}${snapshot.files.length} of ${MAX_SAVED_FILES} files · ${bytes(fileBytes)} of ${bytes(MAX_SAVED_BYTES)}` : 'Saved-file storage is not loaded.'}</p>
        <button className="text-button" type="button" disabled={busy} onClick={() => void perform(refresh)}>Refresh</button>
        <button className="button" type="button" disabled={busy || !snapshot?.files.length} onClick={() => setConfirmation({ kind: 'clear' })}>Clear saved files</button>
      </div>
      {!snapshot && storage.notice && <button className="button settings-danger" type="button" disabled={busy}
        onClick={() => setConfirmation({ kind: 'disable' })}>Turn off saving and clear copies</button>}
      {snapshot?.files.length ? <ul className="saved-file-list" aria-label="Saved files">
        {snapshot.files.map((file) => <li className="saved-file" key={file.id}>
          <Icon name="description" />
          <div className="saved-file-copy">
            <strong><bdi>{file.name || '(unnamed file)'}</bdi></strong>
            <p>{TOOLS.find((tool) => tool.id === file.tool)?.name} · {bytes(file.size)} · <time dateTime={new Date(file.savedAt).toISOString()}>{new Date(file.savedAt).toLocaleString()}</time></p>
          </div>
          <div className="settings-actions">
            <button className="button" type="button" disabled={busy} aria-label={`Reopen ${file.name}`} onClick={() => void perform(async () => {
              const saved = await getSavedFile(file.id)
              if (isCurrent()) onOpenFile(saved.tool, saved.file)
            })}>Reopen<Icon name="arrow_forward" size={16} /></button>
            <button className="text-button settings-danger" type="button" disabled={busy} aria-label={`Delete ${file.name}`}
              onClick={() => setConfirmation({ kind: 'delete', id: file.id, name: file.name })}>Delete</button>
          </div>
        </li>)}
      </ul> : snapshot ? <div className="settings-empty"><Icon name="inventory_2" /><p>{storage.notice ? 'Saved-file list could not be confirmed.' : 'No saved files yet.'}</p><span>{storage.notice ? 'Refresh to check the latest saved copies.' : snapshot.enabled ? 'Open a file in a browser-local file tool to keep a copy here.' : 'Turn on automatic saving to keep copies of files you open next.'}</span></div> : null}
    </section>

    <McpSettingsSection />

    <section className="settings-section" aria-labelledby="data-heading">
      <h2 id="data-heading" tabIndex={-1}>Local data</h2>
      <div className="settings-privacy">
        <div><h3>Browser tools</h3><p>Browser tools process inputs in this tab without uploading them. Jellybox clears the workspace when you switch tools and does not save text inputs, intermediate values, or generated outputs.</p></div>
        <div><h3>Saved copies and tools</h3><p>You can turn on automatic saving in Saved files to keep original file inputs in this browser. Switching tools does not delete saved copies; deletion, retention limits, or browser cleanup remove them. Saving a custom tool keeps only its name, steps, and settings.</p></div>
        <div><h3>Native PDF tools</h3><p>Selected PDFs are sent to this Jellybox server only after fresh consent and the labelled server action. They are never added to saved files. Resetting local data does not delete server jobs; their cleanup is separate.</p></div>
        <div><h3>Browser storage</h3><p>Saved copies use this browser&apos;s IndexedDB storage. Theme, tool behavior, favorites, recent tools, and saved tool definitions use local storage. Anyone using this browser profile may be able to access this saved data.</p></div>
      </div>
      <p className="settings-hint">Jellybox has no accounts, database on the server, or telemetry. Data does not sync across browsers or devices.</p>
      <div className="settings-row">
        <div className="settings-copy"><h3>Stored by Jellybox</h3>
          <p>{preferenceBytes === null ? 'Preference storage usage is unavailable. Check your browser storage permissions.' : `${bytes(preferenceBytes)} of preference data (estimated)`}{snapshot ? ` and ${bytes(fileBytes)} of saved file contents${storage.notice ? ' (last loaded)' : ''}.` : '.'}</p>
          <p>Preferences include theme, tool behavior, {preferences.favorites.length} favorites, and {preferences.recentTools.length} recent tools with last-opened times. File metadata and browser database overhead are additional. Data is not synced.</p>
        </div>
        <button className="button settings-danger" type="button" disabled={busy} onClick={() => setConfirmation({ kind: 'reset' })}>Reset Jellybox data</button>
      </div>
    </section>

    {confirmation && <section className="settings-confirmation" role="group" aria-label="Confirm deletion">
      <h2>{confirmationLabel}?</h2>
      <p>{confirmationText} Deletion cannot be undone and is not secure erasure.</p>
      <div className="settings-actions">
        <button ref={cancelRef} className="button" type="button" disabled={busy} onClick={() => setConfirmation(null)}>Cancel</button>
        <button className="button settings-danger" type="button" disabled={busy} onClick={() => void confirm()}>{busy ? 'Working...' : confirmationLabel}</button>
      </div>
    </section>}
    {busy && <p className="settings-feedback" role="status">Updating browser storage...</p>}
    {(error || storage.notice) && <p className="error-message" role="alert">{error || storage.notice}</p>}
    {notice && <p className="settings-feedback" role="status">{notice}</p>}

    <section className="settings-section" aria-labelledby="about-heading">
      <h2 id="about-heading">About Jellybox</h2>
      <div className="settings-row">
        <p>Version {version} · MIT licensed</p>
        <div className="settings-actions">
          <a className="text-button" href="https://github.com/thirschel/JellyBox" target="_blank" rel="noreferrer">Source code<Icon name="arrow_forward" size={16} /></a>
          <a className="text-button" href="https://github.com/thirschel/JellyBox/blob/master/LICENSE" target="_blank" rel="noreferrer">MIT license</a>
          <a className="text-button" href="./third-party-notices.txt" target="_blank" rel="noreferrer">Third-party licenses</a>
        </div>
      </div>
    </section>
  </div>
}
