# Shared limits

Text tools run on the browser main thread unless their page says they use a worker. The common text-input ceiling is **2,000,000 UTF-16 code units**; many tools impose lower limits. Check the [tool page](tools/README.md) for its input, output, nesting, and expansion limits. UTF-16 code units, Unicode code points, UTF-8 bytes, and visual graphemes measure different things.

JSON formatting and HTML entity encoding cap expanded output at **8,000,000 code units**. JWT caps input at **65,536 code units** and **64 container levels**. YAML/JSON conversion caps input at **100,000 units**, nesting at **40 levels**, values and keys at **10,000**, and output at **500,000 units**. Query strings cap input at **100,000 units**, output at **500,000 units**, pairs at **1,000**, and JSON containers at **two levels**.

Workers handle regex, line diff, browser files, CSV, images, and ZIP tasks. Each run has an absolute **30-second deadline**; progress does not extend it. Cancel, input/options changes, and navigation terminate old work. Unsupported browsers receive an error rather than a main-thread or upload fallback.

[Browser file requirements](browser-files.md), [image processing](image-processing.md), [ZIP constraints](zip-format.md), and [native PDF limits](native-pdf.md) cover their own intake and memory budgets. Admission limits do not guarantee low peak memory.

[Documentation](README.md)
