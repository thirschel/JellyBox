# UTF-8 hex

Encode Unicode text as lowercase hexadecimal UTF-8 bytes without separators; decode either hex case as strict UTF-8. Preserves a leading BOM and accepts empty text.

## Usage, limits, and caveats

UTF-8 hex encoding accepts at most **1,000,000 UTF-8 bytes** and returns at most **2,000,000 lowercase hex digits**. Decoding accepts at most **2,000,000 UTF-16 code units including whitespace** and returns at most **1,000,000 UTF-16 code units** (at most 1,000,000 decoded bytes). These inclusive limits reject oversized runs without truncation.

Hex decoding accepts ASCII space, tab, LF, VT, FF, and CR at the edges or between complete byte pairs; adjacent pairs need no separator. Empty or whitespace-only hex decodes to empty text. Odd digits, whitespace inside a byte, `0x` / `\x` prefixes, other separators, and non-hex characters produce errors. Encoding rejects unpaired surrogates; decoding rejects invalid UTF-8 instead of substituting replacement characters. No binary-file conversion.

[All tools](README.md) · [Privacy and browser behavior](../privacy.md) · [Shared limits](../limits.md)
