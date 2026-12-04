# Timestamps

Explicit seconds, milliseconds, or ISO input. Seconds allow up to 3 decimal places; milliseconds must be integers. ISO input requires `T`, seconds, and `Z` or a numeric `+HH:mm` / `-HH:mm` offset. Fractions allow 1-3 digits. Rejects invalid calendar dates, leap seconds, 24:00, missing timezones, and out-of-range dates. Supports four-digit and signed six-digit ISO years and the JavaScript Date range of +/-8,640,000,000,000,000 milliseconds.

## Usage, limits, and caveats

Choose Unix seconds (default), Unix milliseconds, or ISO input. Jellybox does not infer the unit. Input accepts **2,000,000 UTF-16 code units**; the date range and syntax above impose tighter value constraints. Output includes Unix seconds, milliseconds, and ISO UTC.

[All tools](README.md) · [Privacy and browser behavior](../privacy.md) · [Shared limits](../limits.md)
