# ZIP creator

Creates a flat ZIP from selected/dropped local files, preserving exact names and bytes, including empty files. Caps aggregate input and complete output at 16 MiB each.

## Usage, limits, and caveats

The **ZIP creator** accepts 1-50 selected/dropped individual files with flat names, including Unicode and empty files. Aggregate input and complete ZIP output each have a **16 MiB** cap. The creator preserves exact names and file bytes; duplicate/unsafe names and output-budget failures fail the whole run without renaming, dropping, or truncating inputs. Drops fail closed unless the browser identifies every dropped item as a file; use Open files otherwise. Download requires a separate explicit action.

Creation uses pinned **fflate 0.8.3 (MIT)** streaming DEFLATE inside a same-origin module worker. The worker reads input slices and checks cumulative compressed bytes including all headers against the output cap. Output uses flagged UTF-8 filenames, fixed DOS timestamps of **1980-01-01 00:00**, and Unix regular-file **0644** permissions. It omits original timestamps, permissions, comments, and extra metadata. ZIP headers can make the output larger than the inputs.

[ZIP format, path restrictions, and worker lifecycle](../zip-format.md)

[All tools](README.md) · [Privacy and browser behavior](../privacy.md) · [Shared limits](../limits.md)
