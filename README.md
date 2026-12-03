# Jellybox

Jellybox has 26 browser-local workspaces and three consent-gated native PDF tools in one React/TypeScript application. A small Node.js 24 service serves the assets and a same-origin PDF API. Browser tools keep their inputs local; native PDF tools upload selected PDFs to this server after an explicit action and fresh consent. Jellybox has no accounts, database, or telemetry.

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

The following 26 workspaces process inputs in the browser. Their worker and local-download APIs remain unchanged.

| Browser workspace | Supported behavior |
| --- | --- |
| JSON | Format with 2 spaces, 4 spaces, or tabs; minify; validate syntax. Preserves number spelling, string escapes, and duplicate keys instead of parsing and reserializing values. |
| Base64 | Standard padded Base64 for UTF-8 text. Decoding ignores ASCII spaces, tabs, CR, and LF; rejects noncanonical padding, invalid UTF-8, and the URL-safe alphabet. Preserves a leading Unicode BOM. |
| URL components | `encodeURIComponent` / `decodeURIComponent` semantics. Encodes one component, not a whole URL. Does not interpret `+` as a space. |
| Text counts | Whitespace-separated words, Unicode code points, UTF-8 bytes, and CR/LF/CRLF-delimited lines. Empty text has zero lines; a final line break adds an empty line. Code points are not visual graphemes. |
| Case conversion | Lowercase, uppercase, title case, camelCase, snake_case, and kebab-case. Identifier modes split punctuation, acronym boundaries, and camel-case boundaries. Case conversion uses JavaScript's locale-independent Unicode rules. |
| Text cleanup | Explicit trim, space/tab collapse, blank-line removal, case-sensitive deduplication, and sorting options. Applies that order; normalizes line endings to LF. Sorts by Unicode UTF-16 code-unit order, not locale collation. |
| Regex tester | Browser ECMAScript RegExp patterns, explicit g/i/m/s/u/y flags, matches, numbered captures and named groups with UTF-16 positions. Worker-only compilation/execution; complete JSON copy/download. |
| Line diff | Line-based comparison of two LF-normalized texts. Complete standard unified patch with fixed paths, three context lines, and missing-final-newline markers. Preserves other whitespace and Unicode spelling. |
| UUID v4 | 1-1,000 values with cryptographic random bytes and RFC version/variant bits. |
| Passwords | 1-100 passwords, each 1-1,024 characters. Choose lowercase, uppercase, digits, and symbols. Includes each selected group. Uses unbiased random indices and rejection sampling of whole candidates; no `Math.random`. |
| Text hashing | SHA-256, SHA-384, SHA-512 only, as lowercase hexadecimal digests of UTF-8 input. Empty text is valid. Not encryption, HMAC, file hashing, or password hashing. |
| Timestamps | Explicit seconds, milliseconds, or ISO input. Seconds allow up to 3 decimal places; milliseconds must be integers. ISO input requires `T`, seconds, and `Z` or a numeric `+HH:mm` / `-HH:mm` offset. Fractions allow 1-3 digits. Rejects invalid calendar dates, leap seconds, 24:00, missing timezones, and out-of-range dates. Supports four-digit and signed six-digit ISO years and the JavaScript Date range of +/-8,640,000,000,000,000 milliseconds. |
| QR generator | Text or URL payloads up to 2,000 UTF-8 bytes, with medium error correction. Inline black/white SVG preview and local 256, 512, or 1,024 pixel PNG/SVG downloads. Keeps the complete payload or reports an error. PNG export requires canvas support and checks the returned MIME type. URLs remain data; Jellybox does not open them. |
| Unit converter | Length, mass, temperature, time, speed, and digital storage. Labels decimal KB/MB/GB/TB versus binary KiB/MiB/GiB/TiB. Accepts finite decimal/scientific-notation values, including zero and negatives; rejects invalid units, overflow, and underflow to zero. Applies no physical-range checks. |
| JWT decoder | Inspects three-segment compact JWS headers and claims as UTF-8 JSON objects. Labels decoded and downloaded content unverified. Preserves JSON number spelling and string escapes. Rejects JWE, malformed/noncanonical Base64URL, duplicate keys, invalid UTF-8/BOM, detached payloads, and unencoded payloads. Performs no signature, issuer, audience, expiration, or authorization checks. |
| YAML / JSON | Converts JSON-compatible YAML 1.2 core data and JSON in either direction. Supports Unicode, multiline strings, scalar roots, and empty YAML as JSON null. Rejects anchors/aliases (including cycles), explicit/custom tags, duplicate or non-string/complex mapping keys, multiple documents, YAML 1.1 directives, and numbers that would lose supported precision. |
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

The password symbol group is `!@#$%^&*()-_=+[]{};:,.?/`. Jellybox includes only the groups you select; generated passwords have no external strength rating.

Most workspaces accept up to 2,000,000 UTF-16 code units per run. JSON formatting also limits expanded output to 8,000,000 code units. QR uses the byte limit above; JWT accepts up to 65,536 code units and 64 container levels. YAML/JSON conversion accepts up to 100,000 code units, 40 nesting levels, 10,000 values and keys, and 500,000 output code units. These small text transformations run on the browser main thread; regex, line diff, and file tools use dedicated workers with their own limits.

Unit conversion uses JavaScript binary64 arithmetic and rounds display to 12 significant digits. Treat the results as approximations rather than arbitrary-precision measurements; subnormal values have reduced precision. Time units represent fixed durations: a day is 24 hours and a week is seven days.

YAML/JSON conversion preserves data rather than source formatting, comments, escapes, or number spelling. It requires JSON-style decimal numbers, integer-valued numbers within +/-9,007,199,254,740,991, and decimals whose mathematical decimal value survives JavaScript number serialization. It rejects negative zero, nonfinite values, and precision loss in either direction; quote high-precision identifiers as strings. Empty JSON input is invalid. The separate JSON formatter still preserves large-number spelling, duplicate keys, and negative zero.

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

Each explicit action reparses the source in a fresh worker with the shared absolute **30-second deadline**. File/entry/page changes and same-tab tool navigation invalidate jobs, queued result effects, pending downloads, and owned object URLs. Opening another tool in a new tab or window (Ctrl/Cmd/Shift-click) keeps the current result. Selected files, names, entries, and results stay in tab memory, outside storage, URLs, network requests, and logs. A selected entry downloads as **`application/octet-stream`** under its validated leaf name; nested paths do not create folders. Jellybox never renders extracted HTML/SVG/scripts. Open downloaded files only if you trust them.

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

The parser checks row/cell limits as it reads records, aborts on the first failure, and discards partial data. Preview truncation affects only the table; Jellybox shows exact preview/total counts and the number of shortened values. Headers, previews, options, and selected files stay in tab memory.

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

The result preview shows a bounded thumbnail of the **encoded output**. Full output bytes are available through a local download; originals are not modified. ImageBitmaps are closed and canvas backing stores released on success or failure. Worker termination releases pending work on cancel, changed selection / options, navigation, timeout, or unmount. Source-preview URLs belong to the current validated source; output-preview and download URLs belong to the current result. Each URL stays live while displayed and is revoked when its owner clears or the workspace unmounts. Filenames, image options, bytes, and results are never persisted.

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

Browser tools keep input, selected files, filenames, metadata, bytes, and results in tab/worker memory. They clear file selection and results when you change files or tools; changing the checksum algorithm clears the result. They do not put this data in routes, storage, server requests, logs, or application history. Their existing worker/download behavior does not use a server-processing fallback.

The three native PDF tools upload document bytes and bounded operation/page descriptors only after consent and an explicit action. They do not send client filenames or paths. The server temporarily holds private job files and in-memory state under the retention and cleanup rules above. Browser storage still contains only theme and favorite tool identifiers; native capabilities, inputs, and results do not enter it. Search terms stay in memory. There is no file cache, IndexedDB history, or service worker.

Copy writes the result to your clipboard only when you choose Copy. Download, PNG, and SVG actions create local result files only when you choose them. Text, QR, CSV, and ZIP download URLs expire after one second or clear earlier on result changes/navigation; image preview/download URLs live only with the current result. Your browser, OS clipboard, downloads, extensions, and a compromised host have their own behavior; Jellybox does not control those systems.

The production CSP uses **`connect-src 'self'` only for intentional same-origin API traffic**, replacing the static-only server's `connect-src 'none'`. Workers remain restricted to `worker-src 'self'`; other CSP restrictions stay tight, including same-origin scripts/styles/fonts, `object-src 'none'`, `form-action 'none'`, and `frame-ancestors 'none'`. `img-src 'self' blob:` permits local validated output thumbnails. Assets ship with the application; there are no external fonts, CDNs, analytics, or external processing APIs. Browser-tool processing still makes no API requests.

The browser bundle includes `qrcode` (MIT) for QR encoding, `yaml` (ISC) for parsing/serialization, `papaparse` (MIT) inside the CSV worker, `diff` 9.0.0 (BSD-3-Clause) inside the text worker, `fflate` 0.8.3 (MIT) inside the ZIP worker, and `image-size` (MIT) for metadata-only image dimensions. Jellybox validates EXIF orientation separately. All run locally. Image decoding/encoding uses browser APIs, not a bundled native codec; the QR preview uses inline generated geometry rather than a remote image or QR service.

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
- `src/components`: shared tool controls, text and file workspaces, result handling, and local copy/download actions.
- `src/App.tsx`: discovery, hash-fragment tool navigation, responsive shell, favorites, and theme.
- `shared`: DOM-free native PDF protocol and validation shared by client and server.
- `server`: same-origin static/API boundary, bounded job lifecycle, and qpdf adapter.
- `runtime`, `Dockerfile`, and `compose.yaml`: native notices, startup/health checks, pinned runtime, and loopback-only container controls.
- `nginx.conf`: retained static-only parity reference, unused by the runtime.

Run `npm test` for transformations, edge cases, and workspace/privacy regressions. `npm run build` performs strict frontend/server TypeScript checking and produces `dist` plus `build`.

### Workspace navigation lifecycle

App mounts one `WorkspaceNavigationProvider` and handles route/focus updates through its `onNavigate` callback. Workspaces and result owners call `useWorkspaceNavigation(onLeave?)`, which returns stable `isCurrent()` and `publishWhenCurrent(publish)` functions. The provider handles native document capture, hash/history transitions and page lifecycle events; consumers do not install document navigation listeners.

Capture closes `isCurrent()` before React can flush queued effects. The provider waits until click dispatch finishes before confirming the intent, because a later handler can still call `preventDefault()`. Modified/non-primary clicks, same-tool and skip links, downloads, external origins and non-self targets preserve the current workspace. Confirmed navigation invokes `onLeave` without awaiting it; callbacks must invalidate/abort synchronously, remain idempotent, and initiate any asynchronous cleanup separately. Unmount also invokes cleanup. Restoring a page from the back/forward cache permits new work after cancelling the old work.

Use `publishWhenCurrent(() => { /* check the original input/render revision, then publish */ })` for queued effects and async completions. It runs immediately for a current owner or waits for an undecided click. A cancelled click resumes the queued publication; confirmed leave/unmount discards it. It returns a cancellation function suitable as an effect cleanup. Keep the existing per-input/render revision checks inside the callback: a cancelled navigation must not revive results for inputs that changed in the meantime. Standalone workspace/result tests should wrap `WorkspaceNavigationProvider`.
