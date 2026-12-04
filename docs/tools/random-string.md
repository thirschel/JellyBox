# Random strings

URL-safe NanoID-style preset with 64 symbols and default length 21, or a custom alphabet of 2-256 unique Unicode code points. Cryptographic, unbiased sampling; no uniqueness guarantee. Separate from password generation and its group-inclusion rules.

## Usage, limits, and caveats

Random strings use `ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-` for the URL-safe preset, with **21 symbols and one string by default**. You can choose **1-1,024 symbols per string** and **1-100 strings**, subject to **65,535 complete output UTF-16 code units including LF separators**, inclusive. Jellybox reserves that budget before requesting randomness, using two code units per symbol if any alphabet symbol needs a surrogate pair. A request can exceed this conservative budget even when one possible result would fit. Custom alphabets accept at most **512 raw UTF-16 code units** and **2-256 unique Unicode code points**; malformed Unicode and duplicate code points fail without normalization or silent deduplication.

Length counts code points, not visual graphemes. Combining marks, BOMs, whitespace, and line breaks can be alphabet symbols; a custom newline symbol adds line breaks inside a generated string as well as the LF separators between strings. Jellybox reuses its cryptographic 32-bit rejection sampler and fails if `crypto.getRandomValues` is unavailable or unusable. Strings may repeat; Jellybox promises neither uniqueness nor a secrecy/strength rating. The core loads only when run. Alphabet/options/results stay in tab memory until explicit plain-text copy/download; option edits invalidate pending/completed results, and navigation clears them.

[All tools](README.md) · [Privacy and browser behavior](../privacy.md) · [Shared limits](../limits.md)
