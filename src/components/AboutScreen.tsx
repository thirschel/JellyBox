import type { Ref } from 'react'
import { version } from '../../package.json'
import { NATIVE_LIMITS } from '../../shared/native-pdf'
import { MAX_SAVED_BYTES, MAX_SAVED_FILES } from '../saved-files/store'
import { Icon } from './Icon'

const GITHUB_URL = 'https://github.com/thirschel/JellyBox'

export function AboutScreen({ headingRef }: { headingRef: Ref<HTMLHeadingElement> }) {
  return <div className="about">
    <header className="about-heading">
      <h1 ref={headingRef} tabIndex={-1}>About Jellybox</h1>
      <p>A self-hosted toolbox for text, data, files, images, and PDFs.</p>
    </header>

    <section className="about-section" aria-labelledby="about-project-heading">
      <h2 id="about-project-heading">Version and project</h2>
      <dl className="about-build">
        <div><dt>Version</dt><dd>{version}</dd></div>
        <div><dt>License</dt><dd><a href={`${GITHUB_URL}/blob/master/LICENSE`} target="_blank" rel="noreferrer">MIT</a></dd></div>
        <div><dt>GitHub</dt><dd><a href={GITHUB_URL} target="_blank" rel="noreferrer">thirschel/JellyBox<Icon name="arrow_forward" size={16} /></a></dd></div>
      </dl>
      <div className="about-links">
        <a className="text-button" href={`${GITHUB_URL}/issues`} target="_blank" rel="noreferrer">Report an issue<Icon name="arrow_forward" size={16} /></a>
        <a className="text-button" href={`${GITHUB_URL}/blob/master/README.md`} target="_blank" rel="noreferrer">Documentation<Icon name="arrow_forward" size={16} /></a>
        <a className="text-button" href="./third-party-notices.txt" target="_blank" rel="noreferrer">Third-party licenses</a>
      </div>
      <p className="about-note">GitHub links open a new tab. This page does not fetch data from GitHub.</p>
    </section>

    <section className="about-section" aria-labelledby="about-privacy-heading">
      <h2 id="about-privacy-heading">Data and privacy</h2>
      <p className="about-intro">Jellybox has no accounts, server database, or telemetry. Fonts and other assets ship with the app, without external CDNs, analytics, or third-party processing APIs.</p>
      <dl className="about-data">
        <div>
          <dt>Browser tools</dt>
          <dd><p>Browser tools process inputs in this tab or its workers without uploading them. Text inputs and generated outputs are not saved in browser storage. Switching tools clears the workspace.</p></dd>
        </div>
        <div>
          <dt>Saved browser data</dt>
          <dd>
            <p>Theme, tool behavior, favorites, recent tool IDs and last-opened times, and saved Build-A-Tool definitions use local storage. Recipes do not include your inputs or results.</p>
            <p>File-copy saving is off by default. If you opt in through Settings, IndexedDB keeps up to {MAX_SAVED_FILES} original files and {MAX_SAVED_BYTES / (1024 * 1024)} MiB total, including names and contents. Oldest copies are removed when full. Saved data stays in this browser profile and does not sync.</p>
          </dd>
        </div>
        <div>
          <dt>Native PDF tools</dt>
          <dd>
            <p>PDF merge, extract, and reorder upload files to this Jellybox server only after fresh consent and an explicit action. They do not send client filenames or paths, or save PDFs in browser storage.</p>
            <p>The server removes inputs after processing and expires completed results after {NATIVE_LIMITS.expiryMs / 60_000} minutes. Leaving the tool requests cleanup; Jellybox reports unconfirmed cleanup rather than claiming deletion. These tools do not sanitize or redact PDFs.</p>
          </dd>
        </div>
        <div>
          <dt>Agent access (MCP)</dt>
          <dd><p>HTTP MCP is off by default. If you enable it, agents with the connection key can call supported tools on this server. MCP cannot read your browser inputs or saved copies. Your MCP client may send tool arguments and results to its model provider.</p></dd>
        </div>
        <div>
          <dt>Your controls</dt>
          <dd>
            <p>Use Settings to delete saved copies or reset Jellybox browser data. Reset does not delete server jobs or change the server&apos;s MCP setting. Browser storage is not an encrypted vault or a backup; anyone with access to this browser profile may be able to read it. Deletion is not secure erasure.</p>
            <p>Copy and Download act only when you choose them. Your clipboard, downloads, browser extensions, and hosting environment have their own privacy behavior.</p>
          </dd>
        </div>
      </dl>
      <a className="button" data-workspace-navigation href="#settings">Manage local data in Settings<Icon name="arrow_forward" size={16} /></a>
      <p className="about-note"><a href={`${GITHUB_URL}/blob/master/docs/privacy.md`} target="_blank" rel="noreferrer">Read the full privacy documentation on GitHub</a></p>
    </section>
  </div>
}
