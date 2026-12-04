# Text hashing

SHA-256, SHA-384, SHA-512 only, as lowercase hexadecimal digests of UTF-8 input. Empty text is valid. Not encryption, HMAC, file hashing, or password hashing.

## Usage, limits, and caveats

Choose SHA-256 (default), SHA-384, or SHA-512. Input accepts **2,000,000 UTF-16 code units**. Jellybox rejects unpaired surrogates before UTF-8 encoding and requires Web Crypto in a secure context (HTTPS or localhost).

The digest has 64, 96, or 128 hex characters. Use [File checksum](file-checksum.md) for original file bytes or [HMAC](hmac.md) for a keyed MAC. Use a password-hashing scheme outside Jellybox to store passwords.

[All tools](README.md) · [Privacy and browser behavior](../privacy.md) · [Shared limits](../limits.md)
