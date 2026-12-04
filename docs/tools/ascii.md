# ASCII reference

Full 0-127 table or one decimal-code lookup, with decimal, hexadecimal, octal, binary, and safe character labels. Empty input shows all 128 entries.

## Usage, limits, and caveats

ASCII reference accepts at most **64 input UTF-16 code units**, including surrounding ASCII whitespace (`U+0009`-`U+000D` and `U+0020`). Empty or ASCII-whitespace-only input returns the fixed 128-row table; otherwise enter one to three decimal digits representing 0-127. Leading zeros are accepted; signs, other bases, fractions, and character input are not. Control characters appear as standard symbolic names, space as `SPACE`, and other printable characters as JSON string notation rather than executable markup or literal control bytes. ASCII codes occupy one UTF-8 byte each; this tool does not inspect arbitrary Unicode. Copy and `.txt` download include the complete result.

[All tools](README.md) · [Privacy and browser behavior](../privacy.md) · [Shared limits](../limits.md)
