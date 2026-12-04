# UUID v4 / v7

1-1,000 values with cryptographic random bytes and RFC version/variant bits. Version 4 stays the default. RFC 9562 version 7 embeds a Unix millisecond timestamp and 74 random bits; no monotonicity guarantee.

## Usage, limits, and caveats

Choose v4 or v7 and generate **1-1,000 UUIDs**. The defaults are **v4 and quantity 5**. Each UUID has 36 lowercase ASCII characters; the largest complete plain-text export contains **36,999 code units including LF separators**. The v4 core accepts a count and an optional browser crypto API.

UUIDv7 follows RFC 9562 with a **48-bit Unix millisecond timestamp**, version 7 / RFC variant bits, and **74 cryptographically random bits** per UUID. Each batch captures `Date.now()` once; the core accepts only integer timestamps from **0 to 281,474,976,710,655 inclusive**. It does not impose monotonic ordering within a millisecond or compensate for a clock that moves backward. **UUIDv7 reveals creation time. UUIDs are not authentication tokens.** The v7 core loads only when selected and run; changing version/quantity invalidates pending and completed output. Navigation restores v4 and clears results; copy/download includes the complete batch without saving it.

[All tools](README.md) · [Privacy and browser behavior](../privacy.md) · [Shared limits](../limits.md)
