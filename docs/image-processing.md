# Image processing: limits and fidelity

These rules apply to [resize](tools/image-resize.md), [convert](tools/image-convert.md), [compress](tools/image-compress.md), [crop](tools/image-crop.md), and [rotate](tools/image-rotate.md).

The five image workspaces support **static PNG, JPEG, and WebP only**, detected from file bytes. SVG, GIF (including single-frame GIF), AVIF, HEIC, unsupported formats, APNG, and animated WebP fail with an error. Picker filters and MIME / filename hints are not validation. Before any decoding or preview, a metadata probe plus bounded container checks validate dimensions and reject detected animation. Decoded and encoded dimensions are checked again. No raw selected file becomes an image URL.

| Image resource | Inclusive limit |
| --- | --- |
| Input file | 16 MiB / 16,777,216 bytes |
| Coded source, oriented source, decoded image, and output | 16,000,000 pixels total; 8,192 pixels per side |
| Encoded output | 32 MiB / 33,554,432 bytes |
| Validated-source and processed-output thumbnails | Fit within 1,024 x 1,024 pixels; 8 MiB encoded PNG cap each |
| Processing | One active dedicated worker; 30-second absolute deadline, not extended by progress |

These are conservative admission limits, **not a promise of low peak memory**. A 16-million-pixel 8-bit RGBA raster alone needs about 64 MB; decoders, canvases, encoded buffers, thumbnails, and browser-internal copies can use several times that. Small compressed files can still require substantial memory. Lower dimensions or input size if a browser cannot complete the job.

Workers feature-detect `createImageBitmap`, `OffscreenCanvas`, 2D contexts, and `convertToBlob`. Unsupported browsers receive an error; there is no upload, native engine, or main-thread processing fallback. Jellybox re-encodes each output and checks its Blob MIME, byte signature, and dimensions against the requested format. If the browser returns PNG for an unsupported JPEG / WebP encoder, the run fails instead of relabelling the bytes.

Jellybox applies JPEG EXIF orientation through `createImageBitmap` with `imageOrientation: 'from-image'`; displayed source dimensions include orientation. The browser canvas produces 8-bit / sRGB-style re-encodes. Do not rely on these exports to preserve original metadata, EXIF, profiles, wide-gamut fidelity, or lossless source pixels. JPEG uses a white background for alpha. Output quality and byte size depend on the browser encoder; PNG ignores the lossy-quality control and may grow.

When present, EXIF orientation requires one IFD0 Orientation tag with type SHORT, count 1, and value 1-8; duplicate tags and invalid types, counts, or values are rejected. Absent orientation defaults to 1. JPEG EXIF must precede the first scan (`SOS`), and PNG `eXIf` must precede image data (`IDAT`). Browsers can ignore later metadata, including mirrors that leave dimensions unchanged. The image pipeline also rejects PNG XMP / raw-profile metadata and WebP EXIF / XMP metadata rather than guessing orientation. JPEG support covers baseline / extended-sequential / progressive frame markers (SOF C0 / C1 / C2), not zero-height / DNL images. Header checks do not prove CRC or compressed-data validity; the browser must still decode the admitted image.

For crop and rotate, choose **Load image preview** to validate and re-encode a bounded PNG thumbnail of the oriented source. Crop coordinates refer to this displayed orientation, not a JPEG's coded axes or thumbnail pixels. The selection overlay scales with the thumbnail; the numeric X/Y/width/height values specify the exact output rectangle. A full-frame or one-pixel rectangle is valid. Rotation offers only the three clockwise right-angle turns; it does not offer flips or arbitrary angles.

The result preview shows a bounded thumbnail of the **encoded output**. Full output bytes are available through a local download; originals are not modified. ImageBitmaps are closed and canvas backing stores released on success or failure. Worker termination releases pending work on cancel, changed selection / options, navigation, timeout, or unmount. Source-preview URLs belong to the current validated source; output-preview and download URLs belong to the current result. Each URL stays live while displayed and is revoked when its owner clears or the workspace unmounts. Image options and generated results are never persisted. Original files and their names are retained only when [automatic file saving](privacy.md#settings-and-saved-files) is enabled.

Jellybox does not support freehand / arbitrary-angle editing, image batch / ZIP exports, metadata editing, other media formats, CSV editing / charts, archive editing, or Office conversion. Native PDF page assembly is separate from the browser image tools.

[File intake and browser requirements](browser-files.md) · [Documentation](README.md)
