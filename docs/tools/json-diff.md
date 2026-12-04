# JSON semantic diff

Compare one `{"left":...,"right":...}` envelope. Ignores object-key order, compares exact decimal values and ordered array indices, and exports a complete JSON Pointer change report with lossless JSON snapshots.

## Usage, limits, and caveats

Enter exactly `{"left":<JSON>,"right":<JSON>}` in the single input editor. The envelope may put `right` first; extra or missing fields and duplicate decoded keys fail. Both sides may contain scalar roots. Object-key order has no meaning; string comparison uses decoded UTF-16 values without Unicode normalization. Arrays compare by index, with no move inference.

Number comparison uses exact mathematical decimal values: `9007199254740993` differs from `9007199254740992`, `1e400` equals `10e399`, and `-0` equals `0`. The comparison normalizes coefficient digits and a BigInt exponent without converting either number to binary64 or allocating a decimal expansion proportional to its exponent.

The JSON report has `equal` and a `changes` array. Each change includes `kind` (`added`, `removed`, or `changed`), an RFC 6901 `path`, and the applicable `beforeJson` / `afterJson` strings. These strings contain complete, two-space-formatted JSON snapshots with original primitive and key tokens, so large numeric values remain exact even when you parse the outer report. The empty path `""` identifies the root. A type change or addition/removal includes one whole subtree, not duplicate descendant changes. Within objects, changes/removals follow left source-key order, then additions follow right source-key order; array indices ascend.

For `{"left":1e400,"right":2e400}`, the result is:

```json
{"equal":false,"changes":[{"kind":"changed","path":"","beforeJson":"1e400","afterJson":"2e400"}]}
```

Inclusive limits: **100,000 input UTF-16 code units** for the complete envelope, **40 container levels including the envelope** (at most 39 inside either side), **10,000 total value nodes including envelope and both sides**, **1,000 changes**, and **500,000 complete report code units**. Exceeding any bound produces an error without a partial/truncated report. The shared parser applies the [key sorter's duplicate-key and surrogate rules](json-sort.md). The browser loads the core on run; copy and `.json` download contain the complete report. Inputs and snapshots stay outside network requests, storage, routes, and logs.

[All tools](README.md) · [Privacy and browser behavior](../privacy.md) · [Shared limits](../limits.md)
