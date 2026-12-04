# Text counts

Whitespace-separated words, Unicode code points, UTF-8 bytes, and CR/LF/CRLF-delimited lines. Empty text has zero lines; a final line break adds an empty line. Code points are not visual graphemes.

## Usage, limits, and caveats

Input accepts **2,000,000 UTF-16 code units**. Words follow JavaScript `\S+` whitespace boundaries. The character count measures code points, so combining marks and joined emoji can count as several characters. Unpaired Unicode surrogates fail.

The report contains words, characters, bytes, and lines. Use [Unicode code-point inspector](code-points.md) to inspect individual characters.

[All tools](README.md) · [Privacy and browser behavior](../privacy.md) · [Shared limits](../limits.md)
