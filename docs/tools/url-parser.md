# URL parser

Inspect an absolute HTTP(S) URL as JSON: normalized URL, protocol, origin, credentials, host/hostname, port, path, query, and fragment. Includes the original raw query and ordered decoded query entries with duplicate keys. Does not open or fetch URLs.

## Usage, limits, and caveats

URL parsing accepts at most **65,536 UTF-16 code units** and exports complete JSON up to **500,000 code units**, including escaping and decoded query entries. Larger results fail without partial output. Enter an explicit `http://` or `https://` URL with a hostname. The parser rejects relative URLs, other schemes, missing hosts, invalid host/port syntax, surrounding whitespace, control characters, backslashes, unpaired Unicode surrogates, and incomplete/non-hex percent escapes rather than repairing them. Encode a literal percent sign as `%25` or a backslash as `%5C`.

The parser uses browser WHATWG `URL` semantics: it normalizes scheme/hostname case, Unicode hostnames to ASCII IDNA, IP spelling, dot segments, and default HTTP/HTTPS ports (80/443) to an empty `port`. `href` shows the normalized URL; `host` includes a nondefault port, and IPv6 `hostname` retains brackets. `pathname`, `search`, `hash`, `username`, and `password` keep their serialized percent escapes; the browser escapes literal spaces and Unicode outside the hostname as needed. `search` and `hash` include their delimiters when nonempty. `rawQuery` preserves the input between `?` and `#` without decoding (`null` when absent, `""` when explicitly empty); `href` also retains empty `?`/`#` delimiters. `queryEntries` uses `URLSearchParams` form decoding: `+` becomes a space, percent escapes decode as UTF-8 with replacement characters for invalid byte sequences, and duplicate/empty values retain entry order. This inspection does not validate DNS, reachability, or credential safety. Credentials remain visible in the JSON and explicit copy/download exports. Input and output stay as inert text in tab memory, outside routes, logs, network requests, and browser storage.

[All tools](README.md) · [Privacy and browser behavior](../privacy.md) · [Shared limits](../limits.md)
