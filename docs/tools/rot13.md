# ROT13

Obfuscation, not encryption. One self-inverse operation rotates only ASCII `A-Z` / `a-z` by 13 places; preserves other well-formed Unicode, whitespace, and BOMs.

## Usage, limits, and caveats

ROT13 accepts **2,000,000 UTF-16 code units inclusive** and returns the same number without truncation or expansion. Empty text is valid; unpaired surrogates fail. Apply the same action twice to restore the original text. ROT13 does not secure secrets. Its core loads only when run; input and output stay in tab memory, outside storage, routes, logs, and network requests. Results remain inert plain text with explicit UTF-8 `.txt` copy/download; empty results keep the shared disabled exports.

[All tools](README.md) · [Privacy and browser behavior](../privacy.md) · [Shared limits](../limits.md)
