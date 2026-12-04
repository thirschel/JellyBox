# Number base converter

Exact signed integer conversion between explicit source and target bases 2-36 using BigInt. Accepts case-insensitive digits; outputs lowercase digits without prefixes, a plus sign, or redundant leading zeros. Normalizes negative zero to `0`.

## Usage, limits, and caveats

For number base conversion, choose both bases; Jellybox does not infer them. Enter one integer with an optional single leading `+` or `-`. Surrounding ASCII whitespace (`U+0009`-`U+000D` and `U+0020`) is trimmed; internal whitespace, fractions, and digit separators are invalid. A leading `0x`, `0b`, or `0o` after the optional sign is rejected case-insensitively, even when those letters would be valid digits in the chosen source base. All integer arithmetic uses BigInt, including values above `Number.MAX_SAFE_INTEGER`.

Number base conversion accepts at most **4,096 digits** (including leading zeros, excluding the sign) and **8,192 total input UTF-16 code units**, including surrounding whitespace and the sign. Complete output must fit **16,384 code units**, including a minus sign. Jellybox checks the expanded output budget before formatting and returns an error rather than a partial or rounded result.

[All tools](README.md) · [Privacy and browser behavior](../privacy.md) · [Shared limits](../limits.md)
