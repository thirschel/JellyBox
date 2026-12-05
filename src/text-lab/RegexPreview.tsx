import { useRef } from 'react'
import { z } from 'zod'
import { MAX_REGEX_PATTERN_UNITS } from './model'

const capture = z.object({ index: z.number().int().nonnegative(), length: z.number().int().nonnegative(), value: z.string() })
const report = z.object({
  matches: z.array(capture.extend({
    captures: z.array(capture.nullable()),
    groups: z.record(z.string(), capture.nullable()).nullable(),
  })),
})
export type RegexMatch = z.infer<typeof report>['matches'][number]

function groupColor(group: number): string {
  return `regex-color-${(group - 1) % 6 + 1}`
}

type PatternCapture = { group: number; start: number; end: number; name?: string }

function patternCaptures(pattern: string): PatternCapture[] {
  const captures: PatternCapture[] = []
  const stack: (PatternCapture | null)[] = []
  let group = 0
  let inClass = false
  for (let index = 0; index < pattern.length; index++) {
    const character = pattern[index]
    if (character === '\\') { index++; continue }
    if (character === '[') { inClass = true; continue }
    if (character === ']') { inClass = false; continue }
    if (inClass) continue
    if (character === ')') {
      const capture = stack.pop()
      if (capture) capture.end = index + 1
      continue
    }
    if (character !== '(') continue
    const named = pattern[index + 1] === '?' && pattern[index + 2] === '<'
      && pattern[index + 3] !== '=' && pattern[index + 3] !== '!'
    if (pattern[index + 1] === '?' && !named) { stack.push(null); continue }
    const capture: PatternCapture = { group: ++group, start: index, end: pattern.length }
    captures.push(capture)
    stack.push(capture)
    if (named) {
      const end = pattern.indexOf('>', index + 3)
      if (end !== -1) {
        capture.name = pattern.slice(index + 3, end).replace(/\\u\{([0-9a-f]+)\}|\\u([0-9a-f]{4})/gi,
          (escape, point: string | undefined, unit: string | undefined) => {
            const code = Number.parseInt(point ?? unit!, 16)
            return code <= 0x10ffff ? String.fromCodePoint(code) : escape
          })
        index = end
      }
    }
  }
  return captures
}

export function RegexPatternEditor({ pattern, onChange }: { pattern: string; onChange: (value: string) => void }) {
  const backdrop = useRef<HTMLPreElement>(null)
  const oversized = pattern.length > MAX_REGEX_PATTERN_UNITS
  const captures = oversized ? [] : patternCaptures(pattern)
  const boundaries = [...new Set([0, pattern.length, ...captures.flatMap(capture => [capture.start, capture.end])])].sort((a, b) => a - b)
  return <><div className="regex-pattern-editor">
    <pre className="code-editor regex-pattern-backdrop" ref={backdrop} aria-hidden="true">
      {boundaries.map((position, index) => {
        const next = boundaries[index + 1] ?? position
        if (next === position) return null
        const capture = captures.findLast(capture => capture.start <= position && capture.end >= next)
        return capture ? <mark key={position} className={`regex-group-highlight ${groupColor(capture.group)}`}
          data-group={capture.group} title={`Group ${capture.group}`}>{pattern.slice(position, next)}</mark>
          : pattern.slice(position, next)
      })}{'\n'}
    </pre>
    <textarea className="code-editor" rows={2} value={pattern} wrap="off" spellCheck={false} autoCapitalize="off"
      aria-label="Pattern (no / delimiters)" aria-describedby={`text-lab-guidance${oversized ? ' regex-pattern-limit' : ''}`}
      onChange={(event) => onChange(event.target.value)}
      onScroll={(event) => {
        if (backdrop.current) {
          backdrop.current.scrollTop = event.currentTarget.scrollTop
          backdrop.current.scrollLeft = event.currentTarget.scrollLeft
        }
      }} />
  </div>{oversized && <p className="option-note" id="regex-pattern-limit" role="status">Pattern highlighting is paused above 2,000 UTF-16 units. Shorten the pattern before running.</p>}</>
}

function highlightedMatch(input: string, match: RegexMatch) {
  const start = match.index
  const end = start + match.length
  const captures = match.captures.flatMap((value, index) => value
    && value.index >= start && value.index + value.length <= end
    ? [{ ...value, group: index + 1 }] : [])
  const boundaries = [...new Set([start, end, ...captures.flatMap(value => [value.index, value.index + value.length])])].sort((a, b) => a - b)
  return boundaries.map((position, index) => {
    const next = boundaries[index + 1] ?? position
    // Prefer later-numbered groups so nested captures remain visible.
    const group = captures.findLast(value => value.length > 0 && value.index <= position && value.index + value.length >= next)
    return <span key={position}>
      {captures.filter(value => value.length === 0 && value.index === position).map(value =>
        <mark key={value.group} className={`regex-zero-width regex-group-highlight ${groupColor(value.group)}`}
          data-group={value.group} title={`Group ${value.group}: ${position} (empty)`} />)}
      {next > position && (group ? <mark className={`regex-group-highlight ${groupColor(group.group)}`}
        data-group={group.group} title={`Group ${group.group}: ${group.index}-${group.index + group.length}`}>{input.slice(position, next)}</mark>
        : input.slice(position, next))}
    </span>
  })
}

export function readRegexMatches(text: string): RegexMatch[] | null {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error
    return null
  }
  const parsed = report.safeParse(value)
  return parsed.success ? parsed.data.matches : null
}

export function RegexEditor({ input, matches, error, onChange }: {
  input: string
  matches: RegexMatch[]
  error: boolean
  onChange: (value: string) => void
}) {
  const backdrop = useRef<HTMLPreElement>(null)
  const parts = []
  let end = 0
  for (const [index, match] of matches.entries()) {
    parts.push(input.slice(end, match.index))
    parts.push(<mark key={index} className={match.length ? 'regex-highlight' : 'regex-zero-width'}
      title={`Match ${index + 1}: ${match.index}-${match.index + match.length}`}>{highlightedMatch(input, match)}</mark>)
    end = match.index + match.length
  }
  parts.push(input.slice(end), '\n')
  return <div className="regex-editor">
    <pre className="code-editor regex-backdrop" ref={backdrop} aria-hidden="true">{parts}</pre>
    <textarea id="text-lab-input" className="code-editor" value={input} wrap="off"
      spellCheck={false} autoCapitalize="off" placeholder="Type or paste text to search..."
      aria-invalid={error} aria-describedby={error ? 'text-lab-guidance text-lab-error' : 'text-lab-guidance'}
      onChange={(event) => onChange(event.target.value)}
      onScroll={(event) => {
        if (backdrop.current) {
          backdrop.current.scrollTop = event.currentTarget.scrollTop
          backdrop.current.scrollLeft = event.currentTarget.scrollLeft
        }
      }} />
  </div>
}

function CaptureRow({ label, value, group }: { label: string; value: z.infer<typeof capture> | null; group?: number }) {
  return <div className={`regex-capture${group ? ` ${groupColor(group)}` : ''}`} data-group={group}>
    <span>{label}</span>
    <span className="regex-position">{value ? `${value.index}-${value.index + value.length}` : 'Unmatched'}</span>
    <code>{value ? value.value || '(empty)' : '-'}</code>
  </div>
}

export function RegexMatches({ matches, pattern }: { matches: RegexMatch[]; pattern: string }) {
  const names = new Map<string, number[]>()
  for (const capture of patternCaptures(pattern)) {
    if (capture.name !== undefined) names.set(capture.name, [...(names.get(capture.name) ?? []), capture.group])
  }
  return <div className="regex-matches">
    {matches.map((match, index) => <section className="regex-match" key={index} aria-label={`Match ${index + 1}`}>
      <CaptureRow label={`Match ${index + 1}`} value={match} />
      {match.captures.map((value, group) => <CaptureRow key={group} label={`Group ${group + 1}`} value={value} group={group + 1} />)}
      {Object.entries(match.groups ?? {}).map(([name, value]) => <CaptureRow key={name} label={`Group <${name}>`} value={value}
        group={names.get(name)?.find(group => match.captures[group - 1] !== null) ?? names.get(name)?.[0]} />)}
    </section>)}
  </div>
}

const reference = [
  ['[abc]', 'One character from the set'],
  ['[^abc]', 'One character outside the set'],
  ['[a-z]', 'A character in the range'],
  ['.', 'Any character except a line break (unless s)'],
  ['\\d / \\D', 'Digit / non-digit'],
  ['\\w / \\W', 'Word / non-word character'],
  ['\\s / \\S', 'Whitespace / non-whitespace'],
  ['^ / $', 'Start / end of input (or line with m)'],
  ['\\b', 'Word boundary'],
  ['* / + / ?', 'Zero or more / one or more / optional'],
  ['{n,m}', 'Between n and m repetitions'],
  ['*? / +?', 'Lazy repetition'],
  ['a|b', 'Either alternative'],
  ['(abc)', 'Numbered capture'],
  ['(?<name>abc)', 'Named capture'],
  ['(?:abc)', 'Non-capturing group'],
  ['(?=abc) / (?!abc)', 'Positive / negative lookahead'],
  ['(?<=abc) / (?<!abc)', 'Positive / negative lookbehind'],
  ['\\1 / \\k<name>', 'Numbered / named backreference'],
]

export function RegexReference() {
  return <section className="editor-panel regex-reference" aria-label="Regex quick reference">
    <div className="editor-heading"><span className="editor-label">Quick reference</span><span className="input-length">ECMAScript</span></div>
    <dl>{reference.map(([token, description]) => <div key={token}><dt><code>{token}</code></dt><dd>{description}</dd></div>)}</dl>
    <p className="result-message"><code>g</code> all matches · <code>i</code> ignore case · <code>m</code> multiline · <code>s</code> dot all · <code>u</code> Unicode · <code>y</code> sticky</p>
  </section>
}
