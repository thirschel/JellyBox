# QR generator

Text or URL payloads up to 2,000 UTF-8 bytes, with medium error correction. Inline black/white SVG preview and local 256, 512, or 1,024 pixel PNG/SVG downloads. Keeps the complete payload or reports an error. PNG export requires canvas support and checks the returned MIME type. URLs remain data; Jellybox does not open them.

## Usage, limits, and caveats

Enter text or a URL and choose an export size. The default is **512 pixels**. The generator uses the bundled `qrcode` library and keeps the complete payload or reports an error. It offers no server fallback if the browser lacks the canvas support needed for PNG output.

[All tools](README.md) · [Privacy and browser behavior](../privacy.md) · [Shared limits](../limits.md)
