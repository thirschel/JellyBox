# Privacy and browser behavior

Browser tools process inputs in tab/worker memory. They clear workspace file selection and results when you change files or tools; changing the checksum algorithm clears the result. Text inputs, search terms, options, and results are not saved. Browser tools do not put input data in routes, server requests, or logs, and do not use a server-processing fallback. Optional original file copies follow the Settings policy below.

The three native PDF tools upload document bytes and bounded operation/page descriptors only after consent and an explicit action. They do not send client filenames or paths. The server holds private job files and in-memory state under the [native PDF retention and cleanup rules](native-pdf.md). Native capabilities, inputs, and results never enter browser storage. Resetting local data does not delete server jobs. There is no service worker.

## Settings and saved files

Open **Settings** in the sidebar (`#settings`) for Appearance, Saved files, Agent access (MCP), Local data, Privacy, and About. Theme supports Light, Dark, and live System mode; new profiles and reset use System. Existing Light/Dark choices and favorite tool IDs remain compatible with `jellybox.preferences.v1` in local storage. The top-bar theme toggle selects an explicit Light/Dark override.

Choose **Recent** in the sidebar (`#recent`) to reopen tools you have visited, newest first. Opening a tool updates its single entry, including direct links and browser Back/Forward navigation. Jellybox keeps only tool IDs and last-opened timestamps in the same local preferences, across visits on this browser profile. Recent history contains no inputs, file names, or results. Relative last-used times update while the list is open; hover a time for the exact date. Reset Jellybox data clears the history.

[HTTP MCP](mcp.md) is off by default. When enabled, it accepts tool calls from local agent clients with the current connection key. It cannot access browser inputs or saved copies. The key stays in server memory and is shown in Settings; copying it to a client is explicit. Your client may send its MCP arguments and results to a model provider.

**Automatically keep file copies** is off by default. Opting in retains only newly opened originals from browser-local file, image, CSV, and ZIP tools, including file names, MIME hints, last-modified timestamps, and the originating tool. This tab must have loaded an enabled setting before selection; files opened while saving is off or its status is still loading are not saved retroactively. It never saves pasted text (including Smart Paste CSV), generated outputs, or native PDF selections. A file pasted into an eligible file intake is an original file input. Reopening from Settings restores one file to its originating workspace without running processing or creating another saved copy; multi-file ZIP selections are retained as individual files.

Copies are stored in IndexedDB, newest first, with a maximum of **10 files and 100 MiB total original bytes**. Existing **16 MiB per-file** limits still apply. The oldest copies are evicted atomically when either retention limit would be exceeded. Consent checks and file writes share transactions; changing the setting or clearing saved files invalidates pending writes from earlier selections, including across tabs. Switching tools or clearing a workspace does not delete retained copies.

Settings offers individual deletion, clear-all, and a confirmed reset of Jellybox preferences and copies. Disabling automatic saving requires confirmation and deletes retained copies. Clear-all leaves the opt-in unchanged. Reset restores System theme, clears favorites and recent tools, and disables saving; it touches only Jellybox-owned storage, never unrelated site keys or source files on disk. Preference reset remains available if file storage cannot be read, with incomplete deletion reported explicitly. Local usage reports estimated preference bytes (including recent tools) and exact saved original bytes, excluding database metadata/overhead.

Browser storage is not a backup or encrypted vault. Anyone with access to this browser profile may be able to read retained files, and browser cleanup or storage eviction can remove them. Data does not sync. Deletion is not secure erasure. Unavailable storage, quota failures, or failed deletion are reported explicitly; file processing remains available without successful saving.

Copy writes the result to your clipboard only when you choose Copy. Download, PNG, and SVG actions create local result files only when you choose them. Text, QR, CSV, and ZIP download URLs expire after one second or clear earlier on result changes/navigation; image preview/download URLs live only with the current result. Your browser, OS clipboard, downloads, extensions, and a compromised host have their own behavior; Jellybox does not control those systems.

The production CSP permits **`connect-src 'self'` for same-origin API traffic** and restricts workers to `worker-src 'self'`. It permits same-origin scripts/styles/fonts and sets `object-src 'none'`, `form-action 'none'`, and `frame-ancestors 'none'`. `img-src 'self' blob:` permits local validated output thumbnails. Assets ship with the application; there are no external fonts, CDNs, analytics, or external processing APIs. Browser tools make no processing API requests.

The browser bundle includes `qrcode` (MIT) for QR encoding, `yaml` (ISC) for parsing/serialization, `papaparse` (MIT) inside the CSV worker, `diff` 9.0.0 (BSD-3-Clause) inside the text worker, `fflate` 0.8.3 (MIT) inside the ZIP worker, `image-size` (MIT) for metadata-only image dimensions, `entities` 9.0.0 (BSD-2-Clause) for HTML entity encoding/decoding, and `punycode` 2.3.1 (MIT) for IDN hostname conversion. Jellybox validates EXIF orientation separately. All run locally. Image decoding/encoding uses browser APIs, not a bundled native codec; the QR preview uses inline generated geometry rather than a remote image or QR service.

Browser dependency notices ship at `/third-party-notices.txt`; their source is `public/third-party-notices.txt`.

[Documentation](README.md)
