# IPv4 / CIDR calculator

Strict IPv4 subnet arithmetic with host-bit normalization, netmask/wildcard, full and usable ranges/counts, RFC 3021 /31 hosts, and single-host /32. Plain IPv4 means /32; no DNS or network access.

## Usage, limits, and caveats

Enter four decimal IPv4 octets (0-255) with an optional CIDR prefix **/0 through /32**. **Plain IPv4 means /32.** Jellybox trims only surrounding ASCII space and U+0009-U+000D. It rejects leading zeros in octets or prefixes, shortened/integer/hex IPv4, netmask notation, IPv6, hostnames, internal whitespace, Unicode lookalikes, and extra tokens. Empty input fails.

The JSON retains `address` and `prefixLength` and returns `normalizedCidr`, `hostBitsSet`, `network`, `broadcast`, `netmask`, `wildcard`, full `addressRange`, `totalAddresses`, `usableRange`, `usableAddresses`, and `hostConvention`. A range contains inclusive `first`/`last` address strings. `normalizedCidr` clears host bits; `hostBitsSet: true` makes that normalization explicit. For example, `192.0.2.129/24` normalizes to `192.0.2.0/24`.

Prefixes /0-/30 exclude network and directed broadcast from conventional usable hosts. **/31 uses both addresses as point-to-point hosts under [RFC 3021](https://www.rfc-editor.org/rfc/rfc3021.html); /32 contains one host.** Neither /31 nor /32 has a directed broadcast, so `broadcast` is **null** for those prefixes; `addressRange.last` still gives the highest address. The [CIDR notation](https://www.rfc-editor.org/rfc/rfc4632.html) calculation uses exact unsigned integer arithmetic without JavaScript's signed 32-bit bitwise operators. `/0` contains exactly **4,294,967,296 addresses**, with a conventional host count of **4,294,967,294**.

Counts describe subnet arithmetic, including reserved/multicast/special-purpose ranges; they do not prove that addresses are routable, assignable, free, or reachable. The tool does not resolve DNS, classify address purposes, scan hosts, or make network requests.

Inclusive limits: **64 input UTF-16 code units**, including whitespace, and **4,096 complete JSON output code units**. Larger inputs/results fail without rounding or truncation. The core loads only when run; input and inert JSON results stay in tab memory until explicit Copy or `.json` Download, outside storage, routes, logs, and requests.

[All tools](README.md) · [Privacy and browser behavior](../privacy.md) · [Shared limits](../limits.md)
