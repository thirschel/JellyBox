# JSON tree viewer

Explore a bounded JSON value through native expandable/collapsible objects and arrays. Shows inert raw primitive tokens in source order; copies/downloads the full original JSON.

## Usage, limits, and caveats

The tree uses native `details` / `summary` disclosures and nested lists, with keyboard Enter/Space support. The root container starts expanded and nested containers start collapsed; scalar roots and empty containers also work. Each summary identifies an object/array and its property/item count. Keys and primitive values display as inert text with their original JSON spelling, including number tokens such as `9007199254740993`, `1e400`, and `-0`. Object keys retain source order rather than JavaScript's integer-key enumeration order.

Inclusive limits: **100,000 input/output UTF-16 code units**, including original whitespace, **20 container levels** (root container = 1), and **2,000 rendered value nodes including the root**, with keys excluded from that count. Larger/deeper trees fail before rendering rather than hiding or truncating nodes. The shared parser rejects duplicate decoded keys and literal unpaired surrogates while retaining escaped surrogate tokens.

The parser core and preview component load on demand. Copy and `.json` download retain the complete original input, not a reconstruction or visible-only subset. Expand **Original JSON** for a read-only source view and manual copying if clipboard access fails. If the preview module cannot load, a focused error and original-source view remain available. Inputs/results stay in this tab, outside network requests, storage, routes, and logs; navigating away clears the tree and source.

[All tools](README.md) · [Privacy and browser behavior](../privacy.md) · [Shared limits](../limits.md)
