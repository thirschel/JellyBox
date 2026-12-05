# Jellybox

Jellybox is a self-hosted toolbox with **66 tools** for text, structured data, dates, files, colors, images, and PDFs.

![Jellybox home screen with tool suites, featured tools, and quick launch](docs/assets/jellybox-home.png)

[Browse the documentation wiki](https://github.com/thirschel/JellyBox/wiki) for tool guides, deployment, and privacy details.

**63 tools run in your browser**, keeping processing local. Original file copies can be saved locally through an explicit opt-in in Settings. The **3 native PDF tools** merge, extract, and reorder pages on your Jellybox server after you consent to each upload. Jellybox has no accounts, server database, or telemetry.

Use **Build-A-Tool** to chain text and data transforms and save the recipe under **My Tools** on Home. Recipes stay in the browser profile where you save them; your input and results are not saved.

Text tools, regex, and diff run as you type, after a **300 ms pause**. Generators create values on open and option changes and keep a Generate button for fresh values. Turn on **Settings > Explicit run button** to run these tools by button or Ctrl / Cmd + Enter instead. File-based tools, PDFs, recipes, and inputs or generation batches over 50,000 UTF-16 code units require a button in either mode.

Tool options show up to three short sentences above the input. Expand the limits and format rules for detailed guidance.

## Run with Docker

For a shared Raspberry Pi or Docker host, use the [LAN stack](docs/docker.md#run-on-your-local-network). It serves the browser and PDF tools without sign-in and keeps the PDF worker off the network. Use it only on a trusted LAN; HTTP does not encrypt PDFs in transit.

### Run on this machine only

Save [compose.yaml](compose.yaml) and run this from its directory with Docker Compose v2. It uses the published image for `linux/amd64` or `linux/arm64`; no source checkout is needed.

```powershell
docker compose -p jellybox up --detach --wait
```

Open <http://localhost:8080>. To use another port, set `JELLYBOX_HOST_PORT` before starting Compose. Stop the instance with:

```powershell
docker compose -p jellybox down
```

The localhost Compose files bind to **127.0.0.1 only** and apply resource and privilege limits. [HTTP MCP](docs/mcp.md) can be enabled in Settings for localhost or with an owner-supplied connection key on the LAN.

To build from a source checkout instead, use [compose.local.yml](compose.local.yml):

```powershell
docker compose -p jellybox -f .\compose.local.yml up --build --detach --wait
```

See [Docker deployment](docs/docker.md) for configuration and publishing.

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

Open the URL Vite prints. Vite does not start the native PDF or MCP service. Use Docker for the full app, or follow [source development](https://github.com/thirschel/JellyBox/wiki/development) to run the Linux service with qpdf.

## Documentation

- [Tool reference](https://github.com/thirschel/JellyBox/wiki/Tool-reference): all 66 tools, their behavior, limits, and caveats.
- [MCP for agents](https://github.com/thirschel/JellyBox/wiki/mcp): enable the local endpoint or use stdio.
- [Docker and Compose](https://github.com/thirschel/JellyBox/wiki/docker) and [source development](https://github.com/thirschel/JellyBox/wiki/development).
- [Privacy and Settings](https://github.com/thirschel/JellyBox/wiki/privacy), [browser requirements](https://github.com/thirschel/JellyBox/wiki/browser-files), and [native PDF processing](https://github.com/thirschel/JellyBox/wiki/native-pdf).
- [Documentation wiki](https://github.com/thirschel/JellyBox/wiki): shared limits, architecture, design system, and runtime notices.

Contributors should edit [the documentation source in `docs/`](docs/README.md), then publish a copy to the wiki.
