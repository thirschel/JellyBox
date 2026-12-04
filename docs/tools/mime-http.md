# MIME / HTTP reference

Curated offline MIME/extension associations, common HTTP statuses, and HTTP method safety/idempotency facts. Empty input exports the selected bundled table; unknown entries fail. Extensions do not establish file content.

## Usage, limits, and caveats

Choose **MIME type**, **File extension**, **HTTP status**, or **HTTP method**. The bundled dataset dated **2026-12-03** contains **27 MIME types**, **37 HTTP statuses**, and **9 HTTP methods**. This is a small reference, not the complete IANA registries or browser file detection. Extension lookup preserves multiple matches in a JSON `matches` array, including both `application/xml` and `text/xml` for `.xml`. An extension association does not establish a file's contents or the correct response Content-Type.

Enter an exact MIME type/subtype without parameters or wildcards, an extension with an optional leading dot (not a filename/path), a three-digit status, or a method name. MIME, extension, and method lookup ignore ASCII case; actual HTTP method names remain case-sensitive. Jellybox trims only surrounding ASCII space and U+0009-U+000D. Empty or ASCII-whitespace-only input exports the complete selected bundled table. Unknown values produce an explicit no-match error without guessing.

The JSON report includes `reference`, `datasetDate`, `coverage`, normalized `query` (null for a table), and `matches`. MIME rows contain `mimeType` and `extensions`; status rows contain `code` and the registered `phrase`; method rows contain `method`, `safe`, and `idempotent`. These protocol properties do not promise safe application behavior, successful retries, or authorization.

Sources: [IANA Media Types](https://www.iana.org/assignments/media-types/), [IANA HTTP Status Codes](https://www.iana.org/assignments/http-status-codes/), [IANA HTTP Methods](https://www.iana.org/assignments/http-methods/), and [RFC 9110](https://www.rfc-editor.org/rfc/rfc9110.html). The MIME table records common extension associations, including [RFC 7303 XML registrations](https://www.rfc-editor.org/rfc/rfc7303.html#section-9), [RFC 9239 JavaScript registrations](https://www.rfc-editor.org/rfc/rfc9239.html#section-6), and [RFC 7763 Markdown registration](https://www.rfc-editor.org/rfc/rfc7763.html#section-6). The bundle contains factual identifiers and flags, not copied explanatory prose. It excludes unbundled registrations and temporary/nonstandard status codes.

Inclusive limits: **256 input UTF-16 code units**, including surrounding whitespace, and **32,768 complete JSON output code units**. Exceeding either limit fails without truncation. The core and data load only when run. Results stay inert text in tab memory until explicit Copy or `.json` Download, outside storage, routes, logs, and network requests.

[All tools](README.md) · [Privacy and browser behavior](../privacy.md) · [Shared limits](../limits.md)
