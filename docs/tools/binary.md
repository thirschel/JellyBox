# UTF-8 binary

Encode Unicode text as eight binary digits per UTF-8 byte, separated by ASCII spaces; decode adjacent or ASCII-whitespace-separated complete bytes as strict UTF-8. Preserves a leading BOM and accepts empty text.

## Usage, limits, and caveats

Encode converts text to UTF-8 and writes **eight binary digits per byte**, separated by one ASCII space (`U+0020`). For example, `A` becomes `01000001`; non-ASCII characters can occupy several bytes. Decode accepts adjacent eight-bit groups or ASCII whitespace at the edges and between complete groups. ASCII whitespace means space, tab, LF, VT, FF, and CR (`U+0020` and `U+0009`-`U+000D`). Whitespace inside a byte, `0b` prefixes, other separators, and non-binary digits fail.

The inclusive limits are **100,000 raw/decoded text UTF-16 code units**, **100,000 UTF-8 bytes**, and **1,000,000 binary input code units including whitespace**. The byte limit bounds encoded output to **899,999 digits and spaces**. Oversized runs fail without truncation. Encoding rejects unpaired surrogates; decoding rejects malformed UTF-8 rather than inserting replacement characters. Both directions preserve a leading BOM and accept empty input; whitespace-only binary decodes to empty text. Results use plain-text copy/download and stay in tab memory until you export them. Empty results retain the shared disabled Copy/Download behavior.

[All tools](README.md) · [Privacy and browser behavior](../privacy.md) · [Shared limits](../limits.md)
