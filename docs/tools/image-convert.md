# Image convert

Explicit PNG, JPEG, or WebP output, preserving oriented dimensions. JPEG flattens transparency onto a labelled white background. PNG / WebP preserve alpha as supported by the browser.

## Usage, limits, and caveats

Choose an output format: PNG, JPEG, or WebP. Jellybox retains the oriented dimensions and checks that the browser encoder returns the requested format.

Each input must fit **16 MiB**, **16,000,000 pixels**, and **8,192 pixels per side**. Encoded output must fit **32 MiB**. Processing runs in a worker with a **30-second deadline**. JPEG flattens transparency onto white; use PNG or WebP when you need alpha. Conversion re-encodes pixels and does not preserve original metadata or lossless source fidelity.

[File intake and browser requirements](../browser-files.md) · [Image limits, formats, and fidelity](../image-processing.md)

[All tools](README.md) · [Privacy and browser behavior](../privacy.md) · [Shared limits](../limits.md)
