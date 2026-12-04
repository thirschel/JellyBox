# Case conversion

Lowercase, uppercase, title case, camelCase, snake_case, kebab-case, CONSTANT_CASE, dot.case, PascalCase, and path/case. Identifier modes share the same punctuation, acronym, and camel-case boundaries. Case conversion uses JavaScript's locale-independent Unicode rules.

## Usage, limits, and caveats

Choose a mode under **Convert to**. Lowercase is the default. Input accepts up to **2,000,000 UTF-16 code units**, inclusive; excess input fails without truncation. Copy and download include the complete result.

For the input `make UsefulThings`:

| Preset | Result |
| --- | --- |
| CONSTANT_CASE | `MAKE_USEFUL_THINGS` |
| dot.case | `make.useful.things` |
| PascalCase | `MakeUsefulThings` |
| path/case | `make/useful/things` |

Title case lowercases the input before capitalizing word initials. Identifier modes retain Unicode letters, combining marks, and digits within tokens, discard punctuation, and lowercase words. PascalCase uppercases each token's first code point; CONSTANT_CASE uppercases all tokens. Empty or punctuation-only identifier input produces an empty result.

Case conversion can change spelling and length; it does not apply locale-specific casing, Unicode normalization, or transliteration. Digits can remain at the start. Path case produces inert slash-delimited text, **not a filesystem-safe path**; it does not validate reserved names or read or write files.

[All tools](README.md) · [Privacy and browser behavior](../privacy.md) · [Shared limits](../limits.md)
