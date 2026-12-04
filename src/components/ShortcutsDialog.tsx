import type { Ref } from 'react'
import { Icon } from './Icon'

export function ShortcutsDialog({ ref }: { ref: Ref<HTMLDialogElement> }) {
  return <dialog ref={ref} className="shortcuts-dialog" aria-labelledby="shortcuts-title">
    <header>
      <h2 id="shortcuts-title">Keyboard shortcuts</h2>
      <form method="dialog"><button className="icon-button" aria-label="Close" title="Close"><Icon name="close" /></button></form>
    </header>
    <section>
      <h3>Outside text fields</h3>
      <dl>
        <div><dt>Find a tool</dt><dd><kbd>/</kbd></dd></div>
        <div><dt>Show keyboard shortcuts</dt><dd><kbd>?</kbd></dd></div>
      </dl>
    </section>
    <section>
      <h3>In tool search</h3>
      <dl>
        <div><dt>Open the first visible match</dt><dd><kbd>Enter</kbd></dd></div>
        <div><dt>Clear the search</dt><dd><kbd>Esc</kbd></dd></div>
      </dl>
    </section>
    <section>
      <h3>In supported text editors</h3>
      <dl><div><dt>Run the current tool</dt><dd><kbd>Ctrl</kbd> / <kbd>Cmd</kbd> + <kbd>Enter</kbd></dd></div></dl>
    </section>
    <p>Press <kbd>Esc</kbd> to close and return to your work.</p>
  </dialog>
}
