# Unicode code-point inspector

Inspect each Unicode code point as a readable JSON entry with its character, `U+` notation, UTF-8 decimal bytes/hex, and UTF-16 unit hex. Shows code-point counts and indices separately from UTF-16 code units.

## Usage, limits, and caveats

The inspector iterates Unicode code points in their original order without normalization or grapheme grouping. Combining characters, variation selectors, and joiners each get an entry. Each JSON array entry includes `character`, uppercase `codePoint` notation with at least four hex digits, decimal `utf8Bytes`, space-separated lowercase `utf8Hex`, and a `utf16CodeUnitsHex` array of lowercase four-digit units. `codePointIndex` and `utf16CodeUnitIndex` are zero-based and count their named units. Counts above the result distinguish code points, UTF-16 code units, and UTF-8 bytes. No character-name or category dataset is included.

The inclusive limits are **2,048 code points**, **4,096 UTF-16 input code units**, and **500,000 UTF-16 code units for the complete JSON output**. JSON expansion can reach the output limit before the code-point limit; any excess fails without a partial array. Unpaired surrogates fail before UTF-8 encoding. Empty text produces downloadable `[]` with zero counts. Copy and `.json` download include the complete array. Input and output remain plain text in tab memory, outside routes, requests, storage, and logs.

[All tools](README.md) · [Privacy and browser behavior](../privacy.md) · [Shared limits](../limits.md)
