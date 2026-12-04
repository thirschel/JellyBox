# SQL IN-clause generator

Build a SQLite string-literal or numeric `IN (...)` fragment from one value per line. Preserves order, duplicates, and numeric spelling; text mode preserves spaces and empty rows. No SQL execution or database connection.

## Usage, limits, and caveats

This tool returns only an `IN (...)` list fragment for **SQLite**. Supply the column expression elsewhere. It does not parse a SELECT/query, execute SQL, or connect to a database. **The output is not parameterized SQL and is not safe for column or table identifiers.** Use database parameters for application queries.

Enter one value per LF, CRLF, or CR line and choose **Text** or **Numeric**. Jellybox preserves row order and duplicates. Text mode preserves spaces, tabs, Unicode, and deliberate empty rows; it wraps each value in single quotes and doubles embedded quotes. For example, `O'Reilly` becomes `IN ('O''Reilly')`. SQLite string literals cannot represent NUL (U+0000), so text mode rejects it. Both modes reject unpaired Unicode surrogates.

Empty input produces an error. Jellybox ignores **one terminal line break** as a conventional list terminator; it does not discard other empty rows. In text mode, a single line break represents one empty string (`IN ('')`), while `a` followed by two line breaks produces `IN ('a', '')`. Numeric mode rejects empty rows and whitespace instead of trimming or dropping them.

Numeric mode accepts exactly `[+-]?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)`: an optional sign followed by digits with an optional fractional part, or a dot followed by digits. It requires digits after a dot. Exponents, hex, separators, nonfinite names, whitespace, and SQL syntax are unsupported. Each value may contain up to **100 decimal digits**, counting leading and fractional zeros but not its sign or dot. This bound excludes overflow-sized decimal syntax. Jellybox keeps the original digits and signs without coercing through JavaScript `Number`. **SQLite may interpret large numeric literals as REAL and lose precision; choose text mode for large IDs.**

Inclusive limits: **100,000 input UTF-16 code units**, **1,000 rows after removing one terminal line break**, and **200,000 output code units**. Exceeding any limit fails without truncation. Copy and UTF-8 `.txt` download export the complete fragment as plain text. Input and output stay in tab memory, outside network requests, routes, logs, and storage.

[All tools](README.md) · [Privacy and browser behavior](../privacy.md) · [Shared limits](../limits.md)
