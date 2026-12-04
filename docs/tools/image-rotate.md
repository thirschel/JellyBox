# Image rotate

Rotates 90, 180, or 270 degrees clockwise after EXIF normalization. A 90/270-degree turn swaps width and height. Uses the same explicit format, quality, and alpha rules as the other image tools.

## Usage, limits, and caveats

Choose **Load image preview**, then select **90, 180, or 270 degrees clockwise**. Jellybox applies EXIF orientation before rotation. A 90- or 270-degree turn swaps width and height. Flips and arbitrary angles are unsupported.

Each input must fit **16 MiB**, **16,000,000 pixels**, and **8,192 pixels per side**. Output obeys the same pixel limits and a **32 MiB** encoded-byte cap. Processing runs in a worker with a **30-second deadline**. Choose PNG, JPEG, or WebP output; JPEG flattens transparency onto white.

[File intake and browser requirements](../browser-files.md) · [Image limits, formats, and fidelity](../image-processing.md)

[All tools](README.md) · [Privacy and browser behavior](../privacy.md) · [Shared limits](../limits.md)
