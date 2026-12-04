# File intake and browser requirements

These intake rules apply to the browser file tools. Open, drop, or paste **one file at a time**, up to **16 MiB inclusive (16,777,216 bytes)**. The browser ZIP creator has a separate multi-file intake: explicit selection/drop of up to 50 individual files and 16 MiB in total, without folders or paste. See [native PDF intake rules](native-pdf.md) for server tools. File inspector and File checksum accept any file type; declared MIME and the filename extension do not prove the contents. Single-file browser workspaces reject folders, multiple files, malformed metadata, filenames above 1,024 UTF-16 code units, and MIME declarations above 255 code units with an error. Empty files are valid for inspection and checksums; CSV requires a header, and image processing requires a supported nonempty image. Paste works only inside the focused file intake area; ordinary text paste elsewhere stays unchanged. Selecting the same file again clears the old result. Cancelling the file chooser clears the selection in browsers supporting the native file-input `cancel` event.

The conservative byte cap applies to these file workspaces. Web Crypto needs a whole-file buffer and can allocate additional internal copies, so even these bounded files use more memory than their byte size. The inspector reads only a 256-byte slice. CSV keeps bounded source text and parsed rows inside its worker. Jellybox does not promise streaming or large-file processing.

| Capability | Requirement and behavior |
| --- | --- |
| File selection and reading | Current browser with File, Blob, and `Blob.arrayBuffer()`. File-picker access does not require the File System Access API or folder permissions. |
| Dedicated processing | Same-origin dedicated module workers. The app bundles the worker as a static asset; ordinary workers do not need COOP/COEP or cross-origin isolation. If workers fail or are unavailable, Jellybox shows an error with no main-thread or upload fallback. |
| File inspection | Works without Web Crypto when the browser permits local file reading and workers. |
| File checksums | Localhost with `crypto.subtle.digest` in the browser and worker. Insecure non-localhost origins commonly lack this capability; the native service is loopback-only. |
| File paste | Browser/OS support for files in clipboard paste events. Use Open file or drop if your browser exposes only text. Jellybox does not read the clipboard in the background. |

Each run uses one short-lived worker with a **30-second limit**. Cancel terminates it; selection/options changes and tool navigation also terminate it and discard stale messages. The UI reports processing stages: Web Crypto exposes no digest progress events. Inspector reports have an 8,192-code-unit output cap. Failures stay visible with recovery guidance.

[File inspector](tools/file-inspector.md) · [File checksum](tools/file-checksum.md) · [CSV](tools/csv.md) · [Images](image-processing.md) · [Documentation](README.md)
