# CSV workspace

Local UTF-8 CSV/TSV with a required header row, read-only full-source column counts, substring filtering, exact-row deduplication, stable text sorting, bounded table previews, and full CSV/TSV/JSON Blob downloads. Preserves string values, whitespace, leading zeros, large IDs, and embedded separators/newlines.

## Usage, limits, and caveats

Select **Comma (CSV)** or **Tab (TSV)**; Jellybox does not guess the separator from the contents, MIME, or filename. PapaParse runs inside the same-origin CSV module worker with dynamic typing off. The worker decodes bytes as strict UTF-8, removes exactly one leading UTF-8 BOM, and rejects invalid encoding rather than inserting replacement characters. It preserves any further BOM characters as data.

The first record contains headers. Headers must be distinct, nonempty strings with non-whitespace content; comparison is exact and case-sensitive. Headers such as `__proto__`, `constructor`, numeric-looking strings, and strings containing spaces remain valid. Jellybox rejects malformed quotes and ragged rows with record/column guidance instead of renaming headers or discarding cells. Quote the whole field when it contains a separator, quote, CR, or LF, and double quotes inside quoted fields. A closing quote must touch the separator or row ending. Use consistent CRLF, LF, or CR record endings; Jellybox detects the first terminator outside quoted headers. Quoted values may contain any of these newline sequences unchanged.

Blank records are **not skipped**. One final CRLF, LF, or CR ends the last record without creating another row. Extra blank records contain one empty cell, so they fail the width check in multi-column files. Quoted empty strings and whitespace-only data values remain data. Error row numbers count CSV records, including the header, rather than physical lines within quoted cells. Empty/BOM-only files fail; header-only files are valid.

| Boundary | Inclusive limit |
| --- | --- |
| Source file | 16 MiB (16,777,216 bytes) |
| Data rows / columns / data cells | 100,000 / 200 / 1,000,000 |
| Header / cell / filter substring | 256 / 16,384 / 16,384 UTF-16 code units |
| Preview | 100 data rows and 2,000 rendered cells **including headers**; wide files show fewer rows |
| Individual preview value | 256 UTF-16 code units, without splitting surrogate pairs |
| Full CSV, TSV, or JSON download | 32 MiB (33,554,432 UTF-8 bytes) |
| Each worker run | 30 seconds, including reads and export generation |

The parser checks row/cell limits as it reads records, aborts on the first failure, and discards partial data. Preview truncation affects only the table; Jellybox shows exact preview/total counts and the number of shortened values. Parsed headers, previews, and options stay in tab memory. Original files are retained only when [automatic file saving](../privacy.md#settings-and-saved-files) is enabled; CSV created by Smart Paste is never retained.

Every explicit preview or download profiles all source data rows, excluding the header, before filtering or preview clipping. Each column shows empty and nonempty counts. A quoted empty field counts as empty; any string with at least one character counts as nonempty. The whitespace-only count is a subset of nonempty values, using JavaScript `String.trim()` rules (including tabs and quoted newlines, but not U+200B zero-width space). Header-only input shows zero for every count. Profiling never changes, exports, or saves values on its own.

Transforms run in this order: **substring filter, optional exact-row deduplication, stable lexical sort**. Global filtering matches a substring in any single cell; a column filter checks only that column. The case-sensitive checkbox controls whether comparison uses unchanged strings or JavaScript's locale-independent Unicode lowercase mapping. Jellybox does not trim or normalize strings. Deduplication compares the full row and retains the first occurrence. Sorting compares UTF-16 code units, with explicit ascending/descending direction and source order for ties; `10` sorts before `2`. Counts show source rows, filter matches, duplicate rows removed, and output rows separately from the source profile and bounded preview.

Preview once to populate the column selectors. Each explicit preview or download reparses the source in a short-lived worker. Changing files, separators, or options cancels pending work and clears stale results and download URLs; navigation also terminates the worker. New files reset transformations and column selections while keeping the input separator. Separator changes reset selected columns. Late worker replies and pending downloads cannot replace current results.

Downloads contain **all transformed rows and full values**, not just the preview. Choose **Download CSV**, **Download TSV**, or **Download JSON** independently of the selected input separator. CSV uses commas; TSV uses tabs. Both quote all fields, double internal quotes, and use CRLF record endings, preserving embedded tabs/newlines and BOM characters that are data. TSV downloads use the `.tsv` extension and `text/tab-separated-values;charset=utf-8` MIME type. CSV/TSV downloads contain the header even when no rows match. JSON contains an array of objects with string values and safe own keys, including prototype-looking names; a header-only file produces `[]`. The worker writes bounded chunks and checks encoded byte counts before accepting each chunk. It checks the export cap before stringifying a whole dataset and keeps full exports out of textareas. Generated downloads stay outside automatic file saving.

**Spreadsheet warning:** spreadsheet applications may execute formula-like CSV/TSV fields. Jellybox preserves raw values by default. An unchecked-by-default option prefixes headers and cells beginning with `=`, `+`, `-`, `@`, tab, or CR with an apostrophe in CSV and TSV downloads only. If prefixing would create duplicate headers, the export fails with guidance to turn off prefixing or download JSON. It does not claim complete spreadsheet safety, including for fields with leading whitespace. JSON remains raw data regardless of this option. Open only data you trust.

[File intake and browser requirements](../browser-files.md)

[All tools](README.md) · [Privacy and browser behavior](../privacy.md) · [Shared limits](../limits.md)
