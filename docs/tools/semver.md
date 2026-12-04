# SemVer calculator

Strict SemVer 2.0.0 parsing, two-line precedence comparison, and exact major/minor/patch increments. Preserves large numeric components as strings; excludes npm/range evaluation.

## Usage, limits, and caveats

Choose **Parse version**, **Compare two version lines**, or **Increment major/minor/patch**. The parser follows [SemVer 2.0.0](https://semver.org/spec/v2.0.0.html): three decimal core numbers without leading zeros; optional dot-separated ASCII alphanumeric/hyphen prerelease and build identifiers. Numeric prerelease identifiers cannot have leading zeros; build identifiers can. The parser rejects empty identifiers, Unicode lookalikes, `v`/`=` prefixes, npm ranges, coercion, and internal whitespace.

Comparison requires two nonempty versions on separate LF, CRLF, or CR lines. Jellybox trims surrounding ASCII space and U+0009-U+000D at input edges and around each line; internal blank lines or additional versions fail. It compares core numbers and numeric prerelease identifiers exactly by decimal lexemes, applies ASCII order to nonnumeric identifiers, ranks numeric identifiers below nonnumeric ones and prereleases below releases, and ignores build metadata for precedence. Equal precedence does not mean identical version spelling.

An increment adds **one to the selected numeric component**, resets lower components to zero, and drops prerelease/build metadata. For example, patch on `1.2.3-rc.1+007` returns `1.2.4`, not `1.2.3`; major on `1.0.0-beta` returns `2.0.0`. Increments use BigInt. The calculator does not infer API compatibility or choose a release policy.

The JSON retains `version`, `major`, `minor`, and `patch` as strings and `prerelease`/`build` as identifier arrays. Comparison includes parsed `left`/`right`, numeric `precedence` (-1, 0, or 1), `relation` (`<`, `=`, or `>`), and `ignoresBuildMetadata: true`. Increment reports also include the original `input`.

Inclusive limits: **4,096 total input UTF-16 code units**, including whitespace and line endings; **1,024 code units per trimmed version**; **128 ASCII characters per core component or prerelease/build identifier**, including incremented components; and **32,768 complete JSON output code units**. Exceeding a limit fails without rounding or truncation. The core loads only when run; input and inert JSON results stay in tab memory until explicit Copy or `.json` Download, outside storage, routes, logs, and requests.

[All tools](README.md) · [Privacy and browser behavior](../privacy.md) · [Shared limits](../limits.md)
