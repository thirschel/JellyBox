# Date Difference

Compare two ISO calendar dates in the **Time** workspace (`#date-difference`). Enter a **Start date** and an **End date**, or choose **Use example**; the comparison updates after a 300 ms pause. Turn on **Settings > Explicit run button** to use **Compare dates** instead. Editing either field removes the old result until the next run; Clear empties both fields and removes the result.

## Calendar and input

Enter exactly `YYYY-MM-DD`: ten ASCII characters, with four-digit years **0000-9999**, inclusive. Year `0000` means 1 BCE in astronomical year numbering. The proleptic Gregorian calendar applies throughout, including before 1582; there is no historical calendar cutover.

A leap year is divisible by 4, except centuries must also be divisible by 400. Thus `0000`, `0004`, and `2000` admit February 29; `0100`, `1900`, and `2100` do not. Month and day values must exist in that year. The tool rejects spaces, alternative date formats, signed/expanded years, timestamps, and time-zone suffixes instead of guessing or normalizing.

## Result and exports

**Calendar days (end - start)** counts signed calendar-day steps. Identical dates give `0`, the next date gives `+1`, and reversing the dates negates a nonzero result. Positive values include the `+` sign in the result itself.

For start `2026-03-07` and end `2026-03-09`:

```text
Start date: 2026-03-07
End date: 2026-03-09
Calendar days (end - start): +2
```

Gregorian integer arithmetic keeps this result independent of time zones and daylight-saving transitions. The tool does not interpret midnight, elapsed 24-hour periods, business days, or inclusive-both-endpoints counting. The full admitted range, `0000-01-01` to `9999-12-31`, gives `+3652424` (and `-3652424` in reverse).

**Copy** sends the complete report to your clipboard; your operating system may convert line separators (for example, LF to CRLF on Windows). **Download** keeps the exact complete report with LF separators, using `jellybox-date-difference.txt` and `text/plain;charset=utf-8`. Neither action runs on its own. Dates and results stay in tab memory and clear when you leave the workspace; existing favorites and Recent retain tool IDs, not date content. Date Difference adds no service calls or MCP tool.

[All tools](README.md) · [Timestamps](timestamp.md) · [Privacy and browser behavior](../privacy.md) · [Shared limits](../limits.md)
