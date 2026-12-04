# chmod calculator

Convert 3/4-digit octal or nine-position symbolic Unix permissions. Shows canonical four-digit octal, symbolic permissions, user/group/other flags, and setuid/setgid/sticky bits without filesystem access.

## Usage, limits, and caveats

Enter **three or four octal digits** (`000`-`7777`, with three-digit forms omitting special bits) or **exactly nine symbolic positions** such as `rwxr-xr-x`. Jellybox trims only surrounding ASCII space and U+0009-U+000D. It rejects internal whitespace, prefixes (`0o`, file types such as `d` or `-`), signs, symbolic commands such as `u+x`, reordered characters, ACL suffixes, and Unicode lookalikes. Empty input fails.

The JSON contains canonical four-digit `octal`, nine-character `symbolic`, `user`/`group`/`other` objects with boolean `read`/`write`/`execute`, and `special` booleans `setuid`/`setgid`/`sticky`. In the user/group execute positions, `s` means special plus execute, while `S` means special without execute. In the other execute position, `t`/`T` apply the same distinction to sticky. For example, `4755` becomes `rwsr-xr-x`; `7000` becomes `--S--S--T`.

The calculator follows the permission-bit notation in [POSIX chmod](https://pubs.opengroup.org/onlinepubs/9799919799/utilities/chmod.html). It does not execute chmod, access files, calculate umask, inspect ACLs, or determine effective access. Operating-system policies, ownership, file type, and mount options can change the effect of these bits.

Inclusive limits: **64 input UTF-16 code units**, including whitespace, and **4,096 complete JSON output code units**. Larger inputs/results fail without truncation. The core loads only when run; input and inert JSON results stay in tab memory until explicit Copy or `.json` Download, outside storage, routes, logs, and requests.

[All tools](README.md) · [Privacy and browser behavior](../privacy.md) · [Shared limits](../limits.md)
