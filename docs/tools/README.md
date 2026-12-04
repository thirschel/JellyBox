# Tool reference

Jellybox has **66 tools: 63 browser tools and 3 native PDF tools**. Browser tools process inputs in your tab; native PDF tools upload selected PDFs to this server after fresh consent.

Each page describes supported behavior and limits. Read [shared limits](../limits.md), [file intake requirements](../browser-files.md), and [privacy](../privacy.md) for the common rules.

Text tools, including regex and diff, update after a **300 ms pause** in typing or option changes. Generators also run on open and keep Generate for fresh values. **Settings > Explicit run button** is off by default; turn it on to require a button or Ctrl / Cmd + Enter. Inputs or generation batches over 50,000 UTF-16 code units, file-based tools, native PDF, and recipes remain manual.

## Build-A-Tool

Add supported text transforms to a recipe in the order you want them to run. The picker offers Text Cleanup, Case Converter, YAML/JSON conversion, JSON sorting/formatting/minifying, Base64 and URL component encoding/decoding, and text hashing. For example, run **YAML to JSON**, **Sort JSON keys**, then **Minify JSON** on a YAML document to get compact JSON with sorted keys.

Drag a step by its handle, or use its **Move up** and **Move down** buttons. Press **Escape** or drop outside the list to cancel a drag. Reorder animations respect your reduced-motion setting.

Turn on **Debug** below the tool name before running to see the full text after each step, in order. If a step fails, the trace keeps the completed outputs and marks where the recipe stopped. Turning Debug off clears intermediate outputs without clearing a successful final result.

Select **Save tool** to keep the recipe and reopen it in the editor from **My Tools** on Home. File, image, server PDF, and secret-key operations are not recipe steps. See [recipe limits](../limits.md) and [what is saved](../privacy.md).

## Data

- [JSON](json.md)
- [JSON key sorter](json-sort.md)
- [JSON flatten / unflatten](json-flatten.md)
- [JSON semantic diff](json-diff.md)
- [JSON tree viewer](json-tree.md)
- [JSONPath Tester (child-selector subset)](json-path.md)
- [XML formatter / validator](xml.md)
- [JSON string escapes](json-string.md)
- [JSON to CSV](json-csv.md)
- [Base64](base64.md)
- [Base32](base32.md)
- [ROT13](rot13.md)
- [Morse code](morse.md)
- [UTF-8 hex](hex.md)
- [UTF-8 binary](binary.md)
- [UTF-8 decimal](decimal.md)
- [UTF-8 octal](octal.md)
- [URL components](url.md)
- [URL parser](url-parser.md)
- [Punycode / IDN inspector](idn.md)
- [URL tracking cleaner](url-tracking.md)
- [Query string](query-string.md)
- [HTML entities](html-entities.md)
- [Unicode escape converter](unicode-escapes.md)
- [Unicode code-point inspector](code-points.md)
- [Unicode normalization](unicode-normalization.md)
- [SQL IN-clause generator](sql-in.md)
- [SQL INSERT generator](sql-insert.md)
- [Regex literal escape](regex-escape.md)
- [Random strings](random-string.md)
- [HMAC generator](hmac.md)
- [Text hashing](hash.md)
- [JWT decoder](jwt.md)
- [YAML / JSON](yaml.md)
- [Number base converter](number-base.md)
- [ASCII reference](ascii.md)
- [MIME / HTTP reference](mime-http.md)
- [SemVer calculator](semver.md)
- [chmod calculator](chmod.md)
- [IPv4 / CIDR calculator](ipv4-cidr.md)
- [CSV workspace](csv.md)

## Text

- [Text counts](counts.md)
- [Case conversion](case.md)
- [Text cleanup](cleanup.md)
- [Whitespace Visualizer](whitespace-visualizer.md)
- [Regex tester](regex.md)
- [Line diff](diff.md)

## Generators

- [UUID v4 / v7](uuid.md)
- [Passwords](password.md)
- [QR generator](qr.md)

## Converters

- [Unit converter](units.md)

## Time

- [Timestamps](timestamp.md)
- [Date Difference](date-difference.md)

## Files

- [File inspector](file-inspector.md)
- [File checksum](file-checksum.md)
- [ZIP creator](zip-create.md)
- [ZIP extractor](zip-extract.md)

## Images

- [Contrast Checker](contrast-checker.md)
- [Image resize](image-resize.md)
- [Image convert](image-convert.md)
- [Image compress](image-compress.md)
- [Image crop](image-crop.md)
- [Image rotate](image-rotate.md)

## Native PDF (server)

- [PDF merge](pdf-merge.md)
- [PDF extract](pdf-extract.md)
- [PDF reorder](pdf-reorder.md)

[Documentation](../README.md)
