# Design system

`src/main.tsx` imports local Inter Variable and JetBrains Mono Variable fonts and `src/styles/index.css`. The stylesheet imports `tokens.css`, `base.css`, `components.css`, `shell.css`, `home.css`, `recent.css`, `workspace.css`, `recipes.css`, `json-tree.css`, `files.css`, `images.css`, `csv.css`, `text-lab.css`, `archives.css`, `native-pdf.css`, and `settings.css`, in that order. Layers remain ordered `reset, base, layout, components, responsive`; feature media queries belong in their feature file's `responsive` layer. Shared editor, result, options, and field primitives cover the text tools and recipe builder; JSON trees, crop/rotate previews, and consent-gated native PDF workspaces use the same semantic tokens.

Light tokens live on `:root`; `:root[data-theme="dark"]` overrides the same color roles. App owns the root `data-theme` attribute through `useTheme`, resolving Light, Dark, and live System preferences. Settings styles live in `settings.css` and reuse the same semantic tokens; About reuses its headings, section dividers, action rows, and responsive privacy grid. New styles should use semantic tokens rather than raw colors or legacy aliases. Legacy aliases remain only for compatibility.

## Tokens

All color property names are listed below. Foregrounds prefixed `on-` are intended for their matching surfaces.

| Roles | Custom properties |
| --- | --- |
| Primary | `--color-primary`, `--color-on-primary`, `--color-primary-container`, `--color-on-primary-container` |
| Secondary | `--color-secondary`, `--color-on-secondary`, `--color-secondary-container`, `--color-on-secondary-container` |
| Tertiary | `--color-tertiary`, `--color-on-tertiary`, `--color-tertiary-container`, `--color-on-tertiary-container` |
| Error | `--color-error`, `--color-on-error`, `--color-error-container`, `--color-on-error-container` |
| Background | `--color-background`, `--color-on-background` |
| Surface | `--color-surface`, `--color-surface-dim`, `--color-surface-bright`, `--color-on-surface` |
| Containers | `--color-surface-container-lowest`, `--color-surface-container-low`, `--color-surface-container`, `--color-surface-container-high`, `--color-surface-container-highest` |
| Variant | `--color-surface-variant`, `--color-on-surface-variant` |
| Outline | `--color-outline`, `--color-outline-variant` |
| Inverse | `--color-inverse-surface`, `--color-inverse-on-surface`, `--color-inverse-primary` |

| Scale | Custom properties and values |
| --- | --- |
| Radius | `--radius-sm` 4px; `--radius` 6px; `--radius-md` 10px; `--radius-lg` 14px; `--radius-full` 9999px |
| Spacing | `--space-xs` 4px; `--space-sm` 8px; `--space-md` 16px; `--space-lg` 24px; `--space-xl` 32px; `--space-section` 40px; `--space-page` 24px |
| Families | `--font-sans` Inter Variable with system fallbacks; `--font-mono` JetBrains Mono Variable with Cascadia, SFMono, Consolas, and Liberation Mono fallbacks |
| State motion | `--duration-state` 120ms; `--ease-state` ease-out; `--delay-state` 0ms |
| Enter motion | `--duration-enter` 180ms; `--ease-enter` cubic-bezier(0.2, 0, 0, 1); `--delay-enter` 0ms |
| Exit motion | `--duration-exit` 120ms; `--ease-exit` cubic-bezier(0.3, 0, 1, 1); `--delay-exit` 0ms |
| Tool disclosures | `--duration-disclosure` 420ms; `--ease-disclosure` ease-in-out |
| Text field focus | `--duration-field-focus` 240ms; ease-in-out |

Type sizes and leading use rem units; the table gives their pixel equivalents at the default 16px root size. Tracking is in pixels. Body and UI text use the sans family; code and uppercase metadata use mono.

| Role | Size / leading; weight; tracking | Custom properties |
| --- | --- | --- |
| Display large | 34 / 40; 600; -0.6 | `--text-display-lg`, `--leading-display-lg`, `--weight-display-lg`, `--tracking-display-lg` |
| Display large mobile | 26 / 32; 600; -0.4 | `--text-display-lg-mobile`, `--leading-display-lg-mobile`, `--weight-display-lg-mobile`, `--tracking-display-lg-mobile` |
| Headline large | 22 / 28; 600; -0.3 | `--text-headline-lg`, `--leading-headline-lg`, `--weight-headline-lg`, `--tracking-headline-lg` |
| Headline medium | 16 / 22; 600; -0.1 | `--text-headline-md`, `--leading-headline-md`, `--weight-headline-md`, `--tracking-headline-md` |
| Title medium | 14 / 20; 600; 0 | `--text-title-md`, `--leading-title-md`, `--weight-title-md`, `--tracking-title-md` |
| Body medium | 14 / 20; 400; 0 | `--text-body-md`, `--leading-body-md`, `--weight-body-md`, `--tracking-body-md` |
| Body small | 12 / 18; 400; 0 | `--text-body-sm`, `--leading-body-sm`, `--weight-body-sm`, `--tracking-body-sm` |
| Label large | 13 / 18; 500; 0 | `--text-label-lg`, `--leading-label-lg`, `--weight-label-lg`, `--tracking-label-lg` |
| Label small | 12 / 16; 500; +0.2 | `--text-label-sm`, `--leading-label-sm`, `--weight-label-sm`, `--tracking-label-sm` |
| Mono medium | 13 / 18; 500; 0 | `--text-mono-md`, `--leading-mono-md`, `--weight-mono-md`, `--tracking-mono-md` |

Legacy compatibility aliases resolve against the active theme:

| Alias | Mapping |
| --- | --- |
| `--page` | `--color-surface` |
| `--surface` | `--color-surface-container-lowest` |
| `--sidebar` | `--color-surface-container-low` |
| `--subtle` | `--color-surface-container` |
| `--border` | `--color-outline-variant` |
| `--ink` | `--color-on-surface` |
| `--muted` | `--color-on-surface-variant` |
| `--accent` | `--color-primary` |
| `--accent-hover` | sRGB mix of 90% `--color-primary` and 10% `--color-on-surface` |
| `--accent-soft` | `--color-surface-container` (low-emphasis selection background) |
| `--on-accent` | `--color-on-primary` |
| `--error` | `--color-error` |
| `--error-soft` | `--color-error-container` |
| `--focus` | `--color-primary` |
| `--mono` | `--font-mono` |

WCAG text contrast checks against the reference colors pass AA without changing the palettes:

| Text / background | Light | Dark |
| --- | --- | --- |
| Muted / page, lowest, low, or base container (minimum) | 8.04:1 | 9.61:1 |
| Primary / surface | 6.40:1 | 10.96:1 |
| On-primary / primary | 6.72:1 | 7.78:1 |
| On-primary / primary hover | 7.48:1 | 8.00:1 |
| Minimum across 28 intended foreground/background pairings per theme | 4.54:1 | 4.56:1 |

Text fields and search boxes fade a fixed-width focus ring in and out. Editor and scroll-region rings retain their inset offsets. Tool suites and the mobile Tools menu slide open and closed, reversing from their current height if toggled again. Dialogs and their backdrops fade, and details sections reveal their contents on opening. Reduced motion makes all of these changes immediate.

## Shared primitives

| Classes | Usage |
| --- | --- |
| `.button`, `.button.primary` | Secondary and primary actions, optionally with an inline icon. |
| `.icon-button` | 32×32 icon-only action; supply an accessible label. |
| `.text-button`, `.icon-text` | Low-emphasis action, optionally with an icon. |
| `.chip`, `.chip[aria-pressed="true"]` | Toggle/filter control with explicit selected state. |
| `.status-chip` | Noninteractive status with secondary-colored text, border, and optional icon. |
| `.card`, `.card-interactive` | Bordered content card or linked card. Use real links for navigation. |
| `.section-header` | Wrap an h2/h3; a pseudo-element supplies the trailing rule. |
| `.mono-label` | Small uppercase metadata in the mono family and outline color. |
| `.badge`, `.badge.badge-soon` | Emphasis label or muted Soon badge. Disable the placeholder control separately; CSS does not disable behavior. |
| `.search-field`, `kbd` | Search icon/input/shortcut row and shortcut chip. Label the input. |
| `.field`, `.number-field` | Labelled native input/select and compact numeric variant. |
| `.checkbox`, `.checkbox-group` | Native checkbox label and related fieldset. |
| `.error-message`, `.preference-notice` | Visible errors or storage notices using error-container colors. |
| `.skip-link` | Keyboard-visible bypass link. |

Editor, result, options, and feature class names remain available. Suite disclosures, the jelly cube brand mark, and route-aware status define the shell in `shell.css`. Crop previews use SVG geometry attributes rather than inline styles, to comply with `style-src 'self'`. Contrast Checker reuses the editor/result panels with two labelled text fields, a text-labelled WCAG table, and a sample whose validated opaque colors use SVG fill attributes. Its surrounding labels retain theme-token colors even when the tested pair fails.

## Icons, brand, and font assets

`Icon` exports `IconName` and accepts `{ name, size?: number, filled?: boolean }`. Its default size is 20px; `filled` selects the FILL 1 star for favorites. All other symbols use official Material Symbols Outlined paths at weight 400 / FILL 0, with a `0 -960 960 960` viewBox. Icons are decorative (`aria-hidden`, nonfocusable); the containing control owns its accessible name.

Available names:

```text
arrow, arrow_back, arrow_forward, box, calculate, casino, check, chevron_right,
close, code, content_copy, content_paste, copy, dark_mode, data_object,
description, difference, dock_to_right, download, enhanced_encryption,
expand_more, fingerprint, folder_zip, history, home, http, image, inventory_2,
key, keyboard, light_mode, link, memory, menu, moon, qr_code,
regular_expression, schedule, schema, search, shield, shield_lock, star,
straighten, sun, table_view, tag, text_fields, tune, upload_file, verified_user
```

Legacy aliases are `box` → `inventory_2`, `sun` → `light_mode`, `moon` → `dark_mode`, `arrow` → `arrow_forward`, and `copy` → `content_copy`.

`BrandMark` accepts optional `size` (24 by default) and `className`. Its jelly cube uses `.brand-mark-body`, `.brand-mark-side`, `.brand-mark-lid`, `.brand-mark-shine`, and `.brand-mark-face`, styled with theme tokens in `shell.css`. In both themes the side stays darker than the body, the lid and shine stay lighter, and the face stays dark. The favicon uses the same geometry with fixed colors readable on light and dark tabs.

Both font packages are exact-pinned at 5.3.0. They expose normal variable-weight CSS but no per-subset CSS entry points, so `wght.css` includes their Unicode-ranged subsets without italic or optical-size variants. Browsers request the subsets needed by the displayed text. Vite's `assetsInlineLimit: 0` ensures even tiny font subsets become same-origin files under `/assets`, never CSP-blocked `data:` URLs. The Node service serves `.woff2` as `font/woff2` and permits same-origin fonts with `font-src 'self'`; `connect-src 'self'` permits consented native PDF requests. There are no icon fonts, CDN imports, or runtime font requests to third parties. OFL 1.1 and Apache 2.0 notices ship alongside the existing dependency notices in `public/third-party-notices.txt`.

## Directory metadata

`src/tools/catalog.ts` defines tool identifiers, categories, settings, and these directory exports:

- `CATEGORY_META: Record<Category, { label: string; icon: IconName; tone: 'primary' | 'secondary' | 'tertiary'; blurb: string }>` for suite navigation and descriptions.
- `TOOL_ICONS: Record<ToolId, IconName>` and `TOOL_FORMATS: Record<ToolId, readonly string[]>` for cards and footers.
- `FEATURED_TOOL_IDS: readonly ToolId[]`: `json`, `csv`, `diff`.
- `QUICK_LAUNCH_TOOL_IDS: readonly ToolId[]`: `jwt`, `base64`, `regex`, `timestamp`.

All maps cover the 66 real tools: 63 browser tools and 3 native PDF tools. `Native PDF (server)` has separate category metadata and `PDF · SERVER` format labels. New tools reuse the documented official Material Symbols, including `schema`, `http`, `enhanced_encryption`, and `shield_lock`; no additional icon paths are needed. Presentation metadata must not imply unsupported processing, verification, or file formats. JSONPath Tester labels its child-selector subset and keeps the query separate from the JSON document; both edits invalidate the report. Date Difference uses two labeled ISO date-only text fields, the existing `schedule` icon, and a signed end-minus-start calendar-day result; either date edit invalidates the report and its exports.

## Shell and Home

Whitespace Visualizer keeps the shared editor/result layout. It labels the source as LF-normalized and separates unboxed literal text from boxed SP/TAB/LF/EOF annotations. Repeat counts and dashed trailing-whitespace borders supplement the marker text. Its scrollable read-only region has a keyboard focus stop; source copy/download and the source snapshot disclosure exclude annotations.

- Routes: `/`, `/#`, and `/#home` open Home; `/#about` opens About Jellybox; `/#settings` opens Settings; `/#settings/data` opens Settings at Local data; `/#recent` opens Recent tools; `/#category/<slug>` opens a category overview; `/#<tool-id>` opens a tool; other fragments show "Tool not found". After navigation, focus moves to the page `h1`, or the Local data heading for its direct link.
- Sidebar: `/` focuses **Find a tool**. Type a search, then press `Enter` to open the first visible match, or `Esc` to clear the search. Favorites filters to saved tools. Each suite shows its tool count; the active tool's suite starts expanded. A search or the Favorites filter expands every suite with matches; suites stay toggleable.
- Choose **Shortcuts** in the sidebar or press `?` outside a text field for the keyboard reference, including `Ctrl`/`Cmd` + `Enter` to run a supported text editor. Close it with `Esc` or the Close button to return without leaving the tool or clearing its work.
- Top bar: Home link and catalog-derived suite breadcrumb, a route-aware status chip, and the theme toggle. Home and browser routes show a clickable "Browser · Local only" badge with a short processing popover and a Local data settings link. An anchored fade/slide uses the shared enter/exit timing tokens; reduced motion skips it. Escape, the Close button, clicking outside, leaving focus, or navigation dismisses the popover. Closing removes focus and pointer access immediately, including during the exit transition. Native PDF routes retain the non-interactive "Processed on this server" status and its consent tooltip.
- Home: hero, featured tools, quick launch, and an all-tools directory with a text filter, suite chips, A–Z sorting, and favorite toggles. Counts derive from the catalogs. Browser tools process inputs locally, with optional saved file copies in Settings; the 3 native PDF tools send files to this Jellybox server only after consent. The hero, processing status, and native PDF consent controls distinguish those paths instead of repeating privacy notices in the sidebar and workspace footers.
- Smart Paste runs only when you paste plain text into its box on Home. It inspects the whole paste locally (up to 100,000 UTF-16 code units), not tokens embedded inside other text. JSON containers, recognizable JWTs, and consistent multi-row CSV open their workspaces with the original input; nothing is converted or exported automatically. Flat record arrays that the JSON to CSV tool accepts offer that tool as an alternative. Recognizable malformed JSON or JWT opens unchanged with a diagnostic. JWT recognition does not verify signatures.
- A single CSV row, uneven CSV rows, and a bare ten-digit number offer choices on Home. When no format matches or inspection is skipped for size, the complete paste remains available for a manual choice. The selected tool's own limits still apply. The paste stays in tab memory, never in the URL or browser storage, and Back does not restore it.
- About: replaces Air-Gap Audit in the sidebar utilities with a route-aware link. Shows the package version, MIT and third-party licenses, GitHub source/releases/issue links, and the browser/server data and privacy boundaries without fetching metadata. Manage local data opens Settings at its focused Local data section.
- Settings: live theme controls, opt-in saved original files with reopen/delete actions, Local data with processing/storage explanations and reset, and a link to About. See [saved-file privacy](privacy.md#settings-and-saved-files).
- Recent tools: a newest-first linked list with one entry per opened tool, category icons, and relative last-used times that update each minute and on window focus. Exact dates are available on time tooltips. History persists in local preferences and the Settings reset clears it; inputs and results are excluded. The empty state links to Home. Rows stack their time below the tool name on mobile.
- Placeholder: the "Most used" sort is disabled and marked "Soon". It reads nothing and shows no invented metrics.
- Workspaces: `data-workspace-navigation` routes leaving links through the App-owned navigation-intent provider. ZIP and image work stop and release owned URLs; native PDF work aborts local transport and requests authenticated server cleanup. Unconfirmed cleanup notices remain visible after navigation, including on Home.

[Architecture](architecture.md) · [Documentation](README.md)
