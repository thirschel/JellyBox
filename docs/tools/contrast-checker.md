# Contrast Checker

Compare one opaque sRGB text color with one opaque background color in the **Images** suite (`#contrast-checker`). Enter colors or choose **Use example** to calculate after a 300 ms pause. Turn on **Settings > Explicit run button** to use **Check contrast** instead. Copy and Download require separate actions.

## Input

Enter separate **Foreground hex color** and **Background hex color** values as `#RGB` or `#RRGGBB`, in either hex case. Jellybox expands shorthand and reports uppercase six-digit hex. It trims surrounding ASCII space and U+0009-U+000D. Each field accepts at most **64 raw UTF-16 code units**, including that whitespace. Empty input fails.

Missing `#`, alpha (`#RGBA` or `#RRGGBBAA`), color names, CSS functions, internal whitespace, and Unicode whitespace/lookalikes fail with a foreground/background error. The checker does not parse CSS or composite transparency.

## Calculation and results

The checker uses the [WCAG 2.2 sRGB relative-luminance formula](https://www.w3.org/WAI/WCAG22/Techniques/general/G18): divide each 8-bit channel by 255, linearize at **0.04045**, and weight linear R/G/B by **0.2126 / 0.7152 / 0.0722**. Contrast is `(lighter luminance + 0.05) / (darker luminance + 0.05)`, from **1:1 to 21:1**. Swapping the two colors keeps the ratio and results unchanged.

| Text | AA minimum | AAA minimum |
| --- | --- | --- |
| Normal | 4.5:1 | 7:1 |
| Large | 3:1 | 4.5:1 |

Large text means at least **18 pt (24 CSS px)**, or **14 pt bold (18 2/3 CSS px)**. Equality passes. The checker compares the raw binary64 ratio against these thresholds before rounding the display to two decimal places. For example, `#006FFB` on `#FFFFFF` displays **4.50:1** but **fails normal-text AA**: its raw ratio is about 4.499888087779618.

Results include readable Pass/Fail labels and a color sample. The sample does not measure rendered font size, weight, antialiasing, or your display. This tool checks a single solid text/background pair. It does not scan pages, test non-text UI contrast, handle gradients/images, or establish WCAG conformance; WCAG exceptions and other criteria need separate assessment.

**Copy** and **Download** export the complete JSON report with canonical colors, their relative luminances, the raw `ratio`, the two-decimal `displayRatio`, and four `checks` containing text size, level, minimum ratio, and a `passes` boolean. Expand **JSON report** to select it by hand. Editing either field or choosing **Clear** invalidates the report and download; Clear empties both fields. Leaving the tool clears its pair and results. Inputs/results stay in tab memory, outside storage, routes, logs, and processing requests. Recent retains only the existing tool ID and last-opened timestamp.

[All tools](README.md) · [Privacy and browser behavior](../privacy.md)
