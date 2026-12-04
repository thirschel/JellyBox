# URL tracking cleaner

Remove documented tracking parameters from absolute HTTP(S) URLs and export JSON containing the cleaned URL and ordered removed entries. Preserves unrelated raw URL spelling; does not open or fetch URLs.

## Usage, limits, and caveats

The JSON report contains `cleanedUrl` and `removedParameters`, an ordered array of `{ name, value, raw }` entries. Names and values use form decoding (`+` means space); `raw` preserves the removed entry's original query spelling. Matching ignores name case and removes only `utm_*` (including `utm_`), `fbclid`, `gclid`, `dclid`, and `msclkid`. Unknown parameters stay unchanged. This list does not detect all tracking.

The cleaner uses the URL parser's HTTP(S) admission checks without serializing its normalized URL. It also rejects invalid percent-encoded UTF-8 anywhere in the URL rather than substituting replacement characters. It preserves unrelated parameters, duplicates, order, bare keys, `+` versus `%20`, percent-escape case, credentials, path, hostname spelling, and fragments. **Removing parameters can still invalidate signed URLs.** Credentials and removed values remain visible in the report.

Query entries split on `&` and the first `=`. Empty `&` segments stay in place and do not count as pairs. With zero removals, the complete URL stays unchanged, including an explicit empty `?` or `#`. If removal leaves no query segments, the cleaner removes `?`; retained empty segments can keep an empty query delimiter. For example, `?utm_source=x` disappears, but `?&utm_source=x` becomes `?`. A `?` inside the fragment does not start a query.

Inclusive limits: **65,536 input UTF-16 code units**, **1,000 nonempty query entries**, and **100,000 code units for the complete JSON report**. Oversized input or output fails without truncation. Copy and download export the complete JSON report. All processing stays in tab memory; URLs remain inert text, outside requests, routes, logs, and storage.

[All tools](README.md) · [Privacy and browser behavior](../privacy.md) · [Shared limits](../limits.md)
