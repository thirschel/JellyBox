import type { WhitespaceInspection } from '../tools/whitespace-visualizer'

export function WhitespacePreview({ inspection }: { inspection: WhitespaceInspection }) {
  return <>
    <p className="input-hint" id="whitespace-legend">
      Boxed SP = U+0020 space; TAB = U+0009; LF = line feed; EOF = end of source.
      {' '}xN counts a repeated run. Dashed SP/TAB boxes mark trailing whitespace.
      {' '}Unboxed text stays literal, even if it spells a marker. This view is not column-aligned.
    </p>
    <div className="whitespace-view" id="tool-output" role="region" aria-label="Whitespace view (read-only)" aria-describedby="whitespace-legend whitespace-ending" tabIndex={0}>
      {inspection.lines.length ? <ol className="whitespace-lines">
        {inspection.lines.map((line, lineIndex) => <li key={lineIndex}>
          <span className="whitespace-line-number" aria-hidden="true">{lineIndex + 1}</span>
          <span className="whitespace-line-content">
            {line.runs.map((run, runIndex) => run.kind === 'text'
              ? <bdi className="whitespace-text" key={runIndex}>{run.text}</bdi>
              : <span
                className={`whitespace-marker${run.trailing ? ' is-trailing' : ''}`}
                key={runIndex}
                role="img"
                aria-label={`${run.count} ${run.kind === 'space' ? 'U+0020 space' : 'TAB'}${run.count === 1 ? '' : 's'}${run.trailing ? ', trailing' : ''}`}
              >{run.kind === 'space' ? 'SP' : 'TAB'}{run.count > 1 ? ` x${run.count}` : ''}</span>)}
            <span className="whitespace-marker whitespace-ending" role="img" aria-label={line.ending === 'LF' ? `${line.runs.length ? '' : 'Blank line; '}LF line ending` : 'End of source; no final newline'}>{line.ending === 'LF' ? 'LF' : 'EOF'}</span>
          </span>
        </li>)}
      </ol> : <p className="whitespace-empty">Empty source.</p>}
    </div>
    <p className="result-message" id="whitespace-ending">{inspection.finalNewline ? 'Final newline: LF.' : 'No final newline.'} A terminating LF ends the last line without adding an empty line.</p>
    <details className="whitespace-source">
      <summary>Source snapshot (LF-normalized)</summary>
      <textarea className="code-editor output-editor" value={inspection.source} readOnly spellCheck={false} autoComplete="off" aria-label="Source snapshot (LF-normalized)" />
    </details>
  </>
}
