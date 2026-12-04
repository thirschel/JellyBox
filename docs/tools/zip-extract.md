# ZIP extractor

Inspects bounded directory/container metadata, then extracts/downloads one selected regular entry after exact size and CRC-32 checks. Lists safe nested paths; downloads only a validated leaf name as application/octet-stream, with no preview.

## Usage, limits, and caveats

The **ZIP extractor** preflights bounded directory and local-header metadata without inflating contents. It accepts one ZIP up to **16 MiB**, at most **200 entries including directories**, and **64 MiB aggregate declared uncompressed bytes**. It lists at most **100 entries per page**, with exact counts; page navigation re-inspects the archive so all admitted entries remain selectable. A larger declared individual entry may be listed, but only one explicitly selected regular file of at most **16 MiB declared and actual bytes** can be extracted/downloaded.

Only standard single-disk stored and DEFLATE entries are supported. Encrypted, split/multidisk, ZIP64, unsupported flags/compression, symlink/special-file, self-extracting/prepended/trailing-data containers, conflicting local/directory metadata, overlapping ranges, and invalid descriptors fail explicitly. Metadata inspection checks structure and declared budgets, **not content integrity**. Extraction requires exact actual size and CRC-32 for the selected entry; other entry contents remain unchecked. CRC-32 detects corruption, not authenticity.

For DEFLATE, the worker requires native **`DecompressionStream('deflate-raw')`**. It supplies **1,024-byte compressed pulls through stream backpressure**, bounds retained output and chunk count, and cancels/discards partial output on budget failure. The native decoder rejects malformed/truncated streams, invalid stored-block complements, and trailing compressed junk. Unsupported browsers receive an actionable per-entry error; stored entries remain usable without this capability. No unbounded whole-archive unzip, codec Blob-worker helpers, main-thread processing, upload fallback, COOP/COEP, or CSP changes are required.

[ZIP format, path restrictions, and worker lifecycle](../zip-format.md)

[All tools](README.md) · [Privacy and browser behavior](../privacy.md) · [Shared limits](../limits.md)
