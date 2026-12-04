# Passwords

1-100 passwords, each 1-1,024 characters. Choose lowercase, uppercase, digits, and symbols. Includes each selected group. Uses unbiased random indices and rejection sampling of whole candidates; no `Math.random`.

## Usage, limits, and caveats

The password symbol group is `!@#$%^&*()-_=+[]{};:,.?/`. Jellybox includes only the groups you select; generated passwords have no external strength rating.

Choose **1-100 passwords** of **1-1,024 characters**. Defaults: one 20-character password with all four character groups. Select at least one group and a length large enough to include each selected group.

The generator uses cryptographic random indices with rejection sampling. It rejects whole candidates that omit a selected group, up to 1,000 attempts per password. It reports an error if the random source cannot satisfy the request; it does not fall back to `Math.random`.

[All tools](README.md) · [Privacy and browser behavior](../privacy.md) · [Shared limits](../limits.md)
