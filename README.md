# Jellybox

Jellybox is a self-hosted toolbox with **66 tools** for text, structured data, dates, files, colors, images, and PDFs.

**63 tools run in your browser**, keeping processing local. Original file copies can be saved locally through an explicit opt-in in Settings. The **3 native PDF tools** merge, extract, and reorder pages on your Jellybox server after you consent to each upload. Jellybox has no accounts, server database, or telemetry.

Use **Build-A-Tool** to chain text and data transforms and save the recipe under **My Tools** on Home. Recipes stay in the browser profile where you save them; your input and results are not saved.

Text tools, regex, and diff run as you type, after a **300 ms pause**. Generators create values on open and option changes and keep a Generate button for fresh values. Turn on **Settings > Explicit run button** to run these tools by button or Ctrl / Cmd + Enter instead. File-based tools, PDFs, recipes, and inputs or generation batches over 50,000 UTF-16 code units require a button in either mode.

## Run with Docker

From a clone of this repository, use Docker with Linux containers and Docker Compose v2:

```powershell
docker compose -p jellybox up --build --detach --wait
```

Open <http://localhost:8080>. To use another port, set `JELLYBOX_HOST_PORT` before starting Compose. Stop the instance with:

```powershell
docker compose -p jellybox down
```

The supplied Compose file binds to **127.0.0.1 only** and applies resource and privilege limits. Keep it loopback-only: the native PDF service is not an Internet-facing or multi-tenant sandbox.

No registry image exists yet. See [Docker deployment and Compose examples](docs/docker.md) for source-build and local-image setups, health checks, and runtime controls.

## Build from source

Use **Node.js 24**:

```powershell
npm ci
npm run build
```

The build produces browser assets in `dist` and the Node server in `build`. For browser-tool development:

```powershell
npm run dev -- --host 127.0.0.1
```

Open the URL Vite prints. Vite does not start the native PDF or MCP service. Use Docker for the full app, or follow [source development](docs/development.md) to run the Linux service with qpdf.

## Documentation

- [Tool reference](docs/tools/README.md): all 66 tools, their behavior, limits, and caveats.
- [MCP for agents](docs/mcp.md): enable the local endpoint or use stdio.
- [Docker and Compose](docs/docker.md) and [source development](docs/development.md).
- [Privacy and Settings](docs/privacy.md), [browser requirements](docs/browser-files.md), and [native PDF processing](docs/native-pdf.md).
- [Documentation index](docs/README.md): shared limits, architecture, design system, and runtime notices.
