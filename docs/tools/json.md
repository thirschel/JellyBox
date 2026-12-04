# JSON

Format with 2 spaces, 4 spaces, or tabs; minify; validate syntax. Preserves number spelling, string escapes, and duplicate keys instead of parsing and reserializing values.

## Usage, limits, and caveats

Choose Format (2 spaces, 4 spaces, or tabs), Minify, or Validate. Enter a JSON value, object, or array; empty input fails. Validate returns the original text. The formatter checks syntax with `JSON.parse`, then formats lexical tokens instead of serializing JavaScript values.

Input accepts **2,000,000 UTF-16 code units**. Formatting allows **8,000,000 output code units** and rejects larger output without truncation. Use [JSON key sorter](json-sort.md) to sort keys, [JSON semantic diff](json-diff.md) to compare values, or [JSONPath Tester](json-path.md) for a bounded child-selector query subset.

[All tools](README.md) · [Privacy and browser behavior](../privacy.md) · [Shared limits](../limits.md)
