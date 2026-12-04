# Line diff

Line-based comparison of two LF-normalized texts. Complete standard unified patch with fixed paths, three context lines, and missing-final-newline markers. Preserves other whitespace and Unicode spelling.

## Usage, limits, and caveats

The comparison updates after a **300 ms pause** in edits. Turn on **Settings > Explicit run button** for manual runs. Inputs totaling more than 50,000 UTF-16 code units require **Compare text** in either mode. Ctrl / Cmd + Enter runs immediately.

Each comparison runs in a short-lived same-origin module worker with a **30-second absolute deadline**. Cancel, input/options changes, and navigation terminate old work. Input/render revision guards prevent stale replies and pending copy/download feedback from publishing after a change. The tool has no main-thread, upload, or native fallback.

Enter two texts to compare. The worker normalizes CRLF and CR to LF, matching browser textarea behavior. It preserves other whitespace, Unicode spelling, and final-newline differences; it does not compare original file bytes. UTF-8 patch downloads cannot preserve unpaired UTF-16 surrogates, so the worker rejects those with an error.

| Diff resource | Inclusive limit |
| --- | --- |
| Each input / lines per side | 200,000 UTF-16 code units / 10,000 lines |
| Inserted plus deleted lines | 2,000; replacing one line counts as two edits |
| Comparison algorithm | 2 seconds, inside the worker's 30-second absolute deadline |
| Complete unified patch | 1,000,000 UTF-16 code units |

A terminating LF ends the last line without adding an empty line. The pinned `diff` 9.0.0 implementation supplies intrinsic edit-distance and timeout bounds. Exceeding either returns an explicit error. Patches use fixed `a/input.txt` and `b/input.txt` paths, three context lines, and standard `\ No newline at end of file` markers. Copy and Download contain the full patch. No differences is a valid result with no patch to export. The fixed filenames never come from input, and input text does not enter routes, logs, network requests, or storage.

[All tools](README.md) · [Privacy and browser behavior](../privacy.md) · [Shared limits](../limits.md)
