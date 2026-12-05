import type { Ref } from 'react'
import { version } from '../../package.json'
import { NATIVE_LIMITS } from '../../shared/native-pdf'
import { MAX_SAVED_BYTES, MAX_SAVED_FILES } from '../saved-files/store'
import { Icon } from './Icon'

const repository = 'https://github.com/thirschel/JellyBox'

export function AboutScreen({ headingRef }: { headingRef: Ref<HTMLHeadingElement> }) {
  return <div className="settings">
    <header className="settings-heading">
      <h1 ref={headingRef} tabIndex={-1}>About Jellybox</h1>
      <p>A self-hosted toolbox for text, data, files, and PDFs.</p>
    </header>

    <section className="settings-section" aria-labelledby="version-heading">
      <h2 id="version-heading">Version</h2>
      <div className="settings-row">
        <p>Version {version} · MIT licensed</p>
        <div className="settings-actions">
          <a className="text-button" href={`${repository}/blob/master/LICENSE`} target="_blank" rel="noreferrer">MIT license</a>
          <a className="text-button" href="./third-party-notices.txt" target="_blank" rel="noreferrer">Third-party licenses</a>
        </div>
      </div>
    </section>

    <section className="settings-section" aria-labelledby="github-heading">
      <h2 id="github-heading">GitHub</h2>
      <div className="settings-row">
        <div className="settings-copy"><h3>thirschel/JellyBox</h3><p>Browse the source and releases, or report an issue.</p></div>
        <div className="settings-actions">
          <a className="text-button" href={repository} target="_blank" rel="noreferrer">Source code<Icon name="arrow_forward" size={16} /></a>
          <a className="text-button" href={`${repository}/releases`} target="_blank" rel="noreferrer">Releases</a>
          <a className="text-button" href={`${repository}/issues/new`} target="_blank" rel="noreferrer">Report an issue</a>
        </div>
      </div>
      <p className="settings-hint">GitHub links open in a new tab. GitHub handles those visits under its own privacy policy.</p>
    </section>

    <section className="settings-section" aria-labelledby="privacy-heading">
      <h2 id="privacy-heading">Data &amp; privacy</h2>
      <div className="settings-privacy">
        <div><h3>Browser processing</h3>
          <p>Browser tools process inputs in this tab and its workers without uploading them. Jellybox clears the workspace when you switch tools. It does not save pasted text, search terms, intermediate values, or generated outputs.</p>
        </div>
        <div><h3>Preferences and saved tools</h3>
          <p>Theme, tool behavior, favorites, recent tool IDs and timestamps, and saved tool definitions use local storage. Saving a Build-A-Tool recipe keeps its name, steps, and settings, not your input or results. Data does not sync across browsers or devices.</p>
        </div>
        <div><h3>Optional file copies</h3>
          <p>Automatic file saving is off by default. If you enable it in Settings, newly opened browser-local originals, including names and contents, stay in this browser&apos;s IndexedDB. Jellybox keeps at most {MAX_SAVED_FILES} files and {MAX_SAVED_BYTES / (1024 * 1024)} MiB total, removing the oldest copies when full. It excludes generated outputs, pasted text, and native PDF selections.</p>
        </div>
        <div><h3>Native PDF tools</h3>
          <p>These tools send document bytes and operation details to this Jellybox server only after fresh consent and an explicit server action. They do not send your file names or paths. The server uses private temporary storage, removes inputs after processing, and schedules completed results for deletion after {NATIVE_LIMITS.expiryMs / 60_000} minutes.</p>
          <p>If Jellybox cannot confirm cleanup, treat temporary server files as retained. Resetting local data does not delete server jobs.</p>
        </div>
        <div><h3>Agent access (MCP)</h3>
          <p>HTTP MCP is off by default and after each server restart. When enabled, it accepts calls from clients with the current connection key. MCP cannot access browser inputs, saved copies, or PDF jobs. Jellybox does not store MCP arguments or results, but your agent client may send them to its model provider.</p>
        </div>
        <div><h3>Your data controls</h3>
          <p>Use Settings to delete saved copies or reset Jellybox&apos;s local data. Browser storage is not an encrypted vault or a backup; anyone with access to this browser profile may read saved data. Browser cleanup can remove it. Deletion is not secure erasure and does not change source files on your device.</p>
          <p>Copy and Download happen only when you choose those actions. Your browser, clipboard, downloads, and extensions have their own data handling.</p>
        </div>
      </div>
      <p className="settings-hint">Jellybox has no accounts, server database, analytics, or telemetry. Assets ship with the app, without external fonts or CDNs. Browser tools use no external processing APIs.</p>
      <div className="settings-row">
        <a className="button" data-workspace-navigation href="#settings/data">Manage local data<Icon name="tune" size={16} /></a>
        <a className="text-button" href={`${repository}/blob/master/docs/privacy.md`} target="_blank" rel="noreferrer">Privacy documentation<Icon name="arrow_forward" size={16} /></a>
      </div>
    </section>
  </div>
}
