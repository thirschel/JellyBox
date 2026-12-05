# Native PDF processing

These tools use qpdf 12.2.0 on the same server that serves Jellybox:

| Native workspace | Supported behavior |
| --- | --- |
| [PDF merge](tools/pdf-merge.md) | Concatenate 2-8 complete PDFs in the displayed order. Use the move-up/down controls to set that order. |
| [PDF extract](tools/pdf-extract.md) | Select pages from one PDF with positive 1-based numbers and forward inclusive ranges, such as `1,3-5`. Preserve entered term order; reject duplicate/overlapping pages, reversed ranges, and missing pages. |
| [PDF reorder](tools/pdf-reorder.md) | Supply a comma-separated permutation containing every page of one PDF exactly once. No duplicates, omissions, ranges, or extended qpdf syntax. |

Selecting files or changing options makes no processing request. Before **each processing action**, check the fresh, unchecked consent explaining upload, temporary server storage, expiry/deletion limits, and PDF fidelity. Starting an attempt consumes that consent; changes require consent again. The explicit action creates the job, uploads the selected bytes, and queues processing. Download fetches result bytes only after a separate explicit action.

On a LAN connection over plain HTTP, PDFs and the temporary access keys travel unencrypted. Use trusted HTTPS for sensitive files.

The service rejects encrypted PDFs, AcroForm/XFA/widget inputs, and detected signature/certification structures. It also rejects structural checks or assembly that require qpdf repair or produce warnings, including qpdf exit 3. It does not preserve form interactivity or signature validity.

**Fidelity policy:** the service assembles pages into an empty primary document and removes page labels. Document-level Info/XMP, bookmarks, page labels, document attachments, and tagging/accessibility structure do not carry over as document features. Pages, resources, and annotations can retain metadata, links, actions, or page-associated embedded content. These tools do **not** sanitize PDFs, remove all hidden data, remove active content, redact, or establish that a PDF is safe.

Results remain untrusted. Jellybox offers them as PDF **attachments only**, under a fixed output filename, with `nosniff` and `no-store`; it does not preview them. Before publication, the service checks a new nonempty bounded output, warning-free structure, expected page count, and output policy. Open a downloaded PDF only if you trust it.

| Native job resource | Inclusive limit |
| --- | --- |
| Each input / aggregate input / result | **16 MiB / 32 MiB / 32 MiB** |
| Admitted source pages / output pages | **1,000 / 1,000** |
| Global retained/staging job slots / native processes | **2 / 1**, shared across tabs and browser profiles |
| Processing deadline | **30 seconds from job creation**, including uploads and queue wait; progress does not extend it |
| Completed artifact retention | **5 minutes after completion**, unless confirmed cancellation/removal happens first |
| Payload reservation / dedicated writable spool | At most **128 MiB globally / 160 MiB tmpfs** |

The service reserves input plus the full output allowance before accepting bytes. It removes inputs after processing, removes failed partial output, and expires successful artifacts. Cancel, Clear, input/options changes, and navigation abort local work and attempt authenticated server cleanup. The service confirms deletion only after it confirms file removal. If a connection failure prevents confirmation, the UI says cleanup is unconfirmed and explains expiry; it does not claim deletion or secure erasure. A service restart invalidates jobs and cleans only recognized owned leftovers before admitting new work.

Filesystem cleanup failures pause new processing. The service resumes queued, consented work only after it confirms **all** pending cleanup, and restores the original cancellation/error status. If it cannot confirm native-process reaping or roll back job creation, processing stays paused. Investigate the failure and restart the container rather than assuming a retry removed its files.

There are no PDF previews, batch ZIP exports, passwords, optimization, Office/media conversion, or generic native-command endpoints.

[PDF merge](tools/pdf-merge.md) · [PDF extract](tools/pdf-extract.md) · [PDF reorder](tools/pdf-reorder.md) · [Docker deployment](docker.md) · [Documentation](README.md)
