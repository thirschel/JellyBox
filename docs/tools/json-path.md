# JSONPath Tester

Query one JSON document with a **child-selector subset**, not full JSONPath support. Enter the document and expression in separate fields, or choose **Use example**; results update after a 300 ms pause. Turn on **Settings > Explicit run button** to use **Run JSONPath** instead. Inputs totaling over 50,000 UTF-16 code units stay manual in either mode. Ctrl / Cmd + Enter runs immediately. Clear empties both fields. Editing either field clears the previous result and disables its exports until the next run.

## Supported grammar

Start with `$` for the whole document, then combine these child segments:

| Segment | Meaning |
| --- | --- |
| `.name` | Own object property. Names match ASCII `[A-Za-z_][A-Za-z0-9_]*`. |
| `["quoted key"]` or `['quoted key']` | Own object property with any decoded key, including empty, punctuation, Unicode, or prototype-like names. |
| `[0]` | Direct, zero-based array index. Decimal integers from 0 through 9007199254740991, with no signs or leading zeros except `0`. |
| `.*` or `[*]` | Immediate object values in source-key order, or array items in ascending index order. |

Quoted keys accept JSON escapes: `\"`, `\\`, `\/`, `\b`, `\f`, `\n`, `\r`, `\t`, and `\uXXXX`. Single-quoted keys also accept `\'`; unescaped double quotes are ordinary characters inside them. Escape control characters and the enclosing quote. For example, `$["a.b"]["quote\"key"]` treats the dot and quote as key characters. Keys compare decoded UTF-16 strings without Unicode normalization.

ASCII space, tab, CR, and LF may surround the query and may surround a selector inside brackets, such as `$[ "a.b" ][ 0 ]`. Whitespace between child segments, a BOM, and other whitespace fail. The report retains the original query text, including accepted whitespace.

Recursive descent (`..`), negative indices, slices, unions/multiple selectors, filters, scripts, functions, parent/current-node selectors, regexes, and bare property paths are unsupported and produce errors. The tester validates the entire query before selecting anything, even when an earlier segment would have no matches. It does not evaluate code, open URLs, fetch documents, or use a native engine.

## Matches and exports

The result, clipboard copy, and `jellybox-json-path.json` download contain the same complete JSON report:

```json
{
  "query": "$.items[*].value",
  "matchCount": 2,
  "matches": [
    { "path": "/items/0/value", "kind": "number", "json": "9007199254740993" },
    { "path": "/items/1/value", "kind": "null", "json": "null" }
  ]
}
```

Each match has an RFC 6901 JSON Pointer `path`, its `kind` (`object`, `array`, `string`, `number`, `boolean`, or `null`), and a `json` **string containing the complete matched JSON snapshot**. The empty pointer `""` identifies the root; `/` escapes as `~1`, and `~` as `~0`. These pointers identify results; they are not JSONPath expressions.

Snapshot strings preserve raw number, string, and object-key tokens, including `9007199254740993`, `1e400`, `-0`, and original escape spelling. Containers use two-space indentation; source whitespace does not round-trip. Parsing the outer report does not round the matched numbers. A downstream consumer that parses a snapshot with JavaScript `JSON.parse` can still lose numeric precision.

Downloads contain the displayed report's exact UTF-8 bytes. The browser passes the complete report to the clipboard API; the clipboard platform may normalize formatting line endings, such as LF to CRLF on Windows.

Missing properties, out-of-range indices, and selectors applied to the wrong type select nothing. Arrays do not expose object properties such as `length` or `"0"`; strings and other scalars have no children. `$` matches scalar roots and empty containers. A valid query with no matches exports `matchCount: 0` and `matches: []`; a matched JSON `null` exports one typed match with `json: "null"`. Equal values at different locations remain separate matches. Wildcards concatenate results in parent/source order without sorting or deduplicating values.

The shared token-preserving parser validates the whole document, including unselected branches. It rejects malformed JSON, duplicate decoded object keys (including escape-equivalent keys), and literal unpaired surrogates. It retains escaped surrogate tokens and permits quoted query escapes to address such keys. Prototype-like names remain inert own data; the tester does not traverse JavaScript prototypes.

## Bounds and ownership

Inclusive limits:

| Resource | Limit |
| --- | --- |
| Document, including whitespace | 100,000 UTF-16 code units |
| Document containers | 40 levels, with the root container at level 1 |
| Document values | 10,000 nodes, including root; object keys do not count as nodes |
| Query, including whitespace | 4,096 UTF-16 code units |
| Query child segments after `$` | 64 |
| Matches at each selection step | 1,000, including intermediate selections |
| Complete exported report | 500,000 UTF-16 code units, including query, paths, snapshot escaping, and formatting |

The bounded parser, child-only traversal, and segment/match caps bound main-thread work. Intermediate selections keep path-segment references rather than expanding long ancestor keys into repeated pointer strings. Exceeding any bound fails with an explicit error and no partial or truncated report, even if a later selector could reduce an oversized intermediate selection.

The query core loads on the first run. Input edits, Clear, and confirmed navigation invalidate pending results and release owned download URLs; a prevented navigation keeps the current work. Copy/download require the current result. The document, query, and report stay in tab memory, outside network requests, storage, routes, and logs. Existing Recent stores only tool IDs/times; saved original files remain opt-in and unchanged.

[All tools](README.md) · [Privacy and browser behavior](../privacy.md) · [Shared limits](../limits.md)
