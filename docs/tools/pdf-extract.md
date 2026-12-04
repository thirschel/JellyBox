# PDF extract

Choose one PDF and enter positive **1-based page numbers or forward inclusive ranges**, such as `1,3-5`. Jellybox preserves term order and rejects duplicate/overlapping pages, reversed ranges, and missing pages.

## Server processing and limits

Check fresh consent before each processing action. Jellybox uploads the selected PDFs to its server and uses qpdf 12.2.0. Selecting files or changing options sends no processing request; downloading also requires an explicit action.

Each input may use **16 MiB**, with **32 MiB aggregate input** and **32 MiB output**. Source and output page counts each have a **1,000-page** cap. The **30-second deadline starts at job creation**, including uploads and queue wait.

The server rejects encrypted PDFs, forms, detected signatures/certification, and qpdf warnings or repair. Page assembly drops document-level features and does **not** sanitize PDFs, remove all hidden data, or establish that a PDF is safe. Jellybox offers the result as an attachment without a preview.

Read [native PDF processing](../native-pdf.md) for the full fidelity policy, shared concurrency/storage limits, five-minute result expiry, and cleanup caveats before using this tool.

[All tools](README.md) · [Privacy and browser behavior](../privacy.md)
