# Unicode escape converter

Encode each UTF-16 code unit as a lowercase `\uXXXX` escape without quotes; decode consecutive escape sequences with valid surrogate pairs. Strict escape-sequence input only, separate from the JSON string literal tool.

## Usage, limits, and caveats

Choose **Encode text to \uXXXX escapes** or **Decode \uXXXX escape sequences**. Encoding escapes each UTF-16 code unit, including ASCII, whitespace, and controls, using lowercase hex with four digits. Supplementary characters use paired surrogates: U+1F34A becomes `\ud83c\udf4a`. Decoding accepts either hex case, with a lowercase `u`, and requires consecutive complete `\uXXXX` sequences. It rejects literal text, whitespace separators, quoted JSON literals, other JSON escapes such as `\n`, JavaScript `\u{...}` syntax, and lone or out-of-order surrogate escapes. Decoding runs once without interpreting text it produces.

Both operations accept empty input and reject unpaired Unicode surrogates. The inclusive limits are **100,000 UTF-16 code units of raw/decoded text** and **600,000 escape-sequence input/output code units**. Each escaped unit occupies six characters; larger input or output fails without truncation. Results remain plain text with UTF-8 `.txt` downloads. Empty results keep Copy/Download disabled. Input and output stay in tab memory, outside routes, network requests, storage, and logs.

[All tools](README.md) · [Privacy and browser behavior](../privacy.md) · [Shared limits](../limits.md)
