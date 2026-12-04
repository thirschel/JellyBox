# XML formatter / validator

Validate XML 1.0 or format literal structural whitespace in element-only parents with 2 spaces, 4 spaces, or tabs. Preserves markup spelling, mixed content, CDATA, and xml:space-preserve subtrees. DTD-free, UTF-8 declarations only; no external resource processing.

## Usage, limits, and caveats

**Validate only** checks well-formed XML and returns the original text. **Format** uses validated lexical spans instead of serializing a DOM: it replaces only literal structural whitespace inside parents that have element children and no direct character data beyond XML whitespace (space, tab, CR, LF). New indentation uses LF. It leaves the prolog, trailing document whitespace, declaration spelling, element/attribute names, attribute order/quotes/spacing, namespaces, comments, CDATA, processing instructions, and entity-reference spelling intact.

Formatting preserves an entire subtree when its parent has mixed text or CDATA, or when it inherits `xml:space="preserve"`. That freeze remains conservative even if a descendant specifies `xml:space="default"`; unrecognized `xml:space` values also freeze their subtree. The browser decodes attribute references when interpreting `xml:space`. Whitespace-only leaves and text expressed through character references remain unchanged. Formatting is **not byte-lossless**: structural indentation can carry meaning to a consuming application, so choose Validate only when whitespace must remain exact.

The formatter accepts **XML 1.0**, with no encoding declaration or an ASCII-case-insensitive **UTF-8** declaration. Other declared encodings (including UTF-16/ISO-8859-1) and XML 1.1 fail explicitly; Jellybox preserves accepted declarations rather than silently rewriting metadata. Copy and `.xml` download use UTF-8 bytes with `application/xml;charset=utf-8`. Input must contain one root element; empty input is invalid. No HTML fallback.

Inclusive limits: **100,000 input UTF-16 code units**, **64 element nesting levels** (root is level 1), **10,000 input lexical nodes including attributes**, and **500,000 complete output code units**. Each element, attribute, text span (including whitespace/BOM), comment, CDATA section, and processing instruction/declaration counts once; closing tags do not add nodes. The scanner checks input/depth/node budgets and rejects DOCTYPE, entity declarations, and other DTD markup **before DOM parsing**. Complete output size must fit before the formatter constructs the result. Oversized or malformed input fails without truncation or partial output; lone surrogates fail.

The browser's XML `DOMParser` checks syntax and namespace well-formedness in a detached document. Jellybox performs no DTD/custom entity expansion, schema validation, XInclude, stylesheet, script, or external resource processing. Predefined/numeric character references remain valid XML; declaration-like text inside comments/CDATA/PI remains inert data. Source and results appear only in plain-text editors. The core loads on run; content stays in tab memory, outside storage, routes, logs, and requests.

[All tools](README.md) · [Privacy and browser behavior](../privacy.md) · [Shared limits](../limits.md)
