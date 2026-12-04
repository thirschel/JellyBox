# Shared limits

Text tools run on the browser main thread unless their page says they use a worker. The common text-input ceiling is **2,000,000 UTF-16 code units**; many tools impose lower limits. Check the [tool page](tools/README.md) for its input, output, nesting, and expansion limits. UTF-16 code units, Unicode code points, UTF-8 bytes, and visual graphemes measure different things.

JSON formatting and HTML entity encoding cap expanded output at **8,000,000 code units**. JWT caps input at **65,536 code units** and **64 container levels**. YAML/JSON conversion caps input at **100,000 units**, nesting at **40 levels**, values and keys at **10,000**, and output at **500,000 units**. Query strings cap input at **100,000 units**, output at **500,000 units**, pairs at **1,000**, and JSON containers at **two levels**.

[JSONPath Tester](tools/json-path.md) accepts **100,000 document units**, **40 container levels**, **10,000 value nodes**, and a separate **4,096-unit query with 64 child segments**. Each selection step admits **1,000 matches**, including intermediate steps; the complete report admits **500,000 units**. It rejects unsupported grammar and exceeded bounds without partial output.

[Date Difference](tools/date-difference.md) requires two exact **10-character ASCII YYYY-MM-DD dates**, with years **0000-9999**, inclusive. The signed difference ranges from **-3,652,424 to +3,652,424 calendar days**. Invalid dates and extra characters fail; the tool does not trim, normalize, or truncate input.

Workers handle regex, line diff, browser files, CSV, images, and ZIP tasks. Each run has an absolute **30-second deadline**; progress does not extend it. Cancel, input/options changes, and navigation terminate old work. Unsupported browsers receive an error rather than a main-thread or upload fallback.

**Build-A-Tool** uses the same worker deadline for the entire recipe. A recipe accepts **1-20 steps**, at most **100,000 UTF-16 code units** of starting input, and at most **500,000 UTF-16 code units** of output from any step. An operation's own stricter limits still apply. The first failure stops the chain without a final result. You can save up to **50 tools** per browser profile, each with a name of at most **80 UTF-16 code units**, within a **256,000 UTF-16 code unit** serialized library limit.

Debug mode keeps full outputs from completed steps in tab memory until the next run, cancellation, an edit to input or steps, navigation, or turning Debug off. This can retain up to **10,000,000 UTF-16 code units** across all 20 outputs. Runs without Debug retain only the final output.

[Whitespace Visualizer](tools/whitespace-visualizer.md) accepts **20,000 input/source-output UTF-16 units**, **1,000 LF-delimited lines**, and **2,000 text/space/tab runs**, inclusive, on the main thread. It shows the full bounded view or an error. The textarea and run boundary normalize CRLF/CR to LF; source copy/download excludes annotations and cannot restore original file endings.

[Browser file requirements](browser-files.md), [image processing](image-processing.md), [ZIP constraints](zip-format.md), and [native PDF limits](native-pdf.md) cover their own intake and memory budgets. Admission limits do not guarantee low peak memory.

[Documentation](README.md)
