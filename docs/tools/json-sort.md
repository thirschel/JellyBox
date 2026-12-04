# JSON key sorter

Sort decoded object keys recursively by UTF-16 code-unit order. Preserves original number/string tokens and array order; rejects duplicate decoded keys.

## Usage, limits, and caveats

Sorts keys in each object, including objects inside arrays, by decoded UTF-16 code units rather than locale or numeric ordering (`"10"` precedes `"2"`). Array elements retain their order. Output uses two-space indentation and retains each original key/string escape and number token, including `9007199254740993`, `1e400`, and `-0`. Scalar roots and empty containers are valid; empty input is not.

The inclusive limits are **100,000 input UTF-16 code units**, including whitespace, **500,000 complete output code units**, **40 nested containers** (the root container is level 1), and **10,000 value nodes**, including the root; object keys do not count as separate nodes. Oversized runs fail without partial output. Duplicate decoded keys such as `"a"` and `"\u0061"` fail at any depth. Prototype-like names remain inert data. Literal unpaired surrogates fail; escaped spellings such as `"\ud800"` remain lossless JSON tokens.

The bounded token-preserving parser and sorter load when you run this tool. Input/results stay in tab memory, outside network requests, storage, routes, and logs. Copy and `.json` download include the complete sorted document. The JSON formatter/validator keeps its duplicate-preserving behavior.

[All tools](README.md) · [Privacy and browser behavior](../privacy.md) · [Shared limits](../limits.md)
