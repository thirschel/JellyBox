# Whitespace Visualizer

Type or paste text to inspect it after a **300 ms pause**, without changing its spaces, tabs, or Unicode spelling. Turn on **Settings > Explicit run button** to use **Visualize whitespace** instead. The read-only view shows boxed `SP` for U+0020, `TAB` for U+0009, and `LF` for a line feed. `xN` gives the length of a repeated space/tab run. Dashed boxes mark trailing spaces and tabs, including whitespace-only lines. Literal text stays unboxed, even when it spells `SP`, `TAB`, `LF`, or `EOF`.

## Input and line endings

This workspace accepts typed or pasted text in a browser textarea, without file intake. Browsers normalize CRLF and lone CR to LF before the change handler reads the value. Home Smart Paste can hand off raw clipboard text through **Choose a local tool**; automatic mode runs that input after the same pause. The run boundary applies the same LF normalization to that handoff and other programmatic input. The view reports **editor LF endings**, not original file endings. It cannot recover CR versus CRLF, original encoding, or original bytes.

The tool preserves other Unicode, including combining sequences, nonbreaking spaces, and a leading U+FEFF. It annotates only U+0020, TAB, and LF; it does not classify other whitespace or control characters. Unpaired UTF-16 surrogates fail because UTF-8 downloads cannot preserve them.

Each numbered row represents one LF-delimited line. An empty row with `LF` represents a blank line. A terminating LF ends the last line without adding an empty row. `EOF` marks an unterminated last line; the final-newline label distinguishes it from a terminating LF. Empty input has zero lines and no final newline. The annotation layout does not reproduce tab stops or source columns.

## Limits and exports

Inclusive limits: **20,000 input UTF-16 code units before run-boundary normalization**, **1,000 LF-delimited lines**, and **2,000 text/space/tab runs across all lines**. Consecutive characters of the same kind form one run; LF separators do not count as runs. The tool rejects excess before publishing a result, without hiding rows or truncating source. Source output contains at most 20,000 units; the view has at most 2,000 runs plus 1,000 row-ending annotations.

**Copy source** passes the complete LF-normalized source snapshot to the browser clipboard API. Browser, OS, and destination clipboard behavior can change line endings; a paste into another application is not a byte-fidelity guarantee. **Download source** writes the complete snapshot as `text/plain;charset=utf-8` to `jellybox-whitespace-visualizer-source.txt`, with LF endings and no added BOM. An existing leading U+FEFF stays in the UTF-8 output. Both exports exclude visualization markers, line numbers, and metrics, and support empty text. Expand **Source snapshot (LF-normalized)** for manual selection if clipboard permission fails.

Editing, Clear, Use example, and confirmed navigation invalidate the view and exports. Processing runs in tab memory on the main thread. The workspace adds no file retention, storage, upload, or MCP operation.

[All tools](README.md) · [Line diff normalization](diff.md) · [Shared limits](../limits.md) · [Privacy](../privacy.md)
