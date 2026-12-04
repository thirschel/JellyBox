# UTF-8 decimal

Encode Unicode text as individual decimal UTF-8 byte values separated by ASCII spaces; decode ASCII-whitespace-separated decimal integers from 0 to 255 as strict UTF-8. Preserves a leading BOM and accepts empty text.

## Usage, limits, and caveats

Encode writes each UTF-8 byte as an unpadded decimal integer, with one ASCII space (`U+0020`) between bytes. For example, `A` becomes `65` and `e` plus a combining acute accent becomes `101 204 129`. Decode requires decimal digit tokens separated by at least one ASCII space, tab, LF, VT, FF, or CR (`U+0020` and `U+0009`-`U+000D`); these characters can also surround the input. Leading zeros remain decimal (`065` means 65). The decoder does not split adjacent digits into separate bytes. Signs, fractions, exponent notation, prefixes, other separators, and values above 255 fail.

The inclusive limits are **100,000 raw/decoded text UTF-16 code units**, **100,000 UTF-8 bytes**, and **1,000,000 decimal input code units including whitespace and leading zeros**. Complete encoded output fits **399,999 digits and spaces**; oversized runs fail without truncation. Encoding rejects unpaired surrogates, and decoding requires valid UTF-8 even when individual byte values fit 0-255. Both directions preserve a leading BOM. Empty or whitespace-only decimal decodes to empty text with the shared disabled exports; nonempty results use plain-text copy/download.

[All tools](README.md) · [Privacy and browser behavior](../privacy.md) · [Shared limits](../limits.md)
