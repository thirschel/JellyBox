# JSON to CSV

Convert a pasted JSON array of flat objects to a complete quoted CSV in first-seen key order. Explicit formula-prefixing option starts on. Missing, null, and empty strings all become empty CSV cells.

## Usage, limits, and caveats

Paste a JSON **array of flat objects** into this Data tool; use the separate CSV workspace for files. Columns follow the first occurrence of each decoded key, including integer-like and prototype-looking keys. Rows keep their order and duplicates. Text and booleans become CSV text; safe integer number literals keep their spelling, including `-0` before optional formula prefixing. Missing properties, JSON `null`, and empty strings all produce empty CSV cells, so CSV loses that distinction and the original scalar types. Empty key names remain empty header fields. Empty objects contribute rows when another object defines columns; `[]` and arrays with no keys fail because no columns exist.

The converter rejects nested cells, duplicate decoded keys (including escaped equivalents), malformed JSON, and unpaired Unicode surrogates in keys or values. Numbers must use integer lexemes within **+/-9,007,199,254,740,991**. Fraction and exponent forms fail before numeric conversion, even `1.0` and `1e0`; quote decimals, high-precision values, and large IDs as strings.

The converter reuses the CSV workspace's quoting and formula policy: double quotes around every field, doubled embedded double quotes, and CRLF record endings. **Formula prefixing starts on for this tool.** It adds an apostrophe to headers and cells beginning with `=`, `+`, `-`, `@`, tab, or CR, including negative numbers. Turn it off to preserve raw values. Prefixing that would create duplicate headers fails instead of renaming them. This is not complete spreadsheet protection, including for leading whitespace; open only data you trust. Formula prefixing starts off in the file-based CSV workspace.

Inclusive limits: **100,000 UTF-16 code units each for input and complete output**, **1,000 rows**, **100 union columns**, **20,000 aligned data cells including missing cells**, and **20,000 JSON nodes counting the outer array, row objects, keys, and scalar values**. Only two container levels are admitted. Decoded column names may contain **256 code units** and text cells **16,384 code units**. Any excess fails without partial output. Copy and UTF-8 `.csv` download contain the complete result, not a preview. Processing loads on demand and keeps content in tab memory, outside routes, requests, storage, and logs.

[All tools](README.md) · [Privacy and browser behavior](../privacy.md) · [Shared limits](../limits.md)
