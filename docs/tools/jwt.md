# JWT decoder

Inspects three-segment compact JWS headers and claims as UTF-8 JSON objects. Labels decoded and downloaded content unverified. Preserves JSON number spelling and string escapes. Rejects JWE, malformed/noncanonical Base64URL, duplicate keys, invalid UTF-8/BOM, detached payloads, and unencoded payloads. Performs no signature, issuer, audience, expiration, or authorization checks.

## Usage, limits, and caveats

Input accepts **65,536 UTF-16 code units** and **64 container levels**. Treat the header and claims as attacker-controlled data. Decoding a token establishes no trust; verify signatures and required claims in the application that authorizes access.

[All tools](README.md) · [Privacy and browser behavior](../privacy.md) · [Shared limits](../limits.md)
