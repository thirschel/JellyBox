# Jellybox

Jellybox has 59 browser-local workspaces and three consent-gated native PDF tools (62 total) in one React/TypeScript application. A small Node.js 24 service serves the assets and a same-origin PDF API. Browser tools keep their inputs local; native PDF tools upload selected PDFs to this server after an explicit action and fresh consent. Jellybox has no accounts, server database, or telemetry. Optional saved file copies use browser-local IndexedDB storage.

## Browser-only development

Use Node.js 24 to match the production runtime. The existing browser development path also supports the Node.js versions in `package.json`.

```powershell
npm ci
npm run dev -- --host 127.0.0.1
```

Open the localhost URL that Vite prints. Vite development and preview serve the browser tools; they do not start or proxy the native API.

```powershell
npm test
npm run build
npm run preview -- --host 127.0.0.1
```

## Native service development

Use Linux, Node.js 24, qpdf 12.2.0 at `/usr/bin/qpdf`, and util-linux `prlimit` at `/usr/bin/prlimit`. Run from the repository root so the service can read `dist`. Build before starting Node:

```sh
npm run build
install -d -m 0700 "$HOME/.local/state/jellybox-dev/jobs"
JELLYBOX_SPOOL="$HOME/.local/state/jellybox-dev/jobs" \
  node --max-old-space-size=96 build/server/index.js
```

Standalone Node defaults to `JELLYBOX_BIND=127.0.0.1`, `PORT=8080`, and `JELLYBOX_SPOOL=/var/lib/jellybox/jobs`. The example overrides the spool with a private directory you own. That development directory uses disk, not bounded tmpfs, and the standalone command does not apply the container resource/isolation controls. Use synthetic PDFs for development; use Compose to exercise the shipped Linux environment. Windows/macOS users can run the native service through Docker.

`npm run build` checks both TypeScript projects and produces `dist`, `build/server/index.js`, and compiled shared code under `build/shared`. No production npm install or HTTP framework is needed by the server.

## Run in Docker

Use the supplied Compose file as the canonical hardened recipe. Run these PowerShell commands from this directory:

```powershell
$env:JELLYBOX_HOST_PORT = "8080"
docker compose -p jellybox-native up --build --detach --wait
curl.exe --fail "http://localhost:$env:JELLYBOX_HOST_PORT/healthz"
```

Open `http://localhost:8080`, or choose another unused host port through `JELLYBOX_HOST_PORT`. Compose binds the published port to **127.0.0.1 only**; Node listens on port **8080 inside** the container. Host validation accepts `localhost`, `127.0.0.1`, or `[::1]` with a valid external port, and mutations must match that external origin. Changing the host port does not require changing the internal `PORT`.

| Runtime control | Compose/image setting |
| --- | --- |
| Identity and filesystem | UID/GID 1000:1000, read-only root filesystem, restrictive `0077` umask |
| Writable job storage | Dedicated private **160 MiB tmpfs** at `/var/lib/jellybox/jobs`, mode 0700, UID/GID 1000:1000, `noexec,nosuid,nodev`; no persistent job volume |
| Privileges and processes | All capabilities dropped, `no-new-privileges`, **64 PIDs**, image-provided `tini` as PID 1 for signal forwarding and orphan reaping |
| CPU and memory | **1 CPU**, **768 MiB** memory, equal memory-plus-swap limit so no additional swap, Node old-space heap cap **96 MiB** |

These are ceilings, not measured low-memory guarantees. Node's old-space cap does not bound total RSS, native allocations, subprocesses, or tmpfs usage. The image contains qpdf as its only PDF engine, with its linked distribution libraries. It installs no Office suite, Poppler, fonts, or browser tooling.

The service and qpdf share a UID/container trust domain. These controls are **not an Internet-facing or multi-tenant native-code sandbox**. Do not publish a LAN/wildcard interface or expose an unauthenticated reverse proxy. Adding authenticated HTTPS alone would not establish native-code isolation; broader exposure needs a separate design. `localhost` supplies the browser secure context needed by Web Crypto and clipboard features. Jellybox reports missing browser capabilities instead of using weaker randomness.

To stop and remove only this Compose project's containers and network:

```powershell
docker compose -p jellybox-native down
```

Stopping/restarting invalidates in-memory jobs; tmpfs does not provide persistent artifact storage. File removal and tmpfs teardown do not promise secure erasure.

### Same-origin static and API boundary

One Node listener replaces the previous Nginx runtime. `nginx.conf` remains as static-parity reference material; the image does not copy or run it. Static assets keep their MIME types, GET/HEAD support, security headers, one-year asset caching, and uncached HTML. `/healthz` returns status 200, `text/plain`, and the exact body `ok\n`; the Docker health check verifies it.

Tools use URL fragments such as `/#json` and `/#pdf-merge`. Unknown static paths return a real 404, without an SPA fallback. Only `/api/native/v1` contains native routes. `/api/jobs`, `/api/files`, and unrelated `/api/*` return 404. Unknown native routes return 404 after the API request guards pass; rejected native requests can fail those guards before routing.

The native API supports bounded create/upload/run/status/cancel/result operations, not arbitrary commands, filenames, or filesystem paths. Each action uses a fresh bearer capability kept in tab memory, not URLs, cookies, or browser storage; the server keeps its digest. Host/Origin checks and the `X-Jellybox-Native: 1` header restrict browser requests to the intended loopback origin; mutations require an exact matching Origin. The service sends no CORS allowances and does not trust forwarded headers.

## Workspaces and boundaries

The following 59 workspaces process inputs in the browser. Their worker and local-download APIs remain unchanged.

| Browser workspace | Supported behavior |
| --- | --- |
| JSON | Format with 2 spaces, 4 spaces, or tabs; minify; validate syntax. Preserves number spelling, string escapes, and duplicate keys instead of parsing and reserializing values. |
| JSON key sorter | Sort decoded object keys recursively by UTF-16 code-unit order. Preserves original number/string tokens and array order; rejects duplicate decoded keys. |
| JSON flatten / unflatten | Convert JSON to typed RFC 6901 node records and rebuild it. Includes root/empty containers, source object order, and raw primitive tokens; rejects ambiguous or colliding paths. |
| JSON semantic diff | Compare one `{"left":...,"right":...}` envelope. Ignores object-key order, compares exact decimal values and ordered array indices, and exports a complete JSON Pointer change report with lossless JSON snapshots. |
| JSON tree viewer | Explore a bounded JSON value through native expandable/collapsible objects and arrays. Shows inert raw primitive tokens in source order; copies/downloads the full original JSON. |
| XML formatter / validator | Validate XML 1.0 or format literal structural whitespace in element-only parents with 2 spaces, 4 spaces, or tabs. Preserves markup spelling, mixed content, CDATA, and xml:space-preserve subtrees. DTD-free, UTF-8 declarations only; no external resource processing. |
| JSON string escapes | Encode text as a complete quoted JSON string literal, or decode a string root to text. Preserves Unicode, BOM inside the string, and line breaks; rejects non-string roots, malformed JSON, and unpaired surrogates. |
| JSON to CSV | Convert a pasted JSON array of flat objects to a complete quoted CSV in first-seen key order. Explicit formula-prefixing option starts on. Missing, null, and empty strings all become empty CSV cells. |
| Base64 | Choose standard padded Base64 (`+` / `/`) or unpadded RFC4648 Base64URL (`-` / `_`) for UTF-8 text. Decode the chosen alphabet with canonical padding bits; preserve a leading Unicode BOM. |
| Base32 | RFC4648 `A-Z2-7` for UTF-8 text, with uppercase padded output. Decode either case with correct `=` padding and zero trailing bits; preserve a leading BOM. |
| ROT13 | Obfuscation, not encryption. One self-inverse operation rotates only ASCII `A-Z` / `a-z` by 13 places; preserves other well-formed Unicode, whitespace, and BOMs. |
| Morse code | Encode/decode International Morse `A-Z`, `0-9`, and the documented punctuation subset. Spaces separate letter codes; ` / ` separates words. Uppercase decoding and normalized ASCII whitespace lose original case/spacing. |
| UTF-8 hex | Encode Unicode text as lowercase hexadecimal UTF-8 bytes without separators; decode either hex case as strict UTF-8. Preserves a leading BOM and accepts empty text. |
| UTF-8 binary | Encode Unicode text as eight binary digits per UTF-8 byte, separated by ASCII spaces; decode adjacent or ASCII-whitespace-separated complete bytes as strict UTF-8. Preserves a leading BOM and accepts empty text. |
| UTF-8 decimal | Encode Unicode text as individual decimal UTF-8 byte values separated by ASCII spaces; decode ASCII-whitespace-separated decimal integers from 0 to 255 as strict UTF-8. Preserves a leading BOM and accepts empty text. |
| UTF-8 octal | Encode Unicode text as three octal digits per UTF-8 byte separated by ASCII spaces; decode ASCII-whitespace-separated three-digit tokens from `000` to `377` as strict UTF-8. Preserves a leading BOM and accepts empty text. |
| URL components | `encodeURIComponent` / `decodeURIComponent` semantics. Encodes one component, not a whole URL. Does not interpret `+` as a space. |
| URL parser | Inspect an absolute HTTP(S) URL as JSON: normalized URL, protocol, origin, credentials, host/hostname, port, path, query, and fragment. Includes the original raw query and ordered decoded query entries with duplicate keys. Does not open or fetch URLs. |
| Punycode / IDN inspector | Inspect a hostname as browser WHATWG/IDNA ASCII and verified Unicode A-label decoding, with per-label JSON and normalization/confusable warnings. No DNS, ownership/registration check, or safety verdict. |
| URL tracking cleaner | Remove documented tracking parameters from absolute HTTP(S) URLs and export JSON containing the cleaned URL and ordered removed entries. Preserves unrelated raw URL spelling; does not open or fetch URLs. |
| Query string | Parses query text to an ordered JSON array of two-string `[key, value]` pairs, or builds URL form query text from that array. Preserves duplicate keys, empty keys/values, order, and Unicode. Strict percent/UTF-8 decoding; `+` means space and `%2B` means literal plus. |
| HTML entities | Encode ampersands, angle brackets, and both quotes; decode HTML5 named and numeric character references in text context. One pass, plain-text results and UTF-8 `.txt` downloads. Does not parse or render markup. |
| Unicode escape converter | Encode each UTF-16 code unit as a lowercase `\uXXXX` escape without quotes; decode consecutive escape sequences with valid surrogate pairs. Strict escape-sequence input only, separate from the JSON string literal tool. |
| Unicode code-point inspector | Inspect each Unicode code point as a readable JSON entry with its character, `U+` notation, UTF-8 decimal bytes/hex, and UTF-16 unit hex. Shows code-point counts and indices separately from UTF-16 code units. |
| Unicode normalization | Choose native Unicode NFC, NFD, NFKC, or NFKD normalization. Shows changed/unchanged status and input/output code-point and UTF-16 counts; exports only normalized text. Compatibility forms can change meaning. |
| SQL IN-clause generator | Build a SQLite string-literal or numeric `IN (...)` fragment from one value per line. Preserves order, duplicates, and numeric spelling; text mode preserves spaces and empty rows. No SQL execution or database connection. |
| SQL INSERT generator | Generate one complete SQLite `INSERT INTO ... VALUES ...;` statement from pasted CSV, TSV, or flat JSON objects, with quoted table/column identifiers. CSV cells stay text; JSON retains supported scalar types. Complete `.sql` download, with no execution. |
| Regex literal escape | Escape text as an ECMAScript literal pattern fragment using local `RegExp.escape` semantics, including leading ASCII alphanumerics, punctuation, delimiters, controls, and Unicode whitespace. No regex compilation or execution. |
| Text counts | Whitespace-separated words, Unicode code points, UTF-8 bytes, and CR/LF/CRLF-delimited lines. Empty text has zero lines; a final line break adds an empty line. Code points are not visual graphemes. |
| Case conversion | Lowercase, uppercase, title case, camelCase, snake_case, and kebab-case. Identifier modes split punctuation, acronym boundaries, and camel-case boundaries. Case conversion uses JavaScript's locale-independent Unicode rules. |
| Text cleanup | Explicit trim, space/tab collapse, blank-line removal, case-sensitive deduplication, and sorting options. Applies that order; normalizes line endings to LF. Sorts by Unicode UTF-16 code-unit order, not locale collation. |
| Regex tester | Browser ECMAScript RegExp patterns, explicit g/i/m/s/u/y flags, matches, numbered captures and named groups with UTF-16 positions. Worker-only compilation/execution; complete JSON copy/download. |
| Line diff | Line-based comparison of two LF-normalized texts. Complete standard unified patch with fixed paths, three context lines, and missing-final-newline markers. Preserves other whitespace and Unicode spelling. |
| UUID v4 / v7 | 1-1,000 values with cryptographic random bytes and RFC version/variant bits. Version 4 stays the default. RFC 9562 version 7 embeds a Unix millisecond timestamp and 74 random bits; no monotonicity guarantee. |
| Passwords | 1-100 passwords, each 1-1,024 characters. Choose lowercase, uppercase, digits, and symbols. Includes each selected group. Uses unbiased random indices and rejection sampling of whole candidates; no `Math.random`. |
| Random strings | URL-safe NanoID-style preset with 64 symbols and default length 21, or a custom alphabet of 2-256 unique Unicode code points. Cryptographic, unbiased sampling; no uniqueness guarantee. Separate from password generation and its group-inclusion rules. |
| HMAC generator | Web Crypto HMAC-SHA-256, SHA-384, or SHA-512 over UTF-8 messages, with a separate masked key in UTF-8, hex, or standard Base64. Complete lowercase hex MACs; generation only, without signature/protocol verification. |
| Text hashing | SHA-256, SHA-384, SHA-512 only, as lowercase hexadecimal digests of UTF-8 input. Empty text is valid. Not encryption, HMAC, file hashing, or password hashing. |
| Timestamps | Explicit seconds, milliseconds, or ISO input. Seconds allow up to 3 decimal places; milliseconds must be integers. ISO input requires `T`, seconds, and `Z` or a numeric `+HH:mm` / `-HH:mm` offset. Fractions allow 1-3 digits. Rejects invalid calendar dates, leap seconds, 24:00, missing timezones, and out-of-range dates. Supports four-digit and signed six-digit ISO years and the JavaScript Date range of +/-8,640,000,000,000,000 milliseconds. |
| QR generator | Text or URL payloads up to 2,000 UTF-8 bytes, with medium error correction. Inline black/white SVG preview and local 256, 512, or 1,024 pixel PNG/SVG downloads. Keeps the complete payload or reports an error. PNG export requires canvas support and checks the returned MIME type. URLs remain data; Jellybox does not open them. |
| Unit converter | Length, mass, temperature, time, speed, and digital storage. Labels decimal KB/MB/GB/TB versus binary KiB/MiB/GiB/TiB. Accepts finite decimal/scientific-notation values, including zero and negatives; rejects invalid units, overflow, and underflow to zero. Applies no physical-range checks. |
| JWT decoder | Inspects three-segment compact JWS headers and claims as UTF-8 JSON objects. Labels decoded and downloaded content unverified. Preserves JSON number spelling and string escapes. Rejects JWE, malformed/noncanonical Base64URL, duplicate keys, invalid UTF-8/BOM, detached payloads, and unencoded payloads. Performs no signature, issuer, audience, expiration, or authorization checks. |
| YAML / JSON | Converts JSON-compatible YAML 1.2 core data and JSON in either direction. Supports Unicode, multiline strings, scalar roots, and empty YAML as JSON null. Rejects anchors/aliases (including cycles), explicit/custom tags, duplicate or non-string/complex mapping keys, multiple documents, YAML 1.1 directives, and numbers that would lose supported precision. |
| Number base converter | Exact signed integer conversion between explicit source and target bases 2-36 using BigInt. Accepts case-insensitive digits; outputs lowercase digits without prefixes, a plus sign, or redundant leading zeros. Normalizes negative zero to `0`. |
| ASCII reference | Full 0-127 table or one decimal-code lookup, with decimal, hexadecimal, octal, binary, and safe character labels. Empty input shows all 128 entries. |
| MIME / HTTP reference | Curated offline MIME/extension associations, common HTTP statuses, and HTTP method safety/idempotency facts. Empty input exports the selected bundled table; unknown entries fail. Extensions do not establish file content. |
| SemVer calculator | Strict SemVer 2.0.0 parsing, two-line precedence comparison, and exact major/minor/patch increments. Preserves large numeric components as strings; excludes npm/range evaluation. |
| chmod calculator | Convert 3/4-digit octal or nine-position symbolic Unix permissions. Shows canonical four-digit octal, symbolic permissions, user/group/other flags, and setuid/setgid/sticky bits without filesystem access. |
| IPv4 / CIDR calculator | Strict IPv4 subnet arithmetic with host-bit normalization, netmask/wildcard, full and usable ranges/counts, RFC 3021 /31 hosts, and single-host /32. Plain IPv4 means /32; no DNS or network access. |
| CSV workspace | Local UTF-8 CSV/TSV with a required header row, substring filtering, exact-row deduplication, stable text sorting, bounded table previews, and full CSV/JSON Blob downloads. Preserves string values, whitespace, leading zeros, large IDs, and embedded separators/newlines. |
| File inspector | Metadata, declared MIME, a signature hint, and a hexadecimal/printable-ASCII view of at most the first 256 bytes. Recognizes PNG, JPEG, GIF87a/GIF89a, PDF, ZIP, gzip, WebP, and WAV headers. Reports other or truncated signatures as unknown. A matching signature does not establish a valid complete format or distinguish ZIP-based formats. No decompression or complex format decoding. |
| File checksum | SHA-256, SHA-384, SHA-512 as lowercase hexadecimal digests of the original file bytes, including binary, non-UTF-8, and empty files. Does not decode or re-encode text. Requires HTTPS or localhost and Web Crypto in the worker. |
| Image resize | Static PNG, JPEG, or WebP fitted inside explicit maximum width and height, preserving aspect ratio with integer pixel rounding. No enlargement by default; optional enlargement still obeys output limits. Re-encodes to the source format unless another format is explicitly chosen. |
| Image convert | Explicit PNG, JPEG, or WebP output, preserving oriented dimensions. JPEG flattens transparency onto a labelled white background. PNG / WebP preserve alpha as supported by the browser. |
| Image compress | Re-encodes at the original oriented dimensions. Quality 1-100 applies to JPEG / WebP only. PNG is a re-encode with no guaranteed saving; converting PNG to JPEG / WebP requires an explicit format choice. Reports actual original and output byte sizes, including larger-output and no-reduction outcomes. Never substitutes the original file as a pretend compression result. |
| Image crop | Crops one explicit integer-pixel rectangle within the oriented source. X/Y start at the top-left (0, 0); width/height must be positive. Shows a bounded selection preview and exact dimensions. Rejects empty or out-of-bounds rectangles without clamping or resizing. |
| Image rotate | Rotates 90, 180, or 270 degrees clockwise after EXIF normalization. A 90/270-degree turn swaps width and height. Uses the same explicit format, quality, and alpha rules as the other image tools. |
| ZIP creator | Creates a flat ZIP from selected/dropped local files, preserving exact names and bytes, including empty files. Caps aggregate input and complete output at 16 MiB each. |
| ZIP extractor | Inspects bounded directory/container metadata, then extracts/downloads one selected regular entry after exact size and CRC-32 checks. Lists safe nested paths; downloads only a validated leaf name as application/octet-stream, with no preview. |

The UUID generator keeps **v4 and quantity 5 as defaults**, with an explicit v4/v7 selector and the existing **1-1,000 UUIDs inclusive** limit. Each UUID has 36 lowercase ASCII characters; the largest complete plain-text export contains **36,999 code units including LF separators**. The v4 core keeps its existing count/crypto-argument contract.

UUIDv7 follows RFC 9562 with a **48-bit Unix millisecond timestamp**, version 7 / RFC variant bits, and **74 cryptographically random bits** per UUID. Each batch captures `Date.now()` once; the core accepts only integer timestamps from **0 to 281,474,976,710,655 inclusive**. It does not impose monotonic ordering within a millisecond or compensate for a clock that moves backward. **UUIDv7 reveals creation time. UUIDs are not authentication tokens.** The v7 core loads only when selected and run; changing version/quantity invalidates pending and completed output. Navigation restores v4 and clears results; copy/download includes the complete batch without saving it.

The password symbol group is `!@#$%^&*()-_=+[]{};:,.?/`. Jellybox includes only the groups you select; generated passwords have no external strength rating.

Random strings use `ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-` for the URL-safe preset, with **21 symbols and one string by default**. You can choose **1-1,024 symbols per string** and **1-100 strings**, subject to **65,535 complete output UTF-16 code units including LF separators**, inclusive. Jellybox reserves that budget before requesting randomness, using two code units per symbol if any alphabet symbol needs a surrogate pair. A request can exceed this conservative budget even when one possible result would fit. Custom alphabets accept at most **512 raw UTF-16 code units** and **2-256 unique Unicode code points**; malformed Unicode and duplicate code points fail without normalization or silent deduplication.

Length counts code points, not visual graphemes. Combining marks, BOMs, whitespace, and line breaks can be alphabet symbols; a custom newline symbol adds line breaks inside a generated string as well as the LF separators between strings. Jellybox reuses its cryptographic 32-bit rejection sampler and fails if `crypto.getRandomValues` is unavailable or unusable. Strings may repeat; Jellybox promises neither uniqueness nor a secrecy/strength rating. The core loads only when run. Alphabet/options/results stay in tab memory until explicit plain-text copy/download; option edits invalidate pending/completed results, and navigation clears them.

HMAC accepts **100,000 message UTF-16 code units and 100,000 UTF-8 bytes**, **8,192 raw key UTF-16 code units**, and **4,096 decoded key bytes**, inclusive. Empty messages work; empty keys and unpaired Unicode surrogates fail. The single-line UTF-8 key field preserves entered spaces and BOMs; use hex/Base64 for keys containing line breaks. Hex accepts either case as consecutive complete byte pairs, without prefixes or separators. Standard Base64 requires correct `=` padding, zero padding bits, and no whitespace; Base64URL is unsupported. Hex/Base64 keys can contain arbitrary binary bytes, including NUL and non-UTF-8 data.

The HMAC workspace starts with a blank key and SHA-256. **Use public example** loads the RFC 4231 message `what do ya want for nothing?` and fills only a blank key with the public UTF-8 key `Jefe`; it preserves entered keys and their encoding. Do not use public example keys for secrets. HMAC imports nonextractable, signing-only keys and requires HTTPS or localhost. Output has exactly 64, 96, or 128 hex characters for SHA-256, SHA-384, or SHA-512. The core loads only when run. Key/message/option edits invalidate pending and completed results; switching tools clears the key, message, and result. Keys stay in tab memory, outside exports, storage, routes, logs, and requests. Copy/download includes only the MAC.

Most workspaces accept up to 2,000,000 UTF-16 code units per run. JSON formatting and HTML entity encoding also limit expanded output to 8,000,000 code units. QR uses the byte limit above; JWT accepts up to 65,536 code units and 64 container levels. YAML/JSON conversion accepts up to 100,000 code units, 40 nesting levels, 10,000 values and keys, and 500,000 output code units. Query strings accept up to 100,000 input code units, 500,000 output code units, 1,000 pairs, and two JSON container levels (outer array and pair arrays). These small text transformations run on the browser main thread; regex, line diff, and file tools use dedicated workers with their own limits.

Base64 defaults to the standard alphabet with required correct `=` padding. Base64URL encoding omits padding; URL decoding accepts canonical unpadded text or the correct padded form. Both decoders ignore only ASCII space, tab, CR, and LF, and reject the other alphabet, mixed alphabets, impossible lengths (including an unpadded length with remainder 1 modulo 4), misplaced/excess padding, nonzero trailing padding bits, and invalid UTF-8. Both encoders reject unpaired Unicode surrogates. Empty text and whitespace-only encoded input decode to empty text; decoded BOMs and Unicode spelling stay intact. The separate JWT decoder retains its stricter unpadded, whitespace-free, BOM-free contract.

Both Base64 variants accept up to **2,000,000 input UTF-16 code units**, including ignored decoding whitespace. Complete encoded output fits **8,000,000 code units**; decoded output fits **1,500,000 code units**. Oversized input fails without truncation. Tool content stays in tab memory until explicit copy/download, outside storage, routes, logs, and network requests.

Base32 encodes at most **1,000,000 UTF-8 bytes** into at most **1,600,000 characters**, including padding. Decoding accepts at most **1,600,000 UTF-16 code units including whitespace** and produces at most **1,000,000 UTF-8 bytes/code units**. Limits are inclusive; oversized runs fail without truncation. Decode ignores only ASCII space, tab, CR, and LF. Final partial blocks require the RFC4648 padding: 2, 4, 5, or 7 symbols followed by 6, 4, 3, or 1 `=` respectively; complete eight-symbol blocks need none. Empty and whitespace-only encoded input decode to empty text. Both directions preserve Unicode spelling and BOMs; unpaired input surrogates, invalid UTF-8, nonzero trailing bits, and other alphabets fail. Base32hex and Crockford variants are unsupported. The core loads only when you run Base32; content stays in tab memory with plain-text results and explicit copy/download.

ROT13 accepts **2,000,000 UTF-16 code units inclusive** and returns the same number without truncation or expansion. Empty text is valid; unpaired surrogates fail. Apply the same action twice to restore the original text. ROT13 does not secure secrets. Its core loads only when run; input and output stay in tab memory, outside storage, routes, logs, and network requests. Results remain inert plain text with explicit UTF-8 `.txt` copy/download; empty results keep the shared disabled exports.

UTF-8 hex encoding accepts at most **1,000,000 UTF-8 bytes** and returns at most **2,000,000 lowercase hex digits**. Decoding accepts at most **2,000,000 UTF-16 code units including whitespace** and returns at most **1,000,000 UTF-16 code units** (at most 1,000,000 decoded bytes). These inclusive limits reject oversized runs without truncation.

Hex decoding accepts ASCII space, tab, LF, VT, FF, and CR at the edges or between complete byte pairs; adjacent pairs need no separator. Empty or whitespace-only hex decodes to empty text. Odd digits, whitespace inside a byte, `0x` / `\x` prefixes, other separators, and non-hex characters produce errors. Encoding rejects unpaired surrogates; decoding rejects invalid UTF-8 instead of substituting replacement characters. No binary-file conversion.

Unit conversion uses JavaScript binary64 arithmetic and rounds display to 12 significant digits. Treat the results as approximations rather than arbitrary-precision measurements; subnormal values have reduced precision. Time units represent fixed durations: a day is 24 hours and a week is seven days.

For number base conversion, choose both bases; Jellybox does not infer them. Enter one integer with an optional single leading `+` or `-`. Surrounding ASCII whitespace (`U+0009`-`U+000D` and `U+0020`) is trimmed; internal whitespace, fractions, and digit separators are invalid. A leading `0x`, `0b`, or `0o` after the optional sign is rejected case-insensitively, even when those letters would be valid digits in the chosen source base. All integer arithmetic uses BigInt, including values above `Number.MAX_SAFE_INTEGER`.

Number base conversion accepts at most **4,096 digits** (including leading zeros, excluding the sign) and **8,192 total input UTF-16 code units**, including surrounding whitespace and the sign. Complete output must fit **16,384 code units**, including a minus sign. Jellybox checks the expanded output budget before formatting and returns an error rather than a partial or rounded result.

ASCII reference accepts at most **64 input UTF-16 code units**, including surrounding ASCII whitespace (`U+0009`-`U+000D` and `U+0020`). Empty or ASCII-whitespace-only input returns the fixed 128-row table; otherwise enter one to three decimal digits representing 0-127. Leading zeros are accepted; signs, other bases, fractions, and character input are not. Control characters appear as standard symbolic names, space as `SPACE`, and other printable characters as JSON string notation rather than executable markup or literal control bytes. ASCII codes occupy one UTF-8 byte each; this tool does not inspect arbitrary Unicode. Copy and `.txt` download include the complete result.

YAML/JSON conversion preserves data rather than source formatting, comments, escapes, or number spelling. It requires JSON-style decimal numbers, integer-valued numbers within +/-9,007,199,254,740,991, and decimals whose mathematical decimal value survives JavaScript number serialization. It rejects negative zero, nonfinite values, and precision loss in either direction; quote high-precision identifiers as strings. Empty JSON input is invalid. The separate JSON formatter still preserves large-number spelling, duplicate keys, and negative zero.

### XML formatter / validator

**Validate only** checks well-formed XML and returns the original text. **Format** uses validated lexical spans instead of serializing a DOM: it replaces only literal structural whitespace inside parents that have element children and no direct character data beyond XML whitespace (space, tab, CR, LF). New indentation uses LF. It leaves the prolog, trailing document whitespace, declaration spelling, element/attribute names, attribute order/quotes/spacing, namespaces, comments, CDATA, processing instructions, and entity-reference spelling intact.

Formatting preserves an entire subtree when its parent has mixed text or CDATA, or when it inherits `xml:space="preserve"`. That freeze remains conservative even if a descendant specifies `xml:space="default"`; unrecognized `xml:space` values also freeze their subtree. The browser decodes attribute references when interpreting `xml:space`. Whitespace-only leaves and text expressed through character references remain unchanged. Formatting is **not byte-lossless**: structural indentation can carry meaning to a consuming application, so choose Validate only when whitespace must remain exact.

The v1 contract accepts **XML 1.0**, with no encoding declaration or an ASCII-case-insensitive **UTF-8** declaration. Other declared encodings (including UTF-16/ISO-8859-1) and XML 1.1 fail explicitly; Jellybox preserves accepted declarations rather than silently rewriting metadata. Copy and `.xml` download use UTF-8 bytes with `application/xml;charset=utf-8`. Input must contain one root element; empty input is invalid. No HTML fallback.

Inclusive limits: **100,000 input UTF-16 code units**, **64 element nesting levels** (root is level 1), **10,000 input lexical nodes including attributes**, and **500,000 complete output code units**. Each element, attribute, text span (including whitespace/BOM), comment, CDATA section, and processing instruction/declaration counts once; closing tags do not add nodes. The scanner checks input/depth/node budgets and rejects DOCTYPE, entity declarations, and other DTD markup **before DOM parsing**. Complete output size is checked before constructing the formatted result. Oversized or malformed input fails without truncation or partial output; lone surrogates fail.

The browser's XML `DOMParser` checks syntax and namespace well-formedness in a detached document. Jellybox performs no DTD/custom entity expansion, schema validation, XInclude, stylesheet, script, or external resource processing. Predefined/numeric character references remain valid XML; declaration-like text inside comments/CDATA/PI remains inert data. Source and results appear only in plain-text editors. The core loads on run; content stays in tab memory, outside storage, routes, logs, and requests.

### Punycode / IDN inspector

Enter a **hostname**, not a full URL or a raw Punycode payload. The browser's `URL` constructor supplies WHATWG/IDNA ASCII normalization; the local `punycode` codec decodes `xn--` labels. Each decoded label must contain non-ASCII text, re-encode to the same canonical A-label, and round-trip through the browser's hostname normalization. The complete Unicode hostname must round-trip too. Malformed, disallowed, or noncanonical A-labels fail.

Single-label DNS names and one optional trailing root dot are supported; the output retains that dot. U+3002, U+FF0E, and U+FF61 dot separators follow browser mapping. ASCII labels must contain **1-63 characters**, with letters/digits and interior hyphens only; underscores, wildcards, and edge hyphens fail. The complete ASCII hostname must fit **253 characters excluding the root dot** (254 with it). Input accepts **1,024 UTF-16 code units inclusive**, and complete JSON accepts **50,000 output units**. No truncation. URLs, credentials, ports, paths, query/fragment delimiters, percent escapes, whitespace, Unicode control/format characters, and IP addresses (including browser-normalized shortened/numeric/hex/octal IPv4) fail.

Browser normalization can lowercase, compose Unicode, map compatibility forms and dot separators, or remove some characters. Unicode tables can differ between browsers. Compare the original input with both outputs. **Unicode display is not a safety verdict**: visually confusable names can remain. Jellybox performs no confusable detection, DNS/network lookup, ownership, registration, or reachability check. Results stay inert JSON; copy/download include that full JSON. Content stays in tab memory, outside storage, routes, logs, and requests.

The codec is pinned to **punycode 2.3.1 (MIT)** with **@types/punycode 2.1.4 (MIT)** for development. It was already a transitive development dependency and is now a direct runtime dependency. It loads only with this tool; there is no service or usage fee.

### Morse code

The International Morse subset covers **A-Z**, **0-9**, and these punctuation marks: `. , ? ' / ( ) : = + - " @`. No accented letters, substitutions, prosigns, audio, or timing. A literal slash encodes as `-..-.`; a standalone `/` in Morse input separates words.

Encode folds ASCII lowercase to uppercase, trims ASCII whitespace at the edges, and collapses internal whitespace runs to one word boundary. ASCII whitespace means space, tab, LF, VT, FF, and CR. Encoded letters use one ASCII space; words use ` / `. Decode accepts those ASCII whitespace characters between dot/dash codes and around the input, with a standalone `/` only between letter codes. Leading, trailing, consecutive, or attached slashes, unknown codes, Unicode dot/dash substitutes, and unsupported characters fail. Empty or ASCII-whitespace-only input returns empty text. Original case and spacing cannot be recovered.

Inclusive limits: **100,000 UTF-16 text input units** for encode, at most **699,999 encoded output units** (six symbols plus separators per character); **700,000 Morse input units including whitespace** for decode, and **100,000 decoded text units**. Oversized runs fail without truncation. The core loads on run; copy and UTF-8 `.txt` download include the complete plain-text result. Content stays in tab memory, outside storage, routes, logs, and network requests.

### Unicode normalization

Choose **NFC** (canonical composition), **NFD** (canonical decomposition), **NFKC** (compatibility composition), or **NFKD** (compatibility decomposition). Jellybox uses the browser's native `String.normalize` Unicode tables. Compatibility normalization removes distinctions such as ligatures and fullwidth forms and can change meaning; the controls and result disclose that risk. Counts distinguish Unicode code points from UTF-16 code units, not visual graphemes.

The inclusive limits are **100,000 input UTF-16 code units** and **400,000 normalized output code units**. Normalization can expand text; exceeding either limit fails without a partial result. Empty input is valid; unpaired surrogates fail. No case folding or additional whitespace cleanup occurs. Copy and UTF-8 `.txt` download contain only normalized text; the shared empty-result state disables exports. The core loads on run; content stays in tab memory, outside storage, routes, logs, and network requests.

### JSON key sorter

Sorts keys in each object, including objects inside arrays, by decoded UTF-16 code units rather than locale or numeric ordering (`"10"` precedes `"2"`). Array elements retain their order. Output uses two-space indentation and retains each original key/string escape and number token, including `9007199254740993`, `1e400`, and `-0`. Scalar roots and empty containers are valid; empty input is not.

The inclusive limits are **100,000 input UTF-16 code units**, including whitespace, **500,000 complete output code units**, **40 nested containers** (the root container is level 1), and **10,000 value nodes**, including the root; object keys do not count as separate nodes. Oversized runs fail without partial output. Duplicate decoded keys such as `"a"` and `"\u0061"` fail at any depth. Prototype-like names remain inert data. Literal unpaired surrogates fail; escaped spellings such as `"\ud800"` remain lossless JSON tokens.

The bounded token-preserving parser and sorter load when you run this tool. Input/results stay in tab memory, outside network requests, storage, routes, and logs. Copy and `.json` download include the complete sorted document. The existing JSON formatter/validator keeps its separate duplicate-preserving behavior.

### JSON flatten / unflatten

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

Inclusive limits: flatten accepts **100,000 source UTF-16 code units**; unflatten accepts **500,000 record-input code units**, including whitespace, with two metadata container levels and 40,001 metadata value nodes. Both directions allow **10,000 data node records**, **40 reconstructed/source container levels** (root container = 1), and **500,000 complete output code units**. Each raw primitive token also obeys the 100,000-unit parser limit. Any exceeded bound fails without truncation. Source JSON uses the same duplicate-key and surrogate rules as the key sorter. The core loads on run; copy/download export the complete `.json` result, and content stays outside network requests, storage, routes, and logs.

### JSON semantic diff

Enter exactly `{"left":<JSON>,"right":<JSON>}` in the single input editor. The envelope may put `right` first; extra or missing fields and duplicate decoded keys fail. Both sides may contain scalar roots. Object-key order has no meaning; string comparison uses decoded UTF-16 values without Unicode normalization. Arrays compare by index, with no move inference.

Number comparison uses exact mathematical decimal values: `9007199254740993` differs from `9007199254740992`, `1e400` equals `10e399`, and `-0` equals `0`. The comparison normalizes coefficient digits and a BigInt exponent without converting either number to binary64 or allocating a decimal expansion proportional to its exponent.

The JSON report has `equal` and a `changes` array. Each change includes `kind` (`added`, `removed`, or `changed`), an RFC 6901 `path`, and the applicable `beforeJson` / `afterJson` strings. These strings contain complete, two-space-formatted JSON snapshots with original primitive and key tokens, so large numeric values remain exact even when you parse the outer report. The empty path `""` identifies the root. A type change or addition/removal includes one whole subtree, not duplicate descendant changes. Within objects, changes/removals follow left source-key order, then additions follow right source-key order; array indices ascend.

For `{"left":1e400,"right":2e400}`, the result is:

```json
{"equal":false,"changes":[{"kind":"changed","path":"","beforeJson":"1e400","afterJson":"2e400"}]}
```

Inclusive limits: **100,000 input UTF-16 code units** for the complete envelope, **40 container levels including the envelope** (at most 39 inside either side), **10,000 total value nodes including envelope and both sides**, **1,000 changes**, and **500,000 complete report code units**. Exceeding any bound produces an error without a partial/truncated report. The shared parser applies the key sorter's duplicate-key and surrogate rules. The lazy core runs in this tab; copy and `.json` download contain the complete report. Inputs and snapshots stay outside network requests, storage, routes, and logs.

### JSON tree viewer

The tree uses native `details` / `summary` disclosures and nested lists, with keyboard Enter/Space support. The root container starts expanded and nested containers start collapsed; scalar roots and empty containers also work. Each summary identifies an object/array and its property/item count. Keys and primitive values display as inert text with their original JSON spelling, including number tokens such as `9007199254740993`, `1e400`, and `-0`. Object keys retain source order rather than JavaScript's integer-key enumeration order.

Inclusive limits: **100,000 input/output UTF-16 code units**, including original whitespace, **20 container levels** (root container = 1), and **2,000 rendered value nodes including the root**, with keys excluded from that count. Larger/deeper trees fail before rendering rather than hiding or truncating nodes. The shared parser rejects duplicate decoded keys and literal unpaired surrogates while retaining escaped surrogate tokens.

The parser core and preview component load on demand. Copy and `.json` download retain the complete original input, not a reconstruction or visible-only subset. Expand **Original JSON** for a read-only source view and manual copying if clipboard access fails. If the preview module cannot load, a focused error and original-source view remain available. Inputs/results stay in this tab, outside network requests, storage, routes, and logs; navigating away clears the tree and source.

### JSON string escapes

**Encode** uses `JSON.stringify` to produce one complete, double-quoted JSON string literal. **Decode** uses `JSON.parse` and requires a string root; objects, arrays, numbers, booleans, null, empty JSON, and malformed escapes fail. Empty text encodes to `""`, and `""` decodes to empty text. JSON whitespace around the literal is allowed; a BOM belongs inside the string. This tool does not format arbitrary JSON documents.

The inclusive limits are **100,000 UTF-16 code units for raw/decoded text** and **500,000 for quoted JSON input/output**, including quotes, escapes, and surrounding JSON whitespace on decode. Exceeding either limit fails without truncation. Both directions reject unpaired Unicode surrogates, including escaped surrogates after decoding, so UTF-8 copy/download cannot silently replace them. Encoding downloads a `.json` string literal; decoding downloads nonempty text as `.txt`. Empty decoded text uses the shared empty-result state with Copy/Download disabled.

### JSON to CSV

Paste a JSON **array of flat objects** into this Data tool; the existing file-based CSV workspace stays separate. Columns follow the first occurrence of each decoded key, including integer-like and prototype-looking keys. Rows keep their order and duplicates. Text and booleans become CSV text; safe integer number literals keep their spelling, including `-0` before optional formula prefixing. Missing properties, JSON `null`, and empty strings all produce empty CSV cells, so CSV loses that distinction and the original scalar types. Empty key names remain empty header fields. Empty objects contribute rows when another object defines columns; `[]` and arrays with no keys fail because no columns exist.

The converter rejects nested cells, duplicate decoded keys (including escaped equivalents), malformed JSON, and unpaired Unicode surrogates in keys or values. Numbers must use integer lexemes within **+/-9,007,199,254,740,991**. Fraction and exponent forms fail before numeric conversion, even `1.0` and `1e0`; quote decimals, high-precision values, and large IDs as strings.

The converter reuses the CSV workspace's quoting and formula policy: double quotes around every field, doubled embedded double quotes, and CRLF record endings. **Formula prefixing starts on for this tool.** It adds an apostrophe to headers and cells beginning with `=`, `+`, `-`, `@`, tab, or CR, including negative numbers. Turn it off to preserve raw values. Prefixing that would create duplicate headers fails instead of renaming them. This is not complete spreadsheet protection, including for leading whitespace; open only data you trust. The file-based workspace keeps its existing default.

Inclusive limits: **100,000 UTF-16 code units each for input and complete output**, **1,000 rows**, **100 union columns**, **20,000 aligned data cells including missing cells**, and **20,000 JSON nodes counting the outer array, row objects, keys, and scalar values**. Only two container levels are admitted. Decoded column names may contain **256 code units** and text cells **16,384 code units**. Any excess fails without partial output. Copy and UTF-8 `.csv` download contain the complete result, not a preview. Processing loads on demand and keeps content in tab memory, outside routes, requests, storage, and logs.

### UTF-8 binary bytes

Encode converts text to UTF-8 and writes **eight binary digits per byte**, separated by one ASCII space (`U+0020`). For example, `A` becomes `01000001`; non-ASCII characters can occupy several bytes. Decode accepts adjacent eight-bit groups or ASCII whitespace at the edges and between complete groups. ASCII whitespace means space, tab, LF, VT, FF, and CR (`U+0020` and `U+0009`-`U+000D`). Whitespace inside a byte, `0b` prefixes, other separators, and non-binary digits fail.

The inclusive limits are **100,000 raw/decoded text UTF-16 code units**, **100,000 UTF-8 bytes**, and **1,000,000 binary input code units including whitespace**. The byte limit bounds encoded output to **899,999 digits and spaces**. Oversized runs fail without truncation. Encoding rejects unpaired surrogates; decoding rejects malformed UTF-8 rather than inserting replacement characters. Both directions preserve a leading BOM and accept empty input; whitespace-only binary decodes to empty text. Results use plain-text copy/download and stay in tab memory until you export them. Empty results retain the shared disabled Copy/Download behavior.

### UTF-8 decimal bytes

Encode writes each UTF-8 byte as an unpadded decimal integer, with one ASCII space (`U+0020`) between bytes. For example, `A` becomes `65` and `e` plus a combining acute accent becomes `101 204 129`. Decode requires decimal digit tokens separated by at least one ASCII space, tab, LF, VT, FF, or CR (`U+0020` and `U+0009`-`U+000D`); these characters can also surround the input. Leading zeros remain decimal (`065` means 65). The decoder does not split adjacent digits into separate bytes. Signs, fractions, exponent notation, prefixes, other separators, and values above 255 fail.

The inclusive limits are **100,000 raw/decoded text UTF-16 code units**, **100,000 UTF-8 bytes**, and **1,000,000 decimal input code units including whitespace and leading zeros**. Complete encoded output fits **399,999 digits and spaces**; oversized runs fail without truncation. Encoding rejects unpaired surrogates, and decoding requires valid UTF-8 even when individual byte values fit 0-255. Both directions preserve a leading BOM. Empty or whitespace-only decimal decodes to empty text with the shared disabled exports; nonempty results use plain-text copy/download.

### UTF-8 octal bytes

Encode writes **exactly three octal digits per UTF-8 byte**, separated by one ASCII space (`U+0020`). For example, `A` becomes `101`, a space becomes `040`, and NUL becomes `000`. Decode requires three octal digits per token, values **`000`-`377` inclusive**, and at least one ASCII space, tab, LF, VT, FF, or CR between tokens (`U+0020` and `U+0009`-`U+000D`). Leading/trailing ASCII whitespace is allowed. Adjacent tokens such as `101102`, shorter or longer tokens, `0o` prefixes, signs, digits 8/9, and other separators fail.

The inclusive limits are **100,000 raw/decoded text UTF-16 code units**, **100,000 UTF-8 bytes**, and **1,000,000 octal input code units including whitespace**. Complete encoded output fits **399,999 digits and spaces**; oversized runs fail without truncation. Encoding rejects unpaired surrogates, and decoding rejects malformed UTF-8. Both directions preserve a leading BOM. Empty or whitespace-only octal decodes to empty text with the shared disabled exports; nonempty results use plain-text copy/download.

### URL parser

URL parsing accepts at most **65,536 UTF-16 code units** and exports complete JSON up to **500,000 code units**, including escaping and decoded query entries. Larger results fail without partial output. Enter an explicit `http://` or `https://` URL with a hostname. The parser rejects relative URLs, other schemes, missing hosts, invalid host/port syntax, surrounding whitespace, control characters, backslashes, unpaired Unicode surrogates, and incomplete/non-hex percent escapes rather than repairing them. Encode a literal percent sign as `%25` or a backslash as `%5C`.

The parser uses browser WHATWG `URL` semantics: it normalizes scheme/hostname case, Unicode hostnames to ASCII IDNA, IP spelling, dot segments, and default HTTP/HTTPS ports (80/443) to an empty `port`. `href` shows the normalized URL; `host` includes a nondefault port, and IPv6 `hostname` retains brackets. `pathname`, `search`, `hash`, `username`, and `password` keep their serialized percent escapes; the browser escapes literal spaces and Unicode outside the hostname as needed. `search` and `hash` include their delimiters when nonempty. `rawQuery` preserves the input between `?` and `#` without decoding (`null` when absent, `""` when explicitly empty); `href` also retains empty `?`/`#` delimiters. `queryEntries` uses `URLSearchParams` form decoding: `+` becomes a space, percent escapes decode as UTF-8 with replacement characters for invalid byte sequences, and duplicate/empty values retain entry order. This inspection does not validate DNS, reachability, or credential safety. Credentials remain visible in the JSON and explicit copy/download exports. Input and output stay as inert text in tab memory, outside routes, logs, network requests, and browser storage.

### URL tracking cleaner

The JSON report contains `cleanedUrl` and `removedParameters`, an ordered array of `{ name, value, raw }` entries. Names and values use form decoding (`+` means space); `raw` preserves the removed entry's original query spelling. Matching ignores name case and removes only `utm_*` (including `utm_`), `fbclid`, `gclid`, `dclid`, and `msclkid`. Unknown parameters stay unchanged. This list does not detect all tracking.

The cleaner uses the URL parser's HTTP(S) admission checks without serializing its normalized URL. It also rejects invalid percent-encoded UTF-8 anywhere in the URL rather than substituting replacement characters. It preserves unrelated parameters, duplicates, order, bare keys, `+` versus `%20`, percent-escape case, credentials, path, hostname spelling, and fragments. **Removing parameters can still invalidate signed URLs.** Credentials and removed values remain visible in the report.

Query entries split on `&` and the first `=`. Empty `&` segments stay in place and do not count as pairs. With zero removals, the complete URL stays unchanged, including an explicit empty `?` or `#`. If removal leaves no query segments, the cleaner removes `?`; retained empty segments can keep an empty query delimiter. For example, `?utm_source=x` disappears, but `?&utm_source=x` becomes `?`. A `?` inside the fragment does not start a query.

Inclusive limits: **65,536 input UTF-16 code units**, **1,000 nonempty query entries**, and **100,000 code units for the complete JSON report**. Oversized input or output fails without truncation. Copy and download export the complete JSON report. All processing stays in tab memory; URLs remain inert text, outside requests, routes, logs, and storage.

### Query string

Query string parsing removes at most one leading `?`, splits on `&` and the first `=` in each segment, and skips empty segments. Empty input, `?`, and `&&` produce `[]`; a key-only parameter becomes `["key", ""]`, while `=` becomes `["", ""]`. Whitespace stays data, and `#` stays literal rather than starting a fragment. Full URLs and URL-like leading prefixes (`scheme:` or `//`, including after leading whitespace) produce an error; copy just the query, or percent-encode an intentional URL-like leading key. URLs inside values remain data and are not fetched. Builder input must contain two strings per pair, with no coercion or nested values. Building uses `URLSearchParams` form escaping, emits no leading `?`, and turns `[]` into an empty query. Parsing then building normalizes escapes and key-only syntax; it preserves pairs rather than source spelling. Both directions reject unpaired Unicode surrogates.

### HTML entity encoding and decoding

Encoding replaces `&`, `<`, `>`, `"`, and `'` with `&amp;`, `&lt;`, `&gt;`, `&quot;`, and `&#39;`. It also escapes existing references, so `&amp;` becomes `&amp;amp;`; other Unicode stays unchanged. Empty text is valid in both directions. Both operations accept up to **2,000,000 UTF-16 input code units inclusive**. Encoding checks the complete expanded size before replacement and rejects output above **8,000,000 code units**, without truncation. Decoding cannot expand beyond the input length.

The pinned **entities 9.0.0 (BSD-2-Clause)** character-reference parser supplies the complete HTML5 named table. Decoding uses HTML5 **text-context** rules across the entire input, including markup-shaped strings; it does not apply attribute-context rules or strict XML decoding. Names are case-sensitive. Legacy names can omit semicolons (`&copy` becomes U+00A9); longest matching legacy prefixes also count (`&notit;` becomes U+00AC followed by `it;`). Other unknown or unterminated names stay unchanged. Decimal and hexadecimal numeric references can omit semicolons and consume only valid digits; digitless references such as `&#x;` stay text.

Numeric NUL, surrogate values, and values above U+10FFFF become U+FFFD. HTML5 Windows-1252 replacements apply to designated C1 values, such as `&#128;` becoming U+20AC; other controls and noncharacters remain their referenced code points. Literal unpaired UTF-16 input surrogates fail with an error; decoded output must also contain valid Unicode for UTF-8 export. Decoding runs once, so `&amp;lt;` becomes `&lt;`, not `<`.

Jellybox keeps literal and decoded markup in the result textarea and exports it as `text/plain`. It does not parse a DOM, execute scripts, or fetch referenced resources. Input and output stay in tab memory until you choose Copy or Download, outside storage, routes, network requests, and logs. This tool converts character references; it is not an HTML sanitizer.

### Unicode escape converter

Choose **Encode text to \uXXXX escapes** or **Decode \uXXXX escape sequences**. Encoding escapes each UTF-16 code unit, including ASCII, whitespace, and controls, using lowercase hex with four digits. Supplementary characters use paired surrogates: U+1F34A becomes `\ud83c\udf4a`. Decoding accepts either hex case, with a lowercase `u`, and requires consecutive complete `\uXXXX` sequences. It rejects literal text, whitespace separators, quoted JSON literals, other JSON escapes such as `\n`, JavaScript `\u{...}` syntax, and lone or out-of-order surrogate escapes. Decoding runs once without interpreting text it produces.

Both operations accept empty input and reject unpaired Unicode surrogates. The inclusive limits are **100,000 UTF-16 code units of raw/decoded text** and **600,000 escape-sequence input/output code units**. Each escaped unit occupies six characters; larger input or output fails without truncation. Results remain plain text with UTF-8 `.txt` downloads. Empty results keep Copy/Download disabled. Input and output stay in tab memory, outside routes, network requests, storage, and logs.

### Unicode code-point inspector

The inspector iterates Unicode code points in their original order without normalization or grapheme grouping. Combining characters, variation selectors, and joiners each get an entry. Each JSON array entry includes `character`, uppercase `codePoint` notation with at least four hex digits, decimal `utf8Bytes`, space-separated lowercase `utf8Hex`, and a `utf16CodeUnitsHex` array of lowercase four-digit units. `codePointIndex` and `utf16CodeUnitIndex` are zero-based and count their named units. Counts above the result distinguish code points, UTF-16 code units, and UTF-8 bytes. No character-name or category dataset is included.

The inclusive limits are **2,048 code points**, **4,096 UTF-16 input code units**, and **500,000 UTF-16 code units for the complete JSON output**. JSON expansion can reach the output limit before the code-point limit; any excess fails without a partial array. Unpaired surrogates fail before UTF-8 encoding. Empty text produces downloadable `[]` with zero counts. Copy and `.json` download include the complete array. Input and output remain plain text in tab memory, outside routes, requests, storage, and logs.

### SQL IN-clause generator

This tool returns only an `IN (...)` list fragment for **SQLite**. Supply the column expression elsewhere. It does not parse a SELECT/query, execute SQL, or connect to a database. **The output is not parameterized SQL and is not safe for column or table identifiers.** Use database parameters for application queries.

Enter one value per LF, CRLF, or CR line and choose **Text** or **Numeric**. Jellybox preserves row order and duplicates. Text mode preserves spaces, tabs, Unicode, and deliberate empty rows; it wraps each value in single quotes and doubles embedded quotes. For example, `O'Reilly` becomes `IN ('O''Reilly')`. SQLite string literals cannot represent NUL (U+0000), so text mode rejects it. Both modes reject unpaired Unicode surrogates.

Empty input produces an error. Jellybox ignores **one terminal line break** as a conventional list terminator; it does not discard other empty rows. In text mode, a single line break represents one empty string (`IN ('')`), while `a` followed by two line breaks produces `IN ('a', '')`. Numeric mode rejects empty rows and whitespace instead of trimming or dropping them.

Numeric mode accepts exactly `[+-]?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)`: an optional sign followed by digits with an optional fractional part, or a dot followed by digits. It requires digits after a dot. Exponents, hex, separators, nonfinite names, whitespace, and SQL syntax are unsupported. Each value may contain up to **100 decimal digits**, counting leading and fractional zeros but not its sign or dot. This bound excludes overflow-sized decimal syntax. Jellybox keeps the original digits and signs without coercing through JavaScript `Number`. **SQLite may interpret large numeric literals as REAL and lose precision; choose text mode for large IDs.**

Inclusive limits: **100,000 input UTF-16 code units**, **1,000 rows after removing one terminal line break**, and **200,000 output code units**. Exceeding any limit fails without truncation. Copy and UTF-8 `.txt` download export the complete fragment as plain text. Input and output stay in tab memory, outside network requests, routes, logs, and storage.

### SQL INSERT generator

Choose **Comma (CSV)**, **Tab (TSV)**, or **JSON array of flat objects**, and enter a **Table name** (initially `data`). This tool generates one complete multi-row `INSERT INTO "table" ("column", ...) VALUES (...), (...);` statement for **SQLite only**. It does not execute SQL, fetch data, or connect to a database. The separate SQL IN-clause tool still generates only a list fragment. **This is not parameterized SQL. Use database parameters for application queries.**

Jellybox double-quotes table and column identifiers and doubles embedded double quotes. The table setting names one identifier: `main.users` becomes `"main.users"`, not a schema-qualified reference. Names must contain non-whitespace text and no NUL or malformed Unicode. SQLite compares ASCII identifier letters without case sensitivity even inside quotes, so columns such as `A` and `a` fail rather than collapsing distinct data. Names that differ only by non-ASCII case remain distinct under SQLite rules.

CSV/TSV input reuses the strict CSV parser with smaller parse-time row/column/cell budgets; the file workspace keeps its existing defaults and behavior. Headers must be nonempty and unique, and each row must match their width. All cells remain **text**, including `001`, `true`, `NULL`, formula-like values, and empty strings. No numeric/null guessing or formula prefixing occurs. Quoted separators, doubled quotes, and embedded newlines follow the existing CSV rules; records use consistent LF, CRLF, or CR endings. Blank records are not skipped. One final record terminator does not add a row.

JSON input shares the [JSON-to-CSV admission rules](#json-to-csv), including lexical first-seen union columns, duplicate-decoded-key rejection, and integer-only numeric lexemes within **+/-9,007,199,254,740,991**. JSON strings become single-quoted SQLite text with doubled single quotes; backslashes and Unicode remain literal. Integers keep their numeric spelling, including `-0`; booleans become `1`/`0`; missing properties and `null` become SQL `NULL`. An empty JSON string becomes `''`, distinct from `NULL`. Quote decimals and large IDs to preserve them as text. Unlike CSV export, SQL identifiers cannot be empty. JSON numeric fractions/exponents, nested cells, NUL in text/identifiers, and unpaired surrogates fail.

Both formats preserve row order and duplicates. Header-only CSV/TSV, `[]`, and arrays without column names fail instead of generating partial SQL or a `DEFAULT VALUES` statement. Inclusive limits: **100,000 UTF-16 code units each for input and complete output**, **1,000 data rows**, **100 columns**, **20,000 aligned values including missing cells**, **256 code units per table/column name**, and **16,384 per text cell**. JSON also caps **20,000 nodes** (array, row objects, keys, scalar values) and **two container levels**. Any excess fails without a partial statement. Copy and UTF-8 `.sql` download include the complete inert text. The core loads on demand; content stays in tab memory, outside routes, requests, storage, and logs.

### Regex literal escape

The local implementation follows [`RegExp.escape`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/RegExp/escape) semantics and works without the native browser method. It hex-escapes a leading ASCII letter/digit so interpolation cannot extend a preceding regex escape. It backslash-escapes regex syntax and `/`, hex-escapes other ASCII punctuators and spaces, uses `\t`, `\n`, `\v`, `\f`, and `\r`, and Unicode-escapes other ECMAScript whitespace and line terminators. Other Unicode keeps its spelling. Lone surrogate units become ASCII `\uXXXX` sequences, as in `RegExp.escape`, rather than passing invalid Unicode to UTF-8 export; valid surrogate pairs remain intact.

Use the output as a standalone ECMAScript literal pattern or a literal fragment next to valid regex syntax. The tool adds no `/` delimiters or flags, does not compile or evaluate the pattern, and does not escape JavaScript string literals, replacement text, or other regex dialects. Choose flags in the consuming code; flags such as `i` can change matching behavior. Inserting a multi-character fragment into a character class changes its meaning. Empty input is valid and keeps Copy/Download disabled.

The inclusive limits are **100,000 UTF-16 input code units** and **500,000 complete output code units**. Expansion above the output budget fails without truncation. Copy and UTF-8 `.txt` download preserve the complete pattern text. Input and output remain plain text in tab memory, outside routes, requests, storage, and logs.

### MIME / HTTP reference

Choose **MIME type**, **File extension**, **HTTP status**, or **HTTP method**. The bundled dataset dated **2026-12-03** contains **27 MIME types**, **37 HTTP statuses**, and **9 HTTP methods**. This is a small reference, not the complete IANA registries or browser file detection. Extension lookup preserves multiple matches in a JSON `matches` array, including both `application/xml` and `text/xml` for `.xml`. An extension association does not establish a file's contents or the correct response Content-Type.

Enter an exact MIME type/subtype without parameters or wildcards, an extension with an optional leading dot (not a filename/path), a three-digit status, or a method name. MIME, extension, and method lookup ignore ASCII case; actual HTTP method names remain case-sensitive. Jellybox trims only surrounding ASCII space and U+0009-U+000D. Empty or ASCII-whitespace-only input exports the complete selected bundled table. Unknown values produce an explicit no-match error without guessing.

The JSON report includes `reference`, `datasetDate`, `coverage`, normalized `query` (null for a table), and `matches`. MIME rows contain `mimeType` and `extensions`; status rows contain `code` and the registered `phrase`; method rows contain `method`, `safe`, and `idempotent`. These protocol properties do not promise safe application behavior, successful retries, or authorization.

Sources: [IANA Media Types](https://www.iana.org/assignments/media-types/), [IANA HTTP Status Codes](https://www.iana.org/assignments/http-status-codes/), [IANA HTTP Methods](https://www.iana.org/assignments/http-methods/), and [RFC 9110](https://www.rfc-editor.org/rfc/rfc9110.html). The MIME table records common extension associations, including [RFC 7303 XML registrations](https://www.rfc-editor.org/rfc/rfc7303.html#section-9), [RFC 9239 JavaScript registrations](https://www.rfc-editor.org/rfc/rfc9239.html#section-6), and [RFC 7763 Markdown registration](https://www.rfc-editor.org/rfc/rfc7763.html#section-6). The bundle contains factual identifiers and flags, not copied explanatory prose. It excludes unbundled registrations and temporary/nonstandard status codes.

Inclusive limits: **256 input UTF-16 code units**, including surrounding whitespace, and **32,768 complete JSON output code units**. Exceeding either limit fails without truncation. The core and data load only when run. Results stay inert text in tab memory until explicit Copy or `.json` Download, outside storage, routes, logs, and network requests.

### SemVer calculator

Choose **Parse version**, **Compare two version lines**, or **Increment major/minor/patch**. The parser follows [SemVer 2.0.0](https://semver.org/spec/v2.0.0.html): three decimal core numbers without leading zeros; optional dot-separated ASCII alphanumeric/hyphen prerelease and build identifiers. Numeric prerelease identifiers cannot have leading zeros; build identifiers can. The parser rejects empty identifiers, Unicode lookalikes, `v`/`=` prefixes, npm ranges, coercion, and internal whitespace.

Comparison requires two nonempty versions on separate LF, CRLF, or CR lines. Jellybox trims surrounding ASCII space and U+0009-U+000D at input edges and around each line; internal blank lines or additional versions fail. It compares core numbers and numeric prerelease identifiers exactly by decimal lexemes, applies ASCII order to nonnumeric identifiers, ranks numeric identifiers below nonnumeric ones and prereleases below releases, and ignores build metadata for precedence. Equal precedence does not mean identical version spelling.

An increment adds **one to the selected numeric component**, resets lower components to zero, and drops prerelease/build metadata. For example, patch on `1.2.3-rc.1+007` returns `1.2.4`, not `1.2.3`; major on `1.0.0-beta` returns `2.0.0`. Increments use BigInt. The calculator does not infer API compatibility or choose a release policy.

The JSON retains `version`, `major`, `minor`, and `patch` as strings and `prerelease`/`build` as identifier arrays. Comparison includes parsed `left`/`right`, numeric `precedence` (-1, 0, or 1), `relation` (`<`, `=`, or `>`), and `ignoresBuildMetadata: true`. Increment reports also include the original `input`.

Inclusive limits: **4,096 total input UTF-16 code units**, including whitespace and line endings; **1,024 code units per trimmed version**; **128 ASCII characters per core component or prerelease/build identifier**, including incremented components; and **32,768 complete JSON output code units**. Exceeding a limit fails without rounding or truncation. The core loads only when run; input and inert JSON results stay in tab memory until explicit Copy or `.json` Download, outside storage, routes, logs, and requests.

### chmod calculator

Enter **three or four octal digits** (`000`-`7777`, with three-digit forms omitting special bits) or **exactly nine symbolic positions** such as `rwxr-xr-x`. Jellybox trims only surrounding ASCII space and U+0009-U+000D. It rejects internal whitespace, prefixes (`0o`, file types such as `d` or `-`), signs, symbolic commands such as `u+x`, reordered characters, ACL suffixes, and Unicode lookalikes. Empty input fails.

The JSON contains canonical four-digit `octal`, nine-character `symbolic`, `user`/`group`/`other` objects with boolean `read`/`write`/`execute`, and `special` booleans `setuid`/`setgid`/`sticky`. In the user/group execute positions, `s` means special plus execute, while `S` means special without execute. In the other execute position, `t`/`T` apply the same distinction to sticky. For example, `4755` becomes `rwsr-xr-x`; `7000` becomes `--S--S--T`.

The calculator follows the permission-bit notation in [POSIX chmod](https://pubs.opengroup.org/onlinepubs/9799919799/utilities/chmod.html). It does not execute chmod, access files, calculate umask, inspect ACLs, or determine effective access. Operating-system policies, ownership, file type, and mount options can change the effect of these bits.

Inclusive limits: **64 input UTF-16 code units**, including whitespace, and **4,096 complete JSON output code units**. Larger inputs/results fail without truncation. The core loads only when run; input and inert JSON results stay in tab memory until explicit Copy or `.json` Download, outside storage, routes, logs, and requests.

### IPv4 / CIDR calculator

Enter four decimal IPv4 octets (0-255) with an optional CIDR prefix **/0 through /32**. **Plain IPv4 means /32.** Jellybox trims only surrounding ASCII space and U+0009-U+000D. It rejects leading zeros in octets or prefixes, shortened/integer/hex IPv4, netmask notation, IPv6, hostnames, internal whitespace, Unicode lookalikes, and extra tokens. Empty input fails.

The JSON retains `address` and `prefixLength` and returns `normalizedCidr`, `hostBitsSet`, `network`, `broadcast`, `netmask`, `wildcard`, full `addressRange`, `totalAddresses`, `usableRange`, `usableAddresses`, and `hostConvention`. A range contains inclusive `first`/`last` address strings. `normalizedCidr` clears host bits; `hostBitsSet: true` makes that normalization explicit. For example, `192.0.2.129/24` normalizes to `192.0.2.0/24`.

Prefixes /0-/30 exclude network and directed broadcast from conventional usable hosts. **/31 uses both addresses as point-to-point hosts under [RFC 3021](https://www.rfc-editor.org/rfc/rfc3021.html); /32 contains one host.** Neither /31 nor /32 has a directed broadcast, so `broadcast` is **null** for those prefixes; `addressRange.last` still gives the highest address. The [CIDR notation](https://www.rfc-editor.org/rfc/rfc4632.html) calculation uses exact unsigned integer arithmetic without JavaScript's signed 32-bit bitwise operators. `/0` contains exactly **4,294,967,296 addresses**, with a conventional host count of **4,294,967,294**.

Counts describe subnet arithmetic, including reserved/multicast/special-purpose ranges; they do not prove that addresses are routable, assignable, free, or reachable. The tool does not resolve DNS, classify address purposes, scan hosts, or make network requests.

Inclusive limits: **64 input UTF-16 code units**, including whitespace, and **4,096 complete JSON output code units**. Larger inputs/results fail without rounding or truncation. The core loads only when run; input and inert JSON results stay in tab memory until explicit Copy or `.json` Download, outside storage, routes, logs, and requests.

### Regex tester and line diff

Both tools use one short-lived same-origin module worker per run and the shared **30-second absolute deadline**. Regex compilation and execution stay inside the worker, including catastrophic backtracking. Cancel, input/options changes, and navigation terminate old work. Synchronous input/render revision guards prevent stale replies and pending copy/download feedback from publishing after a change. Neither tool has a main-thread, upload, or native fallback.

Enter an **ECMAScript pattern without `/` delimiters**. Slashes remain literal pattern characters. Supported flags are `g`, `i`, `m`, `s`, `u`, and `y`, each at most once. Without `g` or `y`, the tester returns the first match. `g` searches successive positions; `y` starts at index zero and repeats only while matches touch the previous end. With both, sticky anchoring applies. A zero-width match advances one UTF-16 code unit, or one Unicode code point with `u`; a match at the end appears once. Empty patterns and empty test text are valid. PCRE/.NET dialects, replacement expressions, arbitrary JavaScript, and pattern libraries are outside this version.

The JSON contains complete match values, zero-based **UTF-16 code-unit indices and lengths**, numbered captures in group order starting at 1, and named groups. Each participating capture has its own value/index/length, including lookaround captures outside the full match; unmatched captures are `null`. No named groups means `groups: null`. The worker uses internal RegExp match indices (`d`), requiring a current browser; the public flags remain the six listed above. A no-match result exports an empty `matches` array with an exact zero count. Captured HTML stays text.

| Regex resource | Inclusive limit |
| --- | --- |
| Pattern / test text | 2,000 / 100,000 UTF-16 code units |
| Matches / numbered captures per match | 1,000 / 100 |
| Total capture entries | 10,000; numbered and named entries count separately, including unmatched groups |
| Complete JSON | 500,000 UTF-16 code units, including JSON escaping and metadata |

The worker checks capture and escaped-output expansion as it builds JSON. If the complete result exceeds a bound, the run fails without partial output or a truncated total.

Line diff compares **LF-normalized text**, matching browser textarea behavior: CRLF and CR become LF. It preserves other whitespace, Unicode spelling, and final-newline differences; it does not compare original file bytes. UTF-8 patch downloads cannot preserve unpaired UTF-16 surrogates, so the worker rejects those with an error.

| Diff resource | Inclusive limit |
| --- | --- |
| Each input / lines per side | 200,000 UTF-16 code units / 10,000 lines |
| Inserted plus deleted lines | 2,000; replacing one line counts as two edits |
| Comparison algorithm | 2 seconds, inside the worker's 30-second absolute deadline |
| Complete unified patch | 1,000,000 UTF-16 code units |

A terminating LF ends the last line without adding an empty line. The pinned `diff` 9.0.0 implementation supplies intrinsic edit-distance and timeout bounds. Exceeding either returns an explicit error. Patches use fixed `a/input.txt` and `b/input.txt` paths, three context lines, and standard `\ No newline at end of file` markers. Copy and Download contain the full patch. No differences is a valid result with no patch to export. The fixed filenames never come from input, and input text does not enter routes, logs, network requests, or storage.

### ZIP workspaces v1

The **ZIP creator** accepts 1-50 selected/dropped individual files with flat names, including Unicode and empty files. Aggregate input and complete ZIP output each have a **16 MiB** cap. The creator preserves exact names and file bytes; duplicate/unsafe names and output-budget failures fail the whole run without renaming, dropping, or truncating inputs. Drops fail closed unless the browser identifies every dropped item as a file; use Open files otherwise. Download requires a separate explicit action.

Creation uses pinned **fflate 0.8.3 (MIT)** streaming DEFLATE inside a same-origin module worker. The worker reads input slices and checks cumulative compressed bytes including all headers against the output cap. Output uses flagged UTF-8 filenames, fixed DOS timestamps of **1980-01-01 00:00**, and Unix regular-file **0644** permissions. It omits original timestamps, permissions, comments, and extra metadata. ZIP headers can make the output larger than the inputs.

The **ZIP extractor** preflights bounded directory and local-header metadata without inflating contents. It accepts one ZIP up to **16 MiB**, at most **200 entries including directories**, and **64 MiB aggregate declared uncompressed bytes**. It lists at most **100 entries per page**, with exact counts; page navigation re-inspects the archive so all admitted entries remain selectable. A larger declared individual entry may be listed, but only one explicitly selected regular file of at most **16 MiB declared and actual bytes** can be extracted/downloaded.

Paths must fit **1,024 UTF-8 bytes**, **255 bytes per component**, **16 components**, and **64 KiB combined names**. Total header/comment/extra metadata is bounded to **256 KiB**; each extra field area to **4,096 bytes** and 64 fields; entry/archive comments to **1,024 / 4,096 bytes**. Names must use strict flagged UTF-8 or unflagged ASCII. Jellybox rejects invalid encoding, legacy non-ASCII names, Unicode-name override fields, traversal, absolute/drive/backslash/control paths, Windows-reserved components/characters, trailing dots/spaces, duplicate or NFC/lowercase-colliding paths, and file/folder prefix collisions. It does not claim to sanitize or rename names.

Only standard single-disk stored and DEFLATE entries are supported. Encrypted, split/multidisk, ZIP64, unsupported flags/compression, symlink/special-file, self-extracting/prepended/trailing-data containers, conflicting local/directory metadata, overlapping ranges, and invalid descriptors fail explicitly. Metadata inspection checks structure and declared budgets, **not content integrity**. Extraction requires exact actual size and CRC-32 for the selected entry; other entry contents remain unchecked. CRC-32 detects corruption, not authenticity.

For DEFLATE, the worker requires native **`DecompressionStream('deflate-raw')`**. It supplies **1,024-byte compressed pulls through stream backpressure**, bounds retained output and chunk count, and cancels/discards partial output on budget failure. The native decoder rejects malformed/truncated streams, invalid stored-block complements, and trailing compressed junk. Unsupported browsers receive an actionable per-entry error; stored entries remain usable without this capability. No unbounded whole-archive unzip, codec Blob-worker helpers, main-thread processing, upload fallback, COOP/COEP, or CSP changes are required.

Each explicit action reparses the source in a fresh worker with the shared absolute **30-second deadline**. File/entry/page changes and same-tab tool navigation invalidate jobs, queued result effects, pending downloads, and owned object URLs. Opening another tool in a new tab or window (Ctrl/Cmd/Shift-click) keeps the current result. Entries and results stay in tab memory, outside storage, URLs, network requests, and logs. Original file inputs and their metadata are saved only when automatic saving is enabled in Settings. A selected entry downloads as **`application/octet-stream`** under its validated leaf name; nested paths do not create folders. Jellybox never renders extracted HTML/SVG/scripts. Open downloaded files only if you trust them.

There is no extract-all, server filesystem write, archive editing, password recovery, or other archive-format support. These are admission/output bounds, not a low-peak-memory guarantee: native decoder buffers, compressed/output bytes, Blob construction, and browser copies can coexist.

### Local files and browser support

These intake rules apply to the browser file tools. Open, drop, or paste **one file at a time**, up to **16 MiB inclusive (16,777,216 bytes)**. The browser ZIP creator has a separate multi-file intake: explicit selection/drop of up to 50 individual files and 16 MiB in total, without folders or paste. Native PDF intake has its own rules below. File inspector and File checksum accept any file type; declared MIME and the filename extension do not prove the contents. Single-file browser workspaces reject folders, multiple files, malformed metadata, filenames above 1,024 UTF-16 code units, and MIME declarations above 255 code units with an error. Empty files are valid for inspection and checksums; CSV requires a header, and image processing requires a supported nonempty image. Paste works only inside the focused file intake area; ordinary text paste elsewhere stays unchanged. Selecting the same file again clears the old result. Cancelling the file chooser clears the selection in browsers supporting the native file-input `cancel` event.

The conservative byte cap applies to these file workspaces. Web Crypto needs a whole-file buffer and can allocate additional internal copies, so even these bounded files use more memory than their byte size. The inspector reads only a 256-byte slice. CSV keeps bounded source text and parsed rows inside its worker. Jellybox does not promise streaming or large-file processing.

| Capability | Requirement and behavior |
| --- | --- |
| File selection and reading | Current browser with File, Blob, and `Blob.arrayBuffer()`. File-picker access does not require the File System Access API or folder permissions. |
| Dedicated processing | Same-origin dedicated module workers. The app bundles the worker as a static asset; ordinary workers do not need COOP/COEP or cross-origin isolation. If workers fail or are unavailable, Jellybox shows an error with no main-thread or upload fallback. |
| File inspection | Works without Web Crypto when the browser permits local file reading and workers. |
| File checksums | Localhost with `crypto.subtle.digest` in the browser and worker. Insecure non-localhost origins commonly lack this capability; the native service is loopback-only. |
| File paste | Browser/OS support for files in clipboard paste events. Use Open file or drop if your browser exposes only text. Jellybox does not read the clipboard in the background. |

Each run uses one short-lived worker with a **30-second limit**. Cancel terminates it; selection/options changes and tool navigation also terminate it and discard stale messages. The UI reports named processing stages, not invented byte percentages: Web Crypto exposes no digest progress events. Inspector reports have an 8,192-code-unit output cap. Failures stay visible with recovery guidance.

`src/workers/useLocalWorker.ts` shares this lifecycle without moving processing onto the main thread. Use a stable module-level `LocalWorkerAdapter<Operation, Result, Stage>` with `createWorker()`, throwing `validateRequest(operation)`, and an `isResponse(unknown)` type guard. Requests add an `id` to an operation with a `tool` identifier; replies carry that `id` and `tool` plus a stage, result, or visible error. The hook returns `{ state, run, cancel, reset }` and exports `LocalWorkerRequest`, `LocalWorkerResponse`, `LocalProcessingState`, and `LOCAL_TASK_TIMEOUT_MS`. Progress and ordinary rerenders do not restart its absolute deadline. `useFileWorker`, `FileProcessingState`, and `FILE_TASK_TIMEOUT_MS` remain compatibility APIs. `FileIntake` accepts optional picker-only `accept` and explanatory `typeHint` props; callers must still validate actual file bytes and types.

### CSV workspace v1

Select **Comma (CSV)** or **Tab (TSV)**; Jellybox does not guess the separator from the contents, MIME, or filename. PapaParse runs inside the same-origin CSV module worker with dynamic typing off. The worker decodes bytes as strict UTF-8, removes exactly one leading UTF-8 BOM, and rejects invalid encoding rather than inserting replacement characters. It preserves any further BOM characters as data.

The first record contains headers. Headers must be distinct, nonempty strings with non-whitespace content; comparison is exact and case-sensitive. Headers such as `__proto__`, `constructor`, numeric-looking strings, and strings containing spaces remain valid. Jellybox rejects malformed quotes and ragged rows with record/column guidance instead of renaming headers or discarding cells. Quote the whole field when it contains a separator, quote, CR, or LF, and double quotes inside quoted fields. A closing quote must touch the separator or row ending. Use consistent CRLF, LF, or CR record endings; Jellybox detects the first terminator outside quoted headers. Quoted values may contain any of these newline sequences unchanged.

Blank records are **not skipped**. One final CRLF, LF, or CR ends the last record without creating another row. Extra blank records contain one empty cell, so they fail the width check in multi-column files. Quoted empty strings and whitespace-only data values remain data. Error row numbers count CSV records, including the header, rather than physical lines within quoted cells. Empty/BOM-only files fail; header-only files are valid.

| Boundary | Inclusive limit |
| --- | --- |
| Source file | 16 MiB (16,777,216 bytes) |
| Data rows / columns / data cells | 100,000 / 200 / 1,000,000 |
| Header / cell / filter substring | 256 / 16,384 / 16,384 UTF-16 code units |
| Preview | 100 data rows and 2,000 rendered cells **including headers**; wide files show fewer rows |
| Individual preview value | 256 UTF-16 code units, without splitting surrogate pairs |
| Full CSV or JSON download | 32 MiB (33,554,432 UTF-8 bytes) |
| Each worker run | 30 seconds, including reads and export generation |

The parser checks row/cell limits as it reads records, aborts on the first failure, and discards partial data. Preview truncation affects only the table; Jellybox shows exact preview/total counts and the number of shortened values. Headers, previews, and options stay in tab memory. Original selected files are saved only when automatic saving is enabled in Settings; text routed from Smart Paste is never saved.

Transforms run in this order: **substring filter, optional exact-row deduplication, stable lexical sort**. Global filtering matches a substring in any single cell; a column filter checks only that column. The case-sensitive checkbox controls whether comparison uses unchanged strings or JavaScript's locale-independent Unicode lowercase mapping. Jellybox does not trim or normalize strings. Deduplication compares the full row and retains the first occurrence. Sorting compares UTF-16 code units, with explicit ascending/descending direction and source order for ties; `10` sorts before `2`. Counts show source rows, matched rows, duplicate rows removed, and output rows.

Preview once to populate the column selectors. Each explicit preview or download reparses the source in a short-lived worker. Changing files, separators, or options cancels pending work and clears stale results and download URLs; navigation also terminates the worker. New files reset transformations and column selections while keeping the input separator. Separator changes reset selected columns. Late worker replies and pending downloads cannot replace current results.

Downloads contain **all transformed rows and full values**, not just the preview. CSV uses comma separators, quoted fields, doubled internal quotes, and CRLF record endings. JSON contains an array of objects with string values and safe own keys, including prototype-looking names; a header-only file produces `[]`. The worker writes bounded chunks and checks encoded byte counts before accepting each chunk. It never stringifies a whole dataset before checking the export cap or inserts a full export into a textarea.

**Spreadsheet warning:** spreadsheet applications may execute formula-like CSV fields. Jellybox preserves raw values by default. An unchecked-by-default option prefixes headers and cells beginning with `=`, `+`, `-`, `@`, tab, or CR with an apostrophe in CSV downloads only. If prefixing would create duplicate headers, the export fails with guidance to choose raw CSV or JSON. It does not claim complete spreadsheet safety, including for fields with leading whitespace. JSON remains raw data regardless of this option. Open only data you trust.

### Local image limits and fidelity

The five image workspaces support **static PNG, JPEG, and WebP only**, detected from file bytes. SVG, GIF (including single-frame GIF), AVIF, HEIC, unsupported formats, APNG, and animated WebP are rejected explicitly. Picker filters and MIME / filename hints are not validation. Before any decoding or preview, a metadata probe plus bounded container checks validate dimensions and reject detected animation. Decoded and encoded dimensions are checked again. No raw selected file becomes an image URL.

| Image resource | Inclusive limit |
| --- | --- |
| Input file | 16 MiB / 16,777,216 bytes |
| Coded source, oriented source, decoded image, and output | 16,000,000 pixels total; 8,192 pixels per side |
| Encoded output | 32 MiB / 33,554,432 bytes |
| Validated-source and processed-output thumbnails | Fit within 1,024 x 1,024 pixels; 8 MiB encoded PNG cap each |
| Processing | One active dedicated worker; 30-second absolute deadline, not extended by progress |

These are conservative admission limits, **not a promise of low peak memory**. A 16-million-pixel 8-bit RGBA raster alone needs about 64 MB; decoders, canvases, encoded buffers, thumbnails, and browser-internal copies can use several times that. Small compressed files can still require substantial memory. Lower dimensions or input size if a browser cannot complete the job.

Workers feature-detect `createImageBitmap`, `OffscreenCanvas`, 2D contexts, and `convertToBlob`. Unsupported browsers receive an error; there is no upload, native engine, or main-thread processing fallback. Each output is newly encoded, and its actual Blob MIME and byte signature / dimensions must match the requested format. A browser returning PNG for an unsupported JPEG / WebP encoder is rejected rather than relabelled.

JPEG EXIF orientation is applied intentionally using `createImageBitmap` with `imageOrientation: 'from-image'`; displayed source dimensions include orientation. Canvas outputs are browser-produced 8-bit / sRGB-style re-encodes. Original metadata, EXIF, profiles, wide-gamut fidelity, and original-file losslessness are not promised. JPEG uses an explicit white background for alpha. Output quality and byte size depend on the browser encoder; PNG ignores the lossy-quality control and may grow.

When present, EXIF orientation requires one IFD0 Orientation tag with type SHORT, count 1, and value 1-8; duplicate tags and invalid types, counts, or values are rejected. Absent orientation defaults to 1. JPEG EXIF must precede the first scan (`SOS`), and PNG `eXIf` must precede image data (`IDAT`). Browsers can ignore later metadata, including mirrors that leave dimensions unchanged. This v1 also rejects PNG XMP / raw-profile metadata and WebP EXIF / XMP metadata rather than guessing orientation. JPEG support covers baseline / extended-sequential / progressive frame markers (SOF C0 / C1 / C2), not zero-height / DNL images. Header checks do not prove CRC or compressed-data validity; the browser must still decode the admitted image.

For crop and rotate, choose **Load image preview** to validate and re-encode a bounded PNG thumbnail of the oriented source. Crop coordinates refer to this displayed orientation, not a JPEG's coded axes or thumbnail pixels. The selection overlay scales with the thumbnail; the numeric X/Y/width/height values specify the exact output rectangle. A full-frame or one-pixel rectangle is valid. Rotation offers only the three clockwise right-angle turns; it does not offer flips or arbitrary angles.

The result preview shows a bounded thumbnail of the **encoded output**. Full output bytes are available through a local download; originals are not modified. ImageBitmaps are closed and canvas backing stores released on success or failure. Worker termination releases pending work on cancel, changed selection / options, navigation, timeout, or unmount. Source-preview URLs belong to the current validated source; output-preview and download URLs belong to the current result. Each URL stays live while displayed and is revoked when its owner clears or the workspace unmounts. Image options and results are never persisted. Original selected images and their metadata are saved only when automatic saving is enabled in Settings.

Freehand / arbitrary-angle editors, image batch / ZIP exports, metadata editors, other media formats, CSV editing / charts, archive editors, and Office conversion remain outside this slice. Native PDF page assembly is separate from the browser image tools.

## Native PDF tools: processed on this server

These tools use qpdf 12.2.0 on the same server that serves Jellybox:

| Native workspace | Supported behavior |
| --- | --- |
| PDF merge (`pdf-merge`) | Concatenate 2-8 complete PDFs in the displayed order. Use the move-up/down controls to set that order. |
| PDF extract (`pdf-extract`) | Select pages from one PDF with positive 1-based numbers and forward inclusive ranges, such as `1,3-5`. Preserve entered term order; reject duplicate/overlapping pages, reversed ranges, and missing pages. |
| PDF reorder (`pdf-reorder`) | Supply a comma-separated permutation containing every page of one PDF exactly once. No duplicates, omissions, ranges, or extended qpdf syntax. |

Selecting files or changing options makes no processing request. Before **each processing action**, check the fresh, unchecked consent explaining upload, temporary server storage, expiry/deletion limits, and PDF fidelity. Starting an attempt consumes that consent; changes require consent again. The explicit action creates the job, uploads the selected bytes, and queues processing. Download fetches result bytes only after a separate explicit action.

The service rejects encrypted PDFs, AcroForm/XFA/widget inputs, and detected signature/certification structures. It also rejects structural checks or assembly that require qpdf repair or produce warnings, including qpdf exit 3. It does not preserve form interactivity or signature validity.

**Fidelity policy:** the service assembles pages into an empty primary document and removes page labels. Document-level Info/XMP, bookmarks, page labels, document attachments, and tagging/accessibility structure do not carry over as document features. Pages, resources, and annotations can retain metadata, links, actions, or page-associated embedded content. These tools do **not** sanitize PDFs, remove all hidden data, remove active content, redact, or establish that a PDF is safe.

Results remain untrusted. Jellybox offers them as PDF **attachments only**, under a fixed output filename, with `nosniff` and `no-store`; it does not preview them. Before publication, the service checks a new nonempty bounded output, warning-free structure, expected page count, and output policy. Open a downloaded PDF only if you trust it.

| Native job resource | Inclusive limit |
| --- | --- |
| Each input / aggregate input / result | **16 MiB / 32 MiB / 32 MiB** |
| Admitted source pages / output pages | **1,000 / 1,000** |
| Global retained/staging job slots / native processes | **2 / 1**, shared across tabs and browser profiles |
| Processing deadline | **30 seconds from job creation**, including uploads and queue wait; progress does not extend it |
| Completed artifact retention | **5 minutes after completion**, unless confirmed cancellation/removal happens first |
| Payload reservation / dedicated writable spool | At most **128 MiB globally / 160 MiB tmpfs** |

The service reserves input plus the full output allowance before accepting bytes. It removes inputs after processing, removes failed partial output, and expires successful artifacts. Cancel, Clear, input/options changes, and navigation abort local work and attempt authenticated server cleanup. The service confirms deletion only after it confirms file removal. If a connection failure prevents confirmation, the UI says cleanup is unconfirmed and explains expiry; it does not claim deletion or secure erasure. A service restart invalidates jobs and cleans only recognized owned leftovers before admitting new work.

Filesystem cleanup failures pause new processing. The service resumes queued, already-consented work only after **all** pending cleanup confirms, and restores the original cancellation/error status. Unconfirmed native-process reaping or a failed job-creation rollback keeps processing paused; investigate the failure and restart the container rather than assuming a retry removed its files.

There are no PDF previews, batch ZIP exports, passwords, optimization, Office/media conversion, or generic native-command endpoints.

## Privacy and browser behavior

Browser tools process inputs in tab/worker memory. They clear workspace file selection and results when you change files or tools; changing the checksum algorithm clears the result. Text inputs, search terms, options, and results are not saved. Browser tools do not put input data in routes, server requests, or logs, and do not use a server-processing fallback. Optional original file copies follow the Settings policy below.

The three native PDF tools upload document bytes and bounded operation/page descriptors only after consent and an explicit action. They do not send client filenames or paths. The server temporarily holds private job files and in-memory state under the retention and cleanup rules above. Native capabilities, inputs, and results never enter browser storage. Resetting local data does not delete server jobs. There is no service worker.

### Settings and saved files

Open **Settings** in the sidebar (`#settings`) for Appearance, Saved files, Local data, Privacy, and About. Theme supports Light, Dark, and live System mode; new profiles and reset use System. Existing Light/Dark choices and favorite tool IDs remain compatible with `jellybox.preferences.v1` in local storage. The top-bar theme toggle selects an explicit Light/Dark override.

**Automatically keep file copies** is off by default. Opting in retains only newly opened originals from browser-local file, image, CSV, and ZIP tools, including file names, MIME hints, last-modified timestamps, and the originating tool. This tab must have loaded an enabled setting before selection; files opened while saving is off or its status is still loading are not saved retroactively. It never saves pasted text (including Smart Paste CSV), generated outputs, or native PDF selections. A file pasted into an eligible file intake is an original file input. Reopening from Settings restores one file to its originating workspace without running processing or creating another saved copy; multi-file ZIP selections are retained as individual files.

Copies are stored in IndexedDB, newest first, with a maximum of **10 files and 100 MiB total original bytes**. Existing **16 MiB per-file** limits still apply. The oldest copies are evicted atomically when either retention limit would be exceeded. Consent checks and file writes share transactions; changing the setting or clearing saved files invalidates pending writes from earlier selections, including across tabs. Switching tools or clearing a workspace does not delete retained copies.

Settings offers individual deletion, clear-all, and a confirmed reset of Jellybox preferences and copies. Disabling automatic saving requires confirmation and deletes retained copies. Clear-all leaves the opt-in unchanged. Reset restores System theme, clears favorites, and disables saving; it touches only Jellybox-owned storage, never unrelated site keys or source files on disk. Preference reset remains available if file storage cannot be read, with incomplete deletion reported explicitly. Local usage reports estimated preference bytes and exact saved original bytes, excluding database metadata/overhead.

Browser storage is not a backup or encrypted vault. Anyone with access to this browser profile may be able to read retained files, and browser cleanup or storage eviction can remove them. Data does not sync. Deletion is not secure erasure. Unavailable storage, quota failures, or failed deletion are reported explicitly; file processing remains available without successful saving.

Copy writes the result to your clipboard only when you choose Copy. Download, PNG, and SVG actions create local result files only when you choose them. Text, QR, CSV, and ZIP download URLs expire after one second or clear earlier on result changes/navigation; image preview/download URLs live only with the current result. Your browser, OS clipboard, downloads, extensions, and a compromised host have their own behavior; Jellybox does not control those systems.

The production CSP uses **`connect-src 'self'` only for intentional same-origin API traffic**, replacing the static-only server's `connect-src 'none'`. Workers remain restricted to `worker-src 'self'`; other CSP restrictions stay tight, including same-origin scripts/styles/fonts, `object-src 'none'`, `form-action 'none'`, and `frame-ancestors 'none'`. `img-src 'self' blob:` permits local validated output thumbnails. Assets ship with the application; there are no external fonts, CDNs, analytics, or external processing APIs. Browser-tool processing still makes no API requests.

The browser bundle includes `qrcode` (MIT) for QR encoding, `yaml` (ISC) for parsing/serialization, `papaparse` (MIT) inside the CSV worker, `diff` 9.0.0 (BSD-3-Clause) inside the text worker, `fflate` 0.8.3 (MIT) inside the ZIP worker, `image-size` (MIT) for metadata-only image dimensions, `entities` 9.0.0 (BSD-2-Clause) for HTML entity encoding/decoding, and `punycode` 2.3.1 (MIT) for IDN hostname conversion. Jellybox validates EXIF orientation separately. All run locally. Image decoding/encoding uses browser APIs, not a bundled native codec; the QR preview uses inline generated geometry rather than a remote image or QR service.

Browser dependency notices ship at `/third-party-notices.txt`; their source is `public/third-party-notices.txt`.

## Native runtime versions and notices

`Dockerfile` pins the official `node:24-trixie-slim` multi-platform index to:

```text
sha256:83079001d4ca6bf276035aa1c7b819b9542fc87a858a4fdc52ccc014bbf92143
```

The measured Linux/amd64 manifest is `sha256:efb444a6c8b45a1ebdd70974912147dc2be917714174f52334e236aa23c0e3a6`, from the [official image recipe at revision 124c150](https://github.com/nodejs/docker-node/tree/124c15078a1583bc7507428f416af056abb0ee2b/24/trixie-slim). It contains Node **24.23.0** and Debian **13 (trixie)**. The runtime pins qpdf/libqpdf30 **12.2.0-1**, util-linux **2.41.5-0+deb13u1** (`prlimit`), and tini **0.19.0-3+b8**, with no recommended packages.

The measured package set adds ten packages to the pinned base:

| Added binary package | Version |
| --- | --- |
| qpdf / libqpdf30 | 12.2.0-1 |
| tini | 0.19.0-3+b8 |
| libgnutls30t64 | 3.8.9-3+deb13u4 |
| libjpeg62-turbo | 1:2.1.5-4 |
| libp11-kit0 | 0.25.5-3 |
| libffi8 | 3.4.8-2 |
| libidn2-0 | 2.3.8-2 |
| libtasn1-6 | 4.20.0-2+deb13u1 |
| libunistring5 | 1.3-2 |

The container publishes separate `/native-notices.txt` and `/native-runtime-inventory.txt` files. Build-time generation preserves the browser notices byte-for-byte, concatenates **exact installed notice/license bytes** with path/hash delimiters, and retains the originals under `/usr/share/doc`, `/usr/share/common-licenses`, and `/usr/local/LICENSE`. The inventory records all installed Debian binary/source versions and versioned source references, inherited Node tooling packages, Node's bundled component versions, `ldd` output for Node/qpdf/prlimit/tini, file-owning packages, and SHA-256 hashes of the included notice files. It bounds notices to 8 MiB and the inventory to 256 KiB.

qpdf's Apache-2.0 label does **not** describe the whole runtime. Its actual dependency closure includes GnuTLS, libjpeg-turbo, p11-kit, libidn2, libunistring, libtasn1, nettle/hogweed, GMP, libffi, zlib, glibc, and GCC runtime libraries; `prlimit` also links libsmartcols. The installed copyrights include LGPL/GPL terms and exceptions, IJG/BSD-style terms, and other component licenses. Node uses MIT plus its bundled-component notices, and tini uses MIT/Expat. Read the exact files and their per-file scopes rather than assigning one license to the image.

Source references include the matching [Node source release](https://nodejs.org/download/release/v24.23.0/node-v24.23.0.tar.xz), the image recipe above, and each Debian source version in the generated inventory, such as [qpdf 12.2.0-1](https://snapshot.debian.org/package/qpdf/12.2.0-1/). References and notices are **not legal approval or a complete corresponding-source distribution**. Before redistributing an image, assess each applicable license, retain notices, and supply corresponding source, Debian patches, build/relinking material, or valid offers where required. A link alone does not establish compliance with those obligations.

Rebuilds can resolve changed transitive Debian dependencies even with pinned principal packages. Use the inventory from the image you distribute, refresh the base/pins deliberately for security updates, and measure that image rather than reusing another experiment's size or dependency list. You can validate the native packaging without application compilation:

```powershell
docker build --target native-base -t jellybox-native-base:local .
```

## Structure

- `src/navigation.tsx`: App-owned navigation intent and workspace publication/cancellation hooks.
- `src/tools`: pure transformations, cryptographic wrappers, tool catalog, settings, and focused tests.
- `src/files`: file validation/inspection/checksum core, typed dedicated-worker messages, catalog, and bounded worker lifecycle.
- `src/archives`: bounded ZIP metadata/creation/selective extraction, strict paths/CRC/streaming, worker protocol, catalog, and workspaces.
- `src/csv`: strict UTF-8 CSV/TSV core, bounded transforms/exports, worker protocol/adapter, catalog, and table workspace.
- `src/text-lab`: bounded ECMAScript regex JSON and unified line patches, dedicated-worker protocol/adapter, catalog, and text inputs.
- `src/workers`: shared short-lived worker lifecycle with absolute deadlines, cancellation, and stale-response protection.
- `src/images`: predecode format / resource probes, bounded image pipeline, image protocol / worker, and catalog.
- `src/native-pdf`: consent-gated native PDF intake, page plans, same-origin client lifecycle, and workspaces.
- `src/components`: Home directory, shared tool controls, text and file workspaces, result handling, and local copy/download actions.
- `src/styles`: theme/type/motion tokens, shared primitives, shell, Home, workspace, and feature styles.
- `src/App.tsx`: Home, Settings and hash-fragment tool routing, suite navigation, responsive shell, favorites, theme, and native cleanup notices.
- `src/saved-files`: opt-in IndexedDB original-file storage, bounded retention, and shared storage state.
- `shared`: DOM-free native PDF protocol and validation shared by client and server.
- `server`: same-origin static/API boundary, bounded job lifecycle, and qpdf adapter.
- `runtime`, `Dockerfile`, and `compose.yaml`: native notices, startup/health checks, pinned runtime, and loopback-only container controls.
- `nginx.conf`: retained static-only parity reference, unused by the runtime.

Run `npm test` for transformations, edge cases, and workspace/privacy regressions. `npm run build` performs strict frontend/server TypeScript checking and produces `dist` plus `build`.

### Workspace navigation lifecycle

App mounts one `WorkspaceNavigationProvider` and handles route/focus updates through its `onNavigate` callback. Workspaces and result owners call `useWorkspaceNavigation(onLeave?)`, which returns stable `isCurrent()` and `publishWhenCurrent(publish)` functions. The provider handles native document capture, hash/history transitions and page lifecycle events; consumers do not install document navigation listeners.

Capture closes `isCurrent()` before React can flush queued effects. The provider waits until click dispatch finishes before confirming the intent, because a later handler can still call `preventDefault()`. Modified/non-primary clicks, same-tool and skip links, downloads, external origins and non-self targets preserve the current workspace. Confirmed navigation invokes `onLeave` without awaiting it; callbacks must invalidate/abort synchronously, remain idempotent, and initiate any asynchronous cleanup separately. Unmount also invokes cleanup. Restoring a page from the back/forward cache permits new work after cancelling the old work.

Mark app navigation anchors with `data-workspace-navigation`, including the brand, Home rail, top-bar Home link, tool links, Home cards, and not-found recovery links. The provider also recognizes the existing `.tool-link` and `.brand` anchors. Empty fragments and `#home` identify the same Home route. ZIP, image, native PDF, and other workspaces use the shared hook rather than matching shell classes or installing their own navigation listeners.

Use `publishWhenCurrent(() => { /* check the original input/render revision, then publish */ })` for queued effects and async completions. It runs immediately for a current owner or waits for an undecided click. A cancelled click resumes the queued publication; confirmed leave/unmount discards it. It returns a cancellation function suitable as an effect cleanup. Keep the existing per-input/render revision checks inside the callback: a cancelled navigation must not revive results for inputs that changed in the meantime. Standalone workspace/result tests should wrap `WorkspaceNavigationProvider`.

## Design system

`src/main.tsx` imports local Inter Variable and JetBrains Mono Variable fonts and `src/styles/index.css`. The stylesheet imports `tokens.css`, `base.css`, `components.css`, `shell.css`, `home.css`, `workspace.css`, `json-tree.css`, `files.css`, `images.css`, `csv.css`, `text-lab.css`, `archives.css`, and `native-pdf.css`, in that order. Layers remain ordered `reset, base, layout, components, responsive`; feature media queries belong in their feature file's `responsive` layer. Shared editor, result, options, and field primitives cover the 33 Wave tools; JSON trees, crop/rotate previews, and consent-gated native PDF workspaces use the same semantic tokens.

Light tokens live on `:root`; `:root[data-theme="dark"]` overrides the same color roles. App owns the root `data-theme` attribute. New styles should use semantic tokens rather than raw colors or legacy aliases. Legacy aliases remain only for compatibility.

### Tokens

All color property names are listed below. Foregrounds prefixed `on-` are intended for their matching surfaces.

| Roles | Custom properties |
| --- | --- |
| Primary | `--color-primary`, `--color-on-primary`, `--color-primary-container`, `--color-on-primary-container` |
| Secondary | `--color-secondary`, `--color-on-secondary`, `--color-secondary-container`, `--color-on-secondary-container` |
| Tertiary | `--color-tertiary`, `--color-on-tertiary`, `--color-tertiary-container`, `--color-on-tertiary-container` |
| Error | `--color-error`, `--color-on-error`, `--color-error-container`, `--color-on-error-container` |
| Background | `--color-background`, `--color-on-background` |
| Surface | `--color-surface`, `--color-surface-dim`, `--color-surface-bright`, `--color-on-surface` |
| Containers | `--color-surface-container-lowest`, `--color-surface-container-low`, `--color-surface-container`, `--color-surface-container-high`, `--color-surface-container-highest` |
| Variant | `--color-surface-variant`, `--color-on-surface-variant` |
| Outline | `--color-outline`, `--color-outline-variant` |
| Inverse | `--color-inverse-surface`, `--color-inverse-on-surface`, `--color-inverse-primary` |

| Scale | Custom properties and values |
| --- | --- |
| Radius | `--radius-sm` 4px; `--radius` 6px; `--radius-md` 10px; `--radius-lg` 14px; `--radius-full` 9999px |
| Spacing | `--space-xs` 4px; `--space-sm` 8px; `--space-md` 16px; `--space-lg` 24px; `--space-xl` 32px; `--space-section` 40px; `--space-page` 24px |
| Families | `--font-sans` Inter Variable with system fallbacks; `--font-mono` JetBrains Mono Variable with Cascadia, SFMono, Consolas, and Liberation Mono fallbacks |
| State motion | `--duration-state` 120ms; `--ease-state` ease-out; `--delay-state` 0ms |
| Enter motion | `--duration-enter` 180ms; `--ease-enter` cubic-bezier(0.2, 0, 0, 1); `--delay-enter` 0ms |
| Exit motion | `--duration-exit` 120ms; `--ease-exit` cubic-bezier(0.3, 0, 1, 1); `--delay-exit` 0ms |

Type sizes and leading use rem units; the table gives their pixel equivalents at the default 16px root size. Tracking is in pixels. Body and UI text use the sans family; code and uppercase metadata use mono.

| Role | Size / leading; weight; tracking | Custom properties |
| --- | --- | --- |
| Display large | 34 / 40; 600; -0.6 | `--text-display-lg`, `--leading-display-lg`, `--weight-display-lg`, `--tracking-display-lg` |
| Display large mobile | 26 / 32; 600; -0.4 | `--text-display-lg-mobile`, `--leading-display-lg-mobile`, `--weight-display-lg-mobile`, `--tracking-display-lg-mobile` |
| Headline large | 22 / 28; 600; -0.3 | `--text-headline-lg`, `--leading-headline-lg`, `--weight-headline-lg`, `--tracking-headline-lg` |
| Headline medium | 16 / 22; 600; -0.1 | `--text-headline-md`, `--leading-headline-md`, `--weight-headline-md`, `--tracking-headline-md` |
| Title medium | 14 / 20; 600; 0 | `--text-title-md`, `--leading-title-md`, `--weight-title-md`, `--tracking-title-md` |
| Body medium | 14 / 20; 400; 0 | `--text-body-md`, `--leading-body-md`, `--weight-body-md`, `--tracking-body-md` |
| Body small | 12 / 18; 400; 0 | `--text-body-sm`, `--leading-body-sm`, `--weight-body-sm`, `--tracking-body-sm` |
| Label large | 13 / 18; 500; 0 | `--text-label-lg`, `--leading-label-lg`, `--weight-label-lg`, `--tracking-label-lg` |
| Label small | 12 / 16; 500; +0.2 | `--text-label-sm`, `--leading-label-sm`, `--weight-label-sm`, `--tracking-label-sm` |
| Mono medium | 13 / 18; 500; 0 | `--text-mono-md`, `--leading-mono-md`, `--weight-mono-md`, `--tracking-mono-md` |

Legacy compatibility aliases resolve against the active theme:

| Alias | Mapping |
| --- | --- |
| `--page` | `--color-surface` |
| `--surface` | `--color-surface-container-lowest` |
| `--sidebar` | `--color-surface-container-low` |
| `--subtle` | `--color-surface-container` |
| `--border` | `--color-outline-variant` |
| `--ink` | `--color-on-surface` |
| `--muted` | `--color-on-surface-variant` |
| `--accent` | `--color-primary` |
| `--accent-hover` | sRGB mix of 90% `--color-primary` and 10% `--color-on-surface` |
| `--accent-soft` | `--color-surface-container` (low-emphasis selection background) |
| `--on-accent` | `--color-on-primary` |
| `--error` | `--color-error` |
| `--error-soft` | `--color-error-container` |
| `--focus` | `--color-primary` |
| `--mono` | `--font-mono` |

WCAG text contrast checks against the reference colors pass AA without changing the palettes:

| Text / background | Light | Dark |
| --- | --- | --- |
| Muted / page, lowest, low, or base container (minimum) | 8.04:1 | 9.61:1 |
| Primary / surface | 6.40:1 | 10.96:1 |
| On-primary / primary | 6.72:1 | 7.78:1 |
| On-primary / primary hover | 7.48:1 | 8.00:1 |
| Minimum across 28 intended foreground/background pairings per theme | 4.54:1 | 4.56:1 |

`base.css` supplies a 2px primary focus outline with 2px offset, theme-aware selection, and reduced-motion overrides. Editor and scroll-region focus rings retain their inset offsets.

### Shared primitives

| Classes | Usage |
| --- | --- |
| `.button`, `.button.primary` | Secondary and primary actions, optionally with an inline icon. |
| `.icon-button` | 32×32 icon-only action; supply an accessible label. |
| `.text-button`, `.icon-text` | Low-emphasis action, optionally with an icon. |
| `.chip`, `.chip[aria-pressed="true"]` | Toggle/filter control with explicit selected state. |
| `.status-chip` | Noninteractive status with secondary-colored text, border, and optional icon. |
| `.card`, `.card-interactive` | Bordered content card or linked card. Use real links for navigation. |
| `.section-header` | Wrap an h2/h3; a pseudo-element supplies the trailing rule. |
| `.mono-label` | Small uppercase metadata in the mono family and outline color. |
| `.badge`, `.badge.badge-soon` | Emphasis label or muted Soon badge. Disable the placeholder control separately; CSS does not disable behavior. |
| `.search-field`, `kbd` | Search icon/input/shortcut row and shortcut chip. Label the input. |
| `.field`, `.number-field` | Labelled native input/select and compact numeric variant. |
| `.checkbox`, `.checkbox-group` | Native checkbox label and related fieldset. |
| `.error-message`, `.preference-notice` | Visible errors or storage notices using error-container colors. |
| `.skip-link` | Keyboard-visible bypass link. |

Editor, result, options, and feature class names from the previous stylesheet remain available. Suite disclosures, the grid brand mark, and route-aware status replace the old nav-filter, tool-glyph, local-status, and brand-period shell markup in `shell.css`. Crop previews use SVG geometry attributes rather than inline styles, so the existing `style-src 'self'` policy remains intact.

### Icons, brand, and font assets

`Icon` exports `IconName` and accepts `{ name, size?: number, filled?: boolean }`. Its default size is 20px; `filled` selects the FILL 1 star for favorites. All other symbols use official Material Symbols Outlined paths at weight 400 / FILL 0, with a `0 -960 960 960` viewBox. Icons are decorative (`aria-hidden`, nonfocusable); the containing control owns its accessible name.

Available names:

```text
arrow, arrow_back, arrow_forward, box, calculate, casino, check, chevron_right,
close, code, content_copy, content_paste, copy, dark_mode, data_object,
description, difference, dock_to_right, download, enhanced_encryption,
expand_more, fingerprint, folder_zip, history, home, http, image, inventory_2,
key, keyboard, light_mode, link, memory, menu, moon, qr_code,
regular_expression, schedule, schema, search, shield, shield_lock, star,
straighten, sun, table_view, tag, text_fields, tune, upload_file, verified_user
```

Legacy aliases are `box` → `inventory_2`, `sun` → `light_mode`, `moon` → `dark_mode`, `arrow` → `arrow_forward`, and `copy` → `content_copy`.

`BrandMark` accepts optional `size` (24 by default) and `className`. Its four squares use `.brand-mark-primary`, `.brand-mark-muted` (twice), and `.brand-mark-secondary`, styled in `shell.css`. The favicon uses the same geometry with fixed colors readable on light and dark tabs.

Both font packages are exact-pinned at 5.3.0. They expose normal variable-weight CSS but no per-subset CSS entry points, so `wght.css` includes their Unicode-ranged subsets without italic or optical-size variants. Browsers request the subsets needed by the displayed text. Vite's `assetsInlineLimit: 0` ensures even tiny font subsets become same-origin files under `/assets`, never CSP-blocked `data:` URLs. The Node service serves `.woff2` as `font/woff2` and permits same-origin fonts with `font-src 'self'`; `connect-src 'self'` permits consented native PDF requests. There are no icon fonts, CDN imports, or runtime font requests to third parties. OFL 1.1 and Apache 2.0 notices ship alongside the existing dependency notices in `public/third-party-notices.txt`.

### Directory metadata

`src/tools/catalog.ts` retains existing tool identifiers, categories, settings, and behavior, and exports:

- `CATEGORY_META: Record<Category, { label: string; icon: IconName; tone: 'primary' | 'secondary' | 'tertiary'; blurb: string }>` for suite navigation and descriptions.
- `TOOL_ICONS: Record<ToolId, IconName>` and `TOOL_FORMATS: Record<ToolId, readonly string[]>` for cards and footers.
- `FEATURED_TOOL_IDS: readonly ToolId[]`: `json`, `csv`, `diff`.
- `QUICK_LAUNCH_TOOL_IDS: readonly ToolId[]`: `jwt`, `base64`, `regex`, `timestamp`.

All maps cover the 62 real tools: 59 browser tools and 3 native PDF tools. `Native PDF (server)` has separate category metadata and `PDF · SERVER` format labels. New tools reuse the documented official Material Symbols, including `schema`, `http`, `enhanced_encryption`, and `shield_lock`; no additional icon paths are needed. Presentation metadata must not imply unsupported processing, verification, or file formats.

### Shell and Home

- Routes: `/`, `/#`, and `/#home` open Home; `/#<tool-id>` opens a tool; other fragments show "Tool not found". After navigation, focus moves to the page `h1`.
- Sidebar: search (`/` focuses it, Escape clears it), Home, Favorites (filters to saved favorites), and one disclosure per category suite with its tool count. The active tool's suite starts expanded. A search or the Favorites filter expands every suite with matches; suites stay toggleable.
- Top bar: Home link and catalog-derived suite breadcrumb, a non-interactive route-aware status chip, and the theme toggle. Home and browser routes show "Browser · Local only"; native PDF routes reuse "Processed on this server" and explain that uploads require fresh consent and the labelled server action.
- Home: hero, featured tools, quick launch, and an all-tools directory with a text filter, suite chips, A–Z sorting, and favorite toggles. Counts derive from the catalogs. Browser tools process inputs locally, with optional saved file copies in Settings; the 3 native PDF tools send files to this Jellybox server only after consent. The hero, sidebar, and workspace footers distinguish those paths instead of promising app-wide zero network activity.
- Smart Paste runs only when you paste plain text into its box on Home. It inspects the whole paste locally (up to 100,000 UTF-16 code units), not tokens embedded inside other text. JSON containers, recognizable JWTs, and consistent multi-row CSV open their workspaces with the original input; nothing is converted or exported automatically. Flat record arrays that the JSON to CSV tool accepts offer that tool as an alternative. Recognizable malformed JSON or JWT opens unchanged with a diagnostic. JWT recognition does not verify signatures.
- A single CSV row, uneven CSV rows, and a bare ten-digit number offer choices on Home. When no format matches or inspection is skipped for size, the complete paste remains available for a manual choice. The selected tool's own limits still apply. The paste stays in tab memory, never in the URL or browser storage, and Back does not restore it.
- Settings: live theme controls, opt-in saved original files with reopen/delete actions, local-data reset, Privacy, and About.
- Placeholders: Recent, Air-Gap Audit, Shortcuts, and the "Most used" sort are disabled and marked "Soon". They read nothing and show no invented metrics.
- Workspaces: `data-workspace-navigation` routes leaving links through the App-owned navigation-intent provider. ZIP and image work stop and release owned URLs; native PDF work aborts local transport and requests authenticated server cleanup. Unconfirmed cleanup notices remain visible after navigation, including on Home.
