# Unit converter

Length, mass, temperature, time, speed, and digital storage. Labels decimal KB/MB/GB/TB versus binary KiB/MiB/GiB/TiB. Accepts finite decimal/scientific-notation values, including zero and negatives; rejects invalid units, overflow, and underflow to zero. Applies no physical-range checks.

## Usage, limits, and caveats

Unit conversion uses JavaScript binary64 arithmetic and rounds display to 12 significant digits. Treat the results as approximations rather than arbitrary-precision measurements; subnormal values have reduced precision. Time units represent fixed durations: a day is 24 hours and a week is seven days.

[All tools](README.md) · [Privacy and browser behavior](../privacy.md) · [Shared limits](../limits.md)
