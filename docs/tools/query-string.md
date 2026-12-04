# Query string

Parses query text to an ordered JSON array of two-string `[key, value]` pairs, or builds URL form query text from that array. Preserves duplicate keys, empty keys/values, order, and Unicode. Strict percent/UTF-8 decoding; `+` means space and `%2B` means literal plus.

## Usage, limits, and caveats

Query string parsing removes at most one leading `?`, splits on `&` and the first `=` in each segment, and skips empty segments. Empty input, `?`, and `&&` produce `[]`; a key-only parameter becomes `["key", ""]`, while `=` becomes `["", ""]`. Whitespace stays data, and `#` stays literal rather than starting a fragment. Full URLs and URL-like leading prefixes (`scheme:` or `//`, including after leading whitespace) produce an error; copy just the query, or percent-encode an intentional URL-like leading key. URLs inside values remain data and are not fetched. Builder input must contain two strings per pair, with no coercion or nested values. Building uses `URLSearchParams` form escaping, emits no leading `?`, and turns `[]` into an empty query. Parsing then building normalizes escapes and key-only syntax; it preserves pairs rather than source spelling. Both directions reject unpaired Unicode surrogates.

Inclusive limits: **100,000 input UTF-16 code units**, **500,000 output code units**, **1,000 pairs**, and **two JSON container levels** (the outer array and pair arrays).

[All tools](README.md) · [Privacy and browser behavior](../privacy.md) · [Shared limits](../limits.md)
