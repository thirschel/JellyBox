# Punycode / IDN inspector

Inspect a hostname as browser WHATWG/IDNA ASCII and verified Unicode A-label decoding, with per-label JSON and normalization/confusable warnings. No DNS, ownership/registration check, or safety verdict.

## Usage, limits, and caveats

Enter a **hostname**, not a full URL or a raw Punycode payload. The browser's `URL` constructor supplies WHATWG/IDNA ASCII normalization; the local `punycode` codec decodes `xn--` labels. Each decoded label must contain non-ASCII text, re-encode to the same canonical A-label, and round-trip through the browser's hostname normalization. The complete Unicode hostname must round-trip too. Malformed, disallowed, or noncanonical A-labels fail.

Single-label DNS names and one optional trailing root dot are supported; the output retains that dot. U+3002, U+FF0E, and U+FF61 dot separators follow browser mapping. ASCII labels must contain **1-63 characters**, with letters/digits and interior hyphens only; underscores, wildcards, and edge hyphens fail. The complete ASCII hostname must fit **253 characters excluding the root dot** (254 with it). Input accepts **1,024 UTF-16 code units inclusive**, and complete JSON accepts **50,000 output units**. No truncation. URLs, credentials, ports, paths, query/fragment delimiters, percent escapes, whitespace, Unicode control/format characters, and IP addresses (including browser-normalized shortened/numeric/hex/octal IPv4) fail.

Browser normalization can lowercase, compose Unicode, map compatibility forms and dot separators, or remove some characters. Unicode tables can differ between browsers. Compare the original input with both outputs. **Unicode display is not a safety verdict**: visually confusable names can remain. Jellybox performs no confusable detection, DNS/network lookup, ownership, registration, or reachability check. Results stay inert JSON; copy/download include that full JSON. Content stays in tab memory, outside storage, routes, logs, and requests.

The inspector uses **punycode 2.3.1 (MIT)** and **@types/punycode 2.1.4 (MIT)** for development. The browser loads the codec with this tool; no service or usage fee applies.

[All tools](README.md) · [Privacy and browser behavior](../privacy.md) · [Shared limits](../limits.md)
