# Unicode normalization

Choose native Unicode NFC, NFD, NFKC, or NFKD normalization. Shows changed/unchanged status and input/output code-point and UTF-16 counts; exports only normalized text. Compatibility forms can change meaning.

## Usage, limits, and caveats

Choose **NFC** (canonical composition), **NFD** (canonical decomposition), **NFKC** (compatibility composition), or **NFKD** (compatibility decomposition). Jellybox uses the browser's native `String.normalize` Unicode tables. Compatibility normalization removes distinctions such as ligatures and fullwidth forms and can change meaning; the controls and result disclose that risk. Counts distinguish Unicode code points from UTF-16 code units, not visual graphemes.

The inclusive limits are **100,000 input UTF-16 code units** and **400,000 normalized output code units**. Normalization can expand text; exceeding either limit fails without a partial result. Empty input is valid; unpaired surrogates fail. No case folding or additional whitespace cleanup occurs. Copy and UTF-8 `.txt` download contain only normalized text; the shared empty-result state disables exports. The core loads on run; content stays in tab memory, outside storage, routes, logs, and network requests.

[All tools](README.md) · [Privacy and browser behavior](../privacy.md) · [Shared limits](../limits.md)
