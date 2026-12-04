# Text cleanup

Explicit trim, space/tab collapse, blank-line removal, case-sensitive deduplication, and sorting options. Applies that order; normalizes line endings to LF. Sorts by Unicode UTF-16 code-unit order, not locale collation.

## Usage, limits, and caveats

Choose the transformations you need. Only line trimming starts on. Input accepts **2,000,000 UTF-16 code units**.

Trimming uses JavaScript `trim`; space collapse affects runs of ASCII spaces and tabs. Blank-line removal tests trimmed content. Deduplication retains the first exact line; sorting compares UTF-16 code units. An empty input is valid.

[All tools](README.md) · [Privacy and browser behavior](../privacy.md) · [Shared limits](../limits.md)
