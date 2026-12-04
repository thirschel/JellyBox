# HMAC generator

Web Crypto HMAC-SHA-256, SHA-384, or SHA-512 over UTF-8 messages, with a separate masked key in UTF-8, hex, or standard Base64. Complete lowercase hex MACs; generation only, without signature/protocol verification.

## Usage, limits, and caveats

HMAC accepts **100,000 message UTF-16 code units and 100,000 UTF-8 bytes**, **8,192 raw key UTF-16 code units**, and **4,096 decoded key bytes**, inclusive. Empty messages work; empty keys and unpaired Unicode surrogates fail. The single-line UTF-8 key field preserves entered spaces and BOMs; use hex/Base64 for keys containing line breaks. Hex accepts either case as consecutive complete byte pairs, without prefixes or separators. Standard Base64 requires correct `=` padding, zero padding bits, and no whitespace; Base64URL is unsupported. Hex/Base64 keys can contain arbitrary binary bytes, including NUL and non-UTF-8 data.

The HMAC workspace starts with a blank key and SHA-256. **Use public example** loads the RFC 4231 message `what do ya want for nothing?` and fills only a blank key with the public UTF-8 key `Jefe`; it preserves entered keys and their encoding. Do not use public example keys for secrets. HMAC imports nonextractable, signing-only keys and requires HTTPS or localhost. Output has exactly 64, 96, or 128 hex characters for SHA-256, SHA-384, or SHA-512. The core loads only when run. Key/message/option edits invalidate pending and completed results; switching tools clears the key, message, and result. Keys stay in tab memory, outside exports, storage, routes, logs, and requests. Copy/download includes only the MAC.

[All tools](README.md) · [Privacy and browser behavior](../privacy.md) · [Shared limits](../limits.md)
