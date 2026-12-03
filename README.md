# Jellybox

Fourteen browser-only workspaces in a small React/TypeScript application. Jellybox serves its own assets from one container and one origin. It has no upload endpoint, native processing engine, accounts, database, or telemetry.

## Run locally

Use Node.js 22.12+ or 24+. Node.js 24 LTS matches the container build.

```powershell
npm ci
npm run dev -- --host 127.0.0.1
```

Open the localhost URL that Vite prints. For a production build:

```powershell
npm test
npm run build
npm run preview -- --host 127.0.0.1
```

## Run in Docker

Run these commands from this directory. The runtime serves static files on port 8080 as UID/GID 101, with no application backend.

```powershell
docker build -t jellybox:local .
docker run --name jellybox --detach --read-only --tmpfs /tmp:rw,noexec,nosuid,size=32m --cap-drop=ALL --security-opt no-new-privileges -p 127.0.0.1:8080:8080 jellybox:local
curl.exe --fail http://localhost:8080/healthz
```

This example publishes only to the local machine. Open `http://localhost:8080`. `GET /healthz` returns `ok`; other routes serve static assets only. Tools use URL fragments such as `/#json`, so unknown paths and `/api/*` return 404 rather than a pretend API response. The Docker health check probes `/healthz`.

To stop and remove only this named container:

```powershell
docker stop jellybox
docker rm jellybox
```

Use HTTPS through your own reverse proxy for home-LAN access. Browsers usually withhold Web Crypto hashing and clipboard access on plain HTTP LAN addresses. `localhost` counts as a secure context in current browsers. UUID and password generation require `crypto.getRandomValues`; Jellybox reports missing browser capabilities instead of using a weaker random source. The container does not create certificates or change host settings.

## Workspaces and boundaries

| Workspace | Supported behavior |
| --- | --- |
| JSON | Format with 2 spaces, 4 spaces, or tabs; minify; validate syntax. Preserves number spelling, string escapes, and duplicate keys instead of parsing and reserializing values. |
| Base64 | Standard padded Base64 for UTF-8 text. Decoding ignores ASCII spaces, tabs, CR, and LF; rejects noncanonical padding, invalid UTF-8, and the URL-safe alphabet. Preserves a leading Unicode BOM. |
| URL components | `encodeURIComponent` / `decodeURIComponent` semantics. Encodes one component, not a whole URL. Does not interpret `+` as a space. |
| Text counts | Whitespace-separated words, Unicode code points, UTF-8 bytes, and CR/LF/CRLF-delimited lines. Empty text has zero lines; a final line break adds an empty line. Code points are not visual graphemes. |
| Case conversion | Lowercase, uppercase, title case, camelCase, snake_case, and kebab-case. Identifier modes split punctuation, acronym boundaries, and camel-case boundaries. Case conversion uses JavaScript's locale-independent Unicode rules. |
| Text cleanup | Explicit trim, space/tab collapse, blank-line removal, case-sensitive deduplication, and sorting options. Applies that order; normalizes line endings to LF. Sorts by Unicode UTF-16 code-unit order, not locale collation. |
| UUID v4 | 1-1,000 values with cryptographic random bytes and RFC version/variant bits. |
| Passwords | 1-100 passwords, each 1-1,024 characters. Choose lowercase, uppercase, digits, and symbols. Includes each selected group. Uses unbiased random indices and rejection sampling of whole candidates; no `Math.random`. |
| Text hashing | SHA-256, SHA-384, SHA-512 only, as lowercase hexadecimal digests of UTF-8 input. Empty text is valid. Not encryption, HMAC, file hashing, or password hashing. |
| Timestamps | Explicit seconds, milliseconds, or ISO input. Seconds allow up to 3 decimal places; milliseconds must be integers. ISO input requires `T`, seconds, and `Z` or a numeric `+HH:mm` / `-HH:mm` offset. Fractions allow 1-3 digits. Rejects invalid calendar dates, leap seconds, 24:00, missing timezones, and out-of-range dates. Supports four-digit and signed six-digit ISO years and the JavaScript Date range of +/-8,640,000,000,000,000 milliseconds. |
| QR generator | Text or URL payloads up to 2,000 UTF-8 bytes, with medium error correction. Inline black/white SVG preview and local 256, 512, or 1,024 pixel PNG/SVG downloads. Keeps the complete payload or reports an error. PNG export requires canvas support and checks the returned MIME type. URLs remain data; Jellybox does not open them. |
| Unit converter | Length, mass, temperature, time, speed, and digital storage. Labels decimal KB/MB/GB/TB versus binary KiB/MiB/GiB/TiB. Accepts finite decimal/scientific-notation values, including zero and negatives; rejects invalid units, overflow, and underflow to zero. Applies no physical-range checks. |
| JWT decoder | Inspects three-segment compact JWS headers and claims as UTF-8 JSON objects. Labels decoded and downloaded content unverified. Preserves JSON number spelling and string escapes. Rejects JWE, malformed/noncanonical Base64URL, duplicate keys, invalid UTF-8/BOM, detached payloads, and unencoded payloads. Performs no signature, issuer, audience, expiration, or authorization checks. |
| YAML / JSON | Converts JSON-compatible YAML 1.2 core data and JSON in either direction. Supports Unicode, multiline strings, scalar roots, and empty YAML as JSON null. Rejects anchors/aliases (including cycles), explicit/custom tags, duplicate or non-string/complex mapping keys, multiple documents, YAML 1.1 directives, and numbers that would lose supported precision. |

The password symbol group is `!@#$%^&*()-_=+[]{};:,.?/`. Jellybox includes only the groups you select; generated passwords have no external strength rating.

Most workspaces accept up to 2,000,000 UTF-16 code units per run. JSON formatting also limits expanded output to 8,000,000 code units. QR uses the byte limit above; JWT accepts up to 65,536 code units and 64 container levels. YAML/JSON conversion accepts up to 100,000 code units, 40 nesting levels, 10,000 values and keys, and 500,000 output code units. Jellybox performs these small transformations on the browser main thread; it does not promise streaming or large-file processing. Heavy PDF, Office, image, audio, and video workflows remain outside this slice.

Unit conversion uses JavaScript binary64 arithmetic and rounds display to 12 significant digits. Treat the results as approximations rather than arbitrary-precision measurements; subnormal values have reduced precision. Time units represent fixed durations: a day is 24 hours and a week is seven days.

YAML/JSON conversion preserves data rather than source formatting, comments, escapes, or number spelling. It requires JSON-style decimal numbers, integer-valued numbers within +/-9,007,199,254,740,991, and decimals whose mathematical decimal value survives JavaScript number serialization. It rejects negative zero, nonfinite values, and precision loss in either direction; quote high-precision identifiers as strings. Empty JSON input is invalid. The separate JSON formatter still preserves large-number spelling, duplicate keys, and negative zero.

## Privacy and browser behavior

Jellybox keeps input and results in React memory. It clears them when you change tools and does not put them in routes, storage, server requests, or application history. Browser storage contains only theme and favorite tool identifiers. Search terms also stay in memory.

Copy writes the result to your clipboard only when you choose Copy. Download creates a local file only when you choose Download. Your browser, OS clipboard, downloads, extensions, and a compromised host have their own behavior; Jellybox does not control those systems.

The production server blocks application network connections through `connect-src 'none'` and loads scripts, styles, fonts, and images only from its own origin. All assets ship with the application; there are no external fonts, CDNs, analytics, or content APIs. No future jobs API is necessary for these tools.

The browser bundle includes `qrcode` (MIT) for encoding and `yaml` (ISC) for parsing/serialization. Both run locally; the QR preview uses inline generated geometry rather than a remote image or QR service.

## Structure

- `src/tools`: pure transformations, cryptographic wrappers, tool catalog, settings, and focused tests.
- `src/components`: shared tool controls, editors, result handling, and local copy/download actions.
- `src/App.tsx`: discovery, hash-fragment tool navigation, responsive shell, favorites, and theme.
- `nginx.conf` and `Dockerfile`: static-only production boundary and health check.

Run `npm test` for transformations, edge cases, and workspace/privacy regressions. `npm run build` performs strict TypeScript checking and produces `dist`.
