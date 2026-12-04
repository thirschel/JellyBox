# Base64

Choose standard padded Base64 (`+` / `/`) or unpadded RFC4648 Base64URL (`-` / `_`) for UTF-8 text. Decode the chosen alphabet with canonical padding bits; preserve a leading Unicode BOM.

## Usage, limits, and caveats

Base64 defaults to the standard alphabet with required correct `=` padding. Base64URL encoding omits padding; URL decoding accepts canonical unpadded text or the correct padded form. Both decoders ignore only ASCII space, tab, CR, and LF, and reject the other alphabet, mixed alphabets, impossible lengths (including an unpadded length with remainder 1 modulo 4), misplaced/excess padding, nonzero trailing padding bits, and invalid UTF-8. Both encoders reject unpaired Unicode surrogates. Empty text and whitespace-only encoded input decode to empty text; decoded BOMs and Unicode spelling stay intact. The separate JWT decoder retains its stricter unpadded, whitespace-free, BOM-free contract.

Both Base64 variants accept up to **2,000,000 input UTF-16 code units**, including ignored decoding whitespace. Complete encoded output fits **8,000,000 code units**; decoded output fits **1,500,000 code units**. Oversized input fails without truncation. Tool content stays in tab memory until explicit copy/download, outside storage, routes, logs, and network requests.

[All tools](README.md) · [Privacy and browser behavior](../privacy.md) · [Shared limits](../limits.md)
