# Regex tester

Browser ECMAScript RegExp patterns, explicit g/i/m/s/u/y flags, matches, numbered captures and named groups with UTF-16 positions. Worker-only compilation/execution; complete JSON copy/download.

The expanded workspace highlights matches directly behind the editable test text. The right-hand sidebar lists each match, numbered and named captures, and their start/end positions, followed by an ECMAScript quick reference. Empty matches appear as vertical markers; unmatched groups are labeled. Long lines scroll horizontally, with highlights following the editor. Editing any input clears obsolete highlights and match details immediately. Copy and Download export the complete JSON, not the visual preview.

Capture groups use a consistent six-color palette in the editable pattern, test text, and sidebar, repeating after group 6. Pattern highlighting updates as you type, including unfinished groups; it is a visual guide, not syntax validation. It pauses with a visible notice above the 2,000-unit pattern limit without truncating your input. Named aliases share their numbered group's color. Nested captures show the inner group's color; lookaround captures outside the full match remain in the sidebar rather than highlighting unrelated text.

## Usage, limits, and caveats

The tester runs after a **300 ms pause** in edits. Turn on **Settings > Explicit run button** for manual runs. Combined pattern and test text above 50,000 UTF-16 code units require **Test pattern** in either mode. Ctrl / Cmd + Enter runs immediately. Automatic errors do not move focus from the editor.

Each run uses one short-lived same-origin module worker with a **30-second absolute deadline**. Regex compilation and execution stay inside the worker, including catastrophic backtracking. Cancel, input/options changes, and navigation terminate old work. Input/render revision guards prevent stale replies and pending copy/download feedback from publishing after a change. The tool has no main-thread, upload, or native fallback.

Enter an **ECMAScript pattern without `/` delimiters**. Slashes remain literal pattern characters. Supported flags are `g`, `i`, `m`, `s`, `u`, and `y`, each at most once. Without `g` or `y`, the tester returns the first match. `g` searches successive positions; `y` starts at index zero and repeats only while matches touch the previous end. With both, sticky anchoring applies. A zero-width match advances one UTF-16 code unit, or one Unicode code point with `u`; a match at the end appears once. Empty patterns and empty test text are valid. PCRE/.NET dialects, replacement expressions, arbitrary JavaScript, and pattern libraries are outside this version.

The JSON contains complete match values, zero-based **UTF-16 code-unit indices and lengths**, numbered captures in group order starting at 1, and named groups. Each participating capture has its own value/index/length, including lookaround captures outside the full match; unmatched captures are `null`. No named groups means `groups: null`. The worker uses internal RegExp match indices (`d`), requiring a current browser; the public flags remain the six listed above. A no-match result exports an empty `matches` array with an exact zero count. Captured HTML stays text.

| Regex resource | Inclusive limit |
| --- | --- |
| Pattern / test text | 2,000 / 100,000 UTF-16 code units |
| Matches / numbered captures per match | 1,000 / 100 |
| Total capture entries | 10,000; numbered and named entries count separately, including unmatched groups |
| Complete JSON | 500,000 UTF-16 code units, including JSON escaping and metadata |

The worker checks capture and escaped-output expansion as it builds JSON. If the complete result exceeds a bound, the run fails without partial output or a truncated total.

[All tools](README.md) · [Privacy and browser behavior](../privacy.md) · [Shared limits](../limits.md)
