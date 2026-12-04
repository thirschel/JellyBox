# JSON string escapes

Encode text as a complete quoted JSON string literal, or decode a string root to text. Preserves Unicode, BOM inside the string, and line breaks; rejects non-string roots, malformed JSON, and unpaired surrogates.

## Usage, limits, and caveats

**Encode** uses `JSON.stringify` to produce one complete, double-quoted JSON string literal. **Decode** uses `JSON.parse` and requires a string root; objects, arrays, numbers, booleans, null, empty JSON, and malformed escapes fail. Empty text encodes to `""`, and `""` decodes to empty text. JSON whitespace around the literal is allowed; a BOM belongs inside the string. This tool does not format arbitrary JSON documents.

The inclusive limits are **100,000 UTF-16 code units for raw/decoded text** and **500,000 for quoted JSON input/output**, including quotes, escapes, and surrounding JSON whitespace on decode. Exceeding either limit fails without truncation. Both directions reject unpaired Unicode surrogates, including escaped surrogates after decoding, to prevent replacement characters in UTF-8 exports. Encoding downloads a `.json` string literal; decoding downloads nonempty text as `.txt`. Empty decoded text uses the shared empty-result state with Copy/Download disabled.

[All tools](README.md) · [Privacy and browser behavior](../privacy.md) · [Shared limits](../limits.md)
