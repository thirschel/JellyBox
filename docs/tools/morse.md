# Morse code

Encode/decode International Morse `A-Z`, `0-9`, and the documented punctuation subset. Spaces separate letter codes; ` / ` separates words. Uppercase decoding and normalized ASCII whitespace lose original case/spacing.

## Usage, limits, and caveats

The International Morse subset covers **A-Z**, **0-9**, and these punctuation marks: `. , ? ' / ( ) : = + - " @`. No accented letters, substitutions, prosigns, audio, or timing. A literal slash encodes as `-..-.`; a standalone `/` in Morse input separates words.

Encode folds ASCII lowercase to uppercase, trims ASCII whitespace at the edges, and collapses internal whitespace runs to one word boundary. ASCII whitespace means space, tab, LF, VT, FF, and CR. Encoded letters use one ASCII space; words use ` / `. Decode accepts those ASCII whitespace characters between dot/dash codes and around the input, with a standalone `/` only between letter codes. Leading, trailing, consecutive, or attached slashes, unknown codes, Unicode dot/dash substitutes, and unsupported characters fail. Empty or ASCII-whitespace-only input returns empty text. Original case and spacing cannot be recovered.

Inclusive limits: **100,000 UTF-16 text input units** for encode, at most **699,999 encoded output units** (six symbols plus separators per character); **700,000 Morse input units including whitespace** for decode, and **100,000 decoded text units**. Oversized runs fail without truncation. The core loads on run; copy and UTF-8 `.txt` download include the complete plain-text result. Content stays in tab memory, outside storage, routes, logs, and network requests.

[All tools](README.md) · [Privacy and browser behavior](../privacy.md) · [Shared limits](../limits.md)
