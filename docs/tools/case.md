# Case conversion

Lowercase, uppercase, title case, camelCase, snake_case, and kebab-case. Identifier modes split punctuation, acronym boundaries, and camel-case boundaries. Case conversion uses JavaScript's locale-independent Unicode rules.

## Usage, limits, and caveats

Choose lowercase, uppercase, title case, camelCase, snake_case, or kebab-case. Lowercase is the default. Input accepts **2,000,000 UTF-16 code units**.

Title case lowercases the input before capitalizing word initials. Identifier modes discard punctuation, lowercase words, and split acronym/camel-case boundaries. Case conversion can change spelling and length; it does not preserve the original text or apply locale-specific casing.

[All tools](README.md) · [Privacy and browser behavior](../privacy.md) · [Shared limits](../limits.md)
