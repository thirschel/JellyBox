# UTF-8 octal

Encode Unicode text as three octal digits per UTF-8 byte separated by ASCII spaces; decode ASCII-whitespace-separated three-digit tokens from `000` to `377` as strict UTF-8. Preserves a leading BOM and accepts empty text.

## Usage, limits, and caveats

Encode writes **exactly three octal digits per UTF-8 byte**, separated by one ASCII space (`U+0020`). For example, `A` becomes `101`, a space becomes `040`, and NUL becomes `000`. Decode requires three octal digits per token, values **`000`-`377` inclusive**, and at least one ASCII space, tab, LF, VT, FF, or CR between tokens (`U+0020` and `U+0009`-`U+000D`). Leading/trailing ASCII whitespace is allowed. Adjacent tokens such as `101102`, shorter or longer tokens, `0o` prefixes, signs, digits 8/9, and other separators fail.

The inclusive limits are **100,000 raw/decoded text UTF-16 code units**, **100,000 UTF-8 bytes**, and **1,000,000 octal input code units including whitespace**. Complete encoded output fits **399,999 digits and spaces**; oversized runs fail without truncation. Encoding rejects unpaired surrogates, and decoding rejects malformed UTF-8. Both directions preserve a leading BOM. Empty or whitespace-only octal decodes to empty text with the shared disabled exports; nonempty results use plain-text copy/download.

[All tools](README.md) · [Privacy and browser behavior](../privacy.md) · [Shared limits](../limits.md)
