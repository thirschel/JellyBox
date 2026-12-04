import type { ContrastReport } from '../tools/contrast-checker'

export function ContrastPreview({ report }: { report: ContrastReport }) {
  return <section className="contrast-preview" aria-label="Text contrast report">
    <p className="contrast-ratio"><strong>{report.displayRatio}</strong><span>Contrast ratio</span></p>
    <figure className="contrast-sample">
      <svg viewBox="0 0 360 88" aria-hidden="true" focusable="false">
        <rect width="360" height="88" fill={report.background.hex} />
        <text x="180" y="52" textAnchor="middle" fill={report.foreground.hex}>Sample text</text>
      </svg>
      <figcaption>Foreground {report.foreground.hex} on background {report.background.hex}. Color sample only.</figcaption>
    </figure>
    <table className="contrast-checks">
      <caption>WCAG 2.2 text contrast</caption>
      <thead><tr><th scope="col">Text</th><th scope="col">Level</th><th scope="col">Minimum</th><th scope="col">Result</th></tr></thead>
      <tbody>{report.checks.map((check) => <tr key={`${check.textSize}-${check.level}`}>
        <th scope="row">{check.textSize}</th>
        <td>{check.level}</td>
        <td>{check.minimumRatio}:1</td>
        <td><strong>{check.passes ? 'Pass' : 'Fail'}</strong></td>
      </tr>)}</tbody>
    </table>
  </section>
}
