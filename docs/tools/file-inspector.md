# File inspector

Metadata, declared MIME, a signature hint, and a hexadecimal/printable-ASCII view of at most the first 256 bytes. Recognizes PNG, JPEG, GIF87a/GIF89a, PDF, ZIP, gzip, WebP, and WAV headers. Reports other or truncated signatures as unknown. A matching signature does not establish a valid complete format or distinguish ZIP-based formats. No decompression or complex format decoding.

## Usage, limits, and caveats

Open, drop, or paste one file up to **16 MiB**, including an empty file. The inspector reads at most **256 bytes** and exports a report up to **8,192 UTF-16 code units**. A signature hint cannot establish a valid full file or distinguish ZIP-based formats.

The inspector runs in a dedicated worker with a **30-second deadline**. It needs no Web Crypto. It neither decompresses files nor decodes complex formats.

[File intake and browser requirements](../browser-files.md)

[All tools](README.md) · [Privacy and browser behavior](../privacy.md) · [Shared limits](../limits.md)
