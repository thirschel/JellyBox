# Privacy and browser behavior

Browser tools keep input, selected files, filenames, metadata, bytes, and results in tab/worker memory. They clear file selection and results when you change files or tools; changing the checksum algorithm clears the result. They do not put this data in routes, storage, server requests, logs, or application history. They offer no server-processing fallback.

The three native PDF tools upload document bytes and bounded operation/page descriptors only after consent and an explicit action. They do not send client filenames or paths. The server holds private job files and in-memory state under the [native PDF retention and cleanup rules](native-pdf.md). Browser storage contains only theme and favorite tool identifiers; native capabilities, inputs, and results do not enter it. Search terms stay in memory. There is no file cache, IndexedDB history, or service worker.

Copy writes the result to your clipboard only when you choose Copy. Download, PNG, and SVG actions create local result files only when you choose them. Text, QR, CSV, and ZIP download URLs expire after one second or clear earlier on result changes/navigation; image preview/download URLs live only with the current result. Your browser, OS clipboard, downloads, extensions, and a compromised host have their own behavior; Jellybox does not control those systems.

The production CSP permits **`connect-src 'self'` for same-origin API traffic** and restricts workers to `worker-src 'self'`. It permits same-origin scripts/styles/fonts and sets `object-src 'none'`, `form-action 'none'`, and `frame-ancestors 'none'`. `img-src 'self' blob:` permits local validated output thumbnails. Assets ship with the application; there are no external fonts, CDNs, analytics, or external processing APIs. Browser tools make no processing API requests.

The browser bundle includes `qrcode` (MIT) for QR encoding, `yaml` (ISC) for parsing/serialization, `papaparse` (MIT) inside the CSV worker, `diff` 9.0.0 (BSD-3-Clause) inside the text worker, `fflate` 0.8.3 (MIT) inside the ZIP worker, `image-size` (MIT) for metadata-only image dimensions, `entities` 9.0.0 (BSD-2-Clause) for HTML entity encoding/decoding, and `punycode` 2.3.1 (MIT) for IDN hostname conversion. Jellybox validates EXIF orientation separately. All run locally. Image decoding/encoding uses browser APIs, not a bundled native codec; the QR preview uses inline generated geometry rather than a remote image or QR service.

Browser dependency notices ship at `/third-party-notices.txt`; their source is `public/third-party-notices.txt`.

[Documentation](README.md)
