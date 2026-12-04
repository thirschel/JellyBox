# Regex literal escape

Escape text as an ECMAScript literal pattern fragment using local `RegExp.escape` semantics, including leading ASCII alphanumerics, punctuation, delimiters, controls, and Unicode whitespace. No regex compilation or execution.

## Usage, limits, and caveats

The local implementation follows [`RegExp.escape`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/RegExp/escape) semantics and works without the native browser method. It hex-escapes a leading ASCII letter/digit so interpolation cannot extend a preceding regex escape. It backslash-escapes regex syntax and `/`, hex-escapes other ASCII punctuators and spaces, uses `\t`, `\n`, `\v`, `\f`, and `\r`, and Unicode-escapes other ECMAScript whitespace and line terminators. Other Unicode keeps its spelling. Lone surrogate units become ASCII `\uXXXX` sequences, as in `RegExp.escape`, rather than passing invalid Unicode to UTF-8 export; valid surrogate pairs remain intact.

Use the output as a standalone ECMAScript literal pattern or a literal fragment next to valid regex syntax. The tool adds no `/` delimiters or flags, does not compile or evaluate the pattern, and does not escape JavaScript string literals, replacement text, or other regex dialects. Choose flags in the consuming code; flags such as `i` can change matching behavior. Inserting a multi-character fragment into a character class changes its meaning. Empty input is valid and keeps Copy/Download disabled.

The inclusive limits are **100,000 UTF-16 input code units** and **500,000 complete output code units**. Expansion above the output budget fails without truncation. Copy and UTF-8 `.txt` download preserve the complete pattern text. Input and output remain plain text in tab memory, outside routes, requests, storage, and logs.

[All tools](README.md) · [Privacy and browser behavior](../privacy.md) · [Shared limits](../limits.md)
