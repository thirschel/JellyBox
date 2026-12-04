# Base32

RFC4648 `A-Z2-7` for UTF-8 text, with uppercase padded output. Decode either case with correct `=` padding and zero trailing bits; preserve a leading BOM.

## Usage, limits, and caveats

Base32 encodes at most **1,000,000 UTF-8 bytes** into at most **1,600,000 characters**, including padding. Decoding accepts at most **1,600,000 UTF-16 code units including whitespace** and produces at most **1,000,000 UTF-8 bytes/code units**. Limits are inclusive; oversized runs fail without truncation. Decode ignores only ASCII space, tab, CR, and LF. Final partial blocks require the RFC4648 padding: 2, 4, 5, or 7 symbols followed by 6, 4, 3, or 1 `=` respectively; complete eight-symbol blocks need none. Empty and whitespace-only encoded input decode to empty text. Both directions preserve Unicode spelling and BOMs; unpaired input surrogates, invalid UTF-8, nonzero trailing bits, and other alphabets fail. Base32hex and Crockford variants are unsupported. The core loads only when you run Base32; content stays in tab memory with plain-text results and explicit copy/download.

[All tools](README.md) · [Privacy and browser behavior](../privacy.md) · [Shared limits](../limits.md)
