# ZIP constraints and worker lifecycle

Use [ZIP creator](tools/zip-create.md) to build a flat archive or [ZIP extractor](tools/zip-extract.md) to download one entry. Their pages list operation-specific limits.

Paths must fit **1,024 UTF-8 bytes**, **255 bytes per component**, **16 components**, and **64 KiB combined names**. Total header/comment/extra metadata is bounded to **256 KiB**; each extra field area to **4,096 bytes** and 64 fields; entry/archive comments to **1,024 / 4,096 bytes**. Names must use strict flagged UTF-8 or unflagged ASCII. Jellybox rejects invalid encoding, legacy non-ASCII names, Unicode-name override fields, traversal, absolute/drive/backslash/control paths, Windows-reserved components/characters, trailing dots/spaces, duplicate or NFC/lowercase-colliding paths, and file/folder prefix collisions. It does not claim to sanitize or rename names.

## Extraction support

The extractor supports standard single-disk stored and DEFLATE entries. Encrypted, split/multidisk, ZIP64, unsupported flags/compression, symlink/special-file, self-extracting/prepended/trailing-data containers, conflicting local/directory metadata, overlapping ranges, and invalid descriptors fail with an error. Metadata inspection checks structure and declared budgets, **not content integrity**. Extraction requires exact actual size and CRC-32 for the selected entry; other entry contents remain unchecked. CRC-32 detects corruption, not authenticity.

For DEFLATE extraction, the worker requires native **`DecompressionStream('deflate-raw')`**. It supplies **1,024-byte compressed pulls through stream backpressure**, bounds retained output and chunk count, and cancels/discards partial output on budget failure. The native decoder rejects malformed/truncated streams, invalid stored-block complements, and trailing compressed junk. Unsupported browsers receive an actionable per-entry error; stored entries remain usable without this capability. Extraction uses no unbounded whole-archive unzip, codec Blob-worker helpers, main-thread processing, or upload fallback. It needs no COOP/COEP or CSP changes.

## Worker lifecycle and downloads

Each extraction action reparses the source in a fresh worker with the shared absolute **30-second deadline**. File/entry/page changes and same-tab tool navigation invalidate jobs, queued result effects, pending downloads, and owned object URLs. Opening another tool in a new tab or window (Ctrl/Cmd/Shift-click) keeps the current result. Entries and generated results stay in tab memory, outside storage, URLs, network requests, and logs. Original files and their names are retained only when [automatic file saving](privacy.md#settings-and-saved-files) is enabled. A selected entry downloads as **`application/octet-stream`** under its validated leaf name; nested paths do not create folders. Jellybox does not render extracted HTML/SVG/scripts. Open downloaded files only if you trust them.

There is no extract-all, server filesystem write, archive editing, password recovery, or other archive-format support. These are admission/output bounds, not a low-peak-memory guarantee: native decoder buffers, compressed/output bytes, Blob construction, and browser copies can coexist.

[Documentation](README.md)
