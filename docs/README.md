# Documentation

Start with the [project README](../README.md) for Docker and source-build quickstarts.

Read these guides on the [GitHub wiki](https://github.com/thirschel/JellyBox/wiki). Keep `docs/` as the source of truth; edit documentation here rather than on the wiki.

## Using Jellybox

- [Tool reference](tools/README.md): one page for each of the 66 tools.
- [MCP for agents](mcp.md): Settings, local HTTP, stdio, and supported tools.
- [Shared limits](limits.md): text budgets, worker deadlines, and measurement units.
- [Privacy and browser behavior](privacy.md): local processing, consented uploads, clipboard, and downloads.
- [File intake and browser requirements](browser-files.md).
- [Image processing](image-processing.md): formats, dimensions, metadata, and fidelity.
- [ZIP constraints](zip-format.md): paths, supported formats, and extraction checks.
- [Native PDF processing](native-pdf.md): consent, fidelity, resource limits, retention, and cleanup.

## Running and developing Jellybox

- [Docker deployment and Compose examples](docker.md).
- [Container footprint](container-footprint.md): image size, idle resource use, and how to repeat the measurements.
- [Source development](development.md).
- [Native runtime versions and notices](native-runtime.md).
- [Architecture and contributor reference](architecture.md).
- [Design system](design-system.md).

## Publishing to the wiki

After merging documentation changes to `master`, clone the wiki beside your repository and publish from the repository root. Use an SSH key with write access to JellyBox:

```powershell
git clone git@github.com:thirschel/JellyBox.wiki.git ..\JellyBox.wiki
npm run docs:wiki -- ..\JellyBox.wiki
git -C ..\JellyBox.wiki add --all
git -C ..\JellyBox.wiki commit -m "Sync documentation from docs"
git -C ..\JellyBox.wiki push
```

For an existing clone, run `git -C ..\JellyBox.wiki pull --ff-only` before generating pages. The command copies Markdown pages, rewrites documentation links for the wiki, and links source files and examples back to `master`. It does not push changes or remove retired wiki pages; remove those pages from the wiki clone before committing.
