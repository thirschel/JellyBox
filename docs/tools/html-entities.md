# HTML entities

Encode ampersands, angle brackets, and both quotes; decode HTML5 named and numeric character references in text context. One pass, plain-text results and UTF-8 `.txt` downloads. Does not parse or render markup.

## Usage, limits, and caveats

Encoding replaces `&`, `<`, `>`, `"`, and `'` with `&amp;`, `&lt;`, `&gt;`, `&quot;`, and `&#39;`. It also escapes existing references, so `&amp;` becomes `&amp;amp;`; other Unicode stays unchanged. Empty text is valid in both directions. Both operations accept up to **2,000,000 UTF-16 input code units inclusive**. Encoding checks the complete expanded size before replacement and rejects output above **8,000,000 code units**, without truncation. Decoding cannot expand beyond the input length.

The pinned **entities 9.0.0 (BSD-2-Clause)** character-reference parser supplies the complete HTML5 named table. Decoding uses HTML5 **text-context** rules across the entire input, including markup-shaped strings; it does not apply attribute-context rules or strict XML decoding. Names are case-sensitive. Legacy names can omit semicolons (`&copy` becomes U+00A9); longest matching legacy prefixes also count (`&notit;` becomes U+00AC followed by `it;`). Other unknown or unterminated names stay unchanged. Decimal and hexadecimal numeric references can omit semicolons and consume only valid digits; digitless references such as `&#x;` stay text.

Numeric NUL, surrogate values, and values above U+10FFFF become U+FFFD. HTML5 Windows-1252 replacements apply to designated C1 values, such as `&#128;` becoming U+20AC; other controls and noncharacters remain their referenced code points. Literal unpaired UTF-16 input surrogates fail with an error; decoded output must also contain valid Unicode for UTF-8 export. Decoding runs once, so `&amp;lt;` becomes `&lt;`, not `<`.

Jellybox keeps literal and decoded markup in the result textarea and exports it as `text/plain`. It does not parse a DOM, execute scripts, or fetch referenced resources. Input and output stay in tab memory until you choose Copy or Download, outside storage, routes, network requests, and logs. This tool converts character references; it is not an HTML sanitizer.

[All tools](README.md) · [Privacy and browser behavior](../privacy.md) · [Shared limits](../limits.md)
