# URL components

`encodeURIComponent` / `decodeURIComponent` semantics. Encodes one component, not a whole URL. Does not interpret `+` as a space.

## Usage, limits, and caveats

Choose Encode or Decode and enter one component. For example, `tea & coffee` encodes to `tea%20%26%20coffee`. Decode rejects malformed percent escapes, invalid UTF-8, and unpaired Unicode surrogates. Input accepts **2,000,000 UTF-16 code units**.

Use [Query string](query-string.md) for form encoding, where `+` means a space, or [URL parser](url-parser.md) to inspect a full URL.

[All tools](README.md) · [Privacy and browser behavior](../privacy.md) · [Shared limits](../limits.md)
