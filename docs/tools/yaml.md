# YAML / JSON

Converts JSON-compatible YAML 1.2 core data and JSON in either direction. Supports Unicode, multiline strings, scalar roots, and empty YAML as JSON null. Rejects anchors/aliases (including cycles), explicit/custom tags, duplicate or non-string/complex mapping keys, multiple documents, YAML 1.1 directives, and numbers that would lose supported precision.

## Usage, limits, and caveats

YAML/JSON conversion preserves data rather than source formatting, comments, escapes, or number spelling. It requires JSON-style decimal numbers, integer-valued numbers within +/-9,007,199,254,740,991, and decimals whose mathematical decimal value survives JavaScript number serialization. It rejects negative zero, nonfinite values, and precision loss in either direction; quote high-precision identifiers as strings. Empty JSON input is invalid. The separate JSON formatter still preserves large-number spelling, duplicate keys, and negative zero.

Input accepts **100,000 UTF-16 code units**, **40 nesting levels**, and **10,000 values and keys**. Complete output must fit **500,000 code units**. The browser uses the bundled `yaml` parser/serializer; output drops source comments and formatting.

[All tools](README.md) · [Privacy and browser behavior](../privacy.md) · [Shared limits](../limits.md)
