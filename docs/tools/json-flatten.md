# JSON flatten / unflatten

Convert JSON to typed RFC 6901 node records and rebuild it. Includes root/empty containers, source object order, and raw primitive tokens; rejects ambiguous or colliding paths.

## Usage, limits, and caveats

Flatten produces a JSON array of typed node records in **depth-first, parent-before-child order**. Object property order follows record order, even for numeric-looking keys. Each record has exactly `path` and `kind`; primitive records also have `json`, a string containing the original JSON primitive token. Container kinds are `object` and `array`. Include a record for the root and each empty container.

For `{"a/b":[1e400,{}]}`, the records are:

```json
[
  {"path":"","kind":"object"},
  {"path":"/a~1b","kind":"array"},
  {"path":"/a~1b/0","kind":"primitive","json":"1e400"},
  {"path":"/a~1b/1","kind":"object"}
]
```

Paths follow RFC 6901: `""` identifies the root, `/` separates segments, `~0` means `~`, and `~1` means `/`. `"/"` identifies an empty object key; dots have no special meaning. The primitive `json` field must contain exactly one token without surrounding whitespace: `{"path":"","kind":"primitive","json":"\"\\u0061\""}` represents the JSON string `"\u0061"`.

Unflatten requires the root first, explicit existing parents, and contiguous array indices `0`, `1`, ... without leading zeros. It rejects duplicate pointers, duplicate decoded object keys, malformed escapes, missing parents, primitive/child collisions, sparse arrays, unknown fields/kinds, and reopening an earlier subtree. Prototype-like names remain own inert data. It preserves primitive spelling and object/array order; it formats with two spaces and regenerates object-key escapes, so source whitespace and key escape spelling do not round-trip.

Inclusive limits: flatten accepts **100,000 source UTF-16 code units**; unflatten accepts **500,000 record-input code units**, including whitespace, with two metadata container levels and 40,001 metadata value nodes. Both directions allow **10,000 data node records**, **40 reconstructed/source container levels** (root container = 1), and **500,000 complete output code units**. Each raw primitive token also obeys the 100,000-unit parser limit. Any exceeded bound fails without truncation. Source JSON uses the [key sorter's duplicate-key and surrogate rules](json-sort.md). The core loads on run; copy/download export the complete `.json` result, and content stays outside network requests, storage, routes, and logs.

[All tools](README.md) · [Privacy and browser behavior](../privacy.md) · [Shared limits](../limits.md)
