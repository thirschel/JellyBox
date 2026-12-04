# File checksum

SHA-256, SHA-384, SHA-512 as lowercase hexadecimal digests of the original file bytes, including binary, non-UTF-8, and empty files. Does not decode or re-encode text. Requires HTTPS or localhost and Web Crypto in the worker.

## Usage, limits, and caveats

Choose SHA-256, SHA-384, or SHA-512 and select one file up to **16 MiB**. Empty files work. The digest covers original bytes, with no text decoding or re-encoding.

Web Crypto needs a whole-file buffer; browser copies can increase peak memory. Checksums run in a dedicated worker with a **30-second deadline** and require `crypto.subtle.digest` in that worker. A matching unkeyed checksum does not authenticate the file sender.

[File intake and browser requirements](../browser-files.md)

[All tools](README.md) · [Privacy and browser behavior](../privacy.md) · [Shared limits](../limits.md)
