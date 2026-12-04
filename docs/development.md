# Development

Use Node.js 24 to match the production runtime. For browser development, [package.json](../package.json) also accepts Node.js `^22.12.0 || >=24.0.0`.

Run the PowerShell commands below from the repository root.

## Browser development

```powershell
npm ci
npm run dev -- --host 127.0.0.1
```

Open the localhost URL that Vite prints. Vite development and preview serve the browser tools; neither starts nor proxies the native PDF or HTTP MCP service. Use [Docker](docker.md) to work with the full application on Windows or macOS.

## Test and build from source

After installing dependencies with `npm ci`:

```powershell
npm test
npm run build
```

`npm run build` checks the frontend TypeScript project, builds browser assets into `dist`, and compiles the server and shared protocol code into `build`. The server entry point is `build\server\index.js`; compiled shared modules live under `build\shared`.

Preview the browser build:

```powershell
npm run preview -- --host 127.0.0.1
```

Preview does not run the native service. A successful browser build does not verify the Linux qpdf runtime.

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the Vite browser development server |
| `npm run build:client` | Check frontend types and build `dist` |
| `npm run build:server` | Compile the server and shared code into `build` and bundle MCP |
| `npm run build:mcp` | Check and bundle the HTTP and stdio MCP entries into `build/mcp` |
| `npm run build` | Run both builds |
| `npm start` | Start the compiled native service; requires the Linux runtime below |
| `npm run preview` | Preview the browser build through Vite |
| `npm test` | Run Vitest once |
| `npm run test:watch` | Run Vitest in watch mode |

The server uses Node's built-in modules and the bundled MCP SDK; it needs no production npm install or HTTP framework. Keep `package.json` at the repository root for ES module configuration, and start the service there so it can find `dist`.

## Native service development on Linux

Use Linux, Node.js 24, qpdf **12.2.0** at `/usr/bin/qpdf`, and util-linux `prlimit` at `/usr/bin/prlimit`. Startup checks the qpdf version and fails if the native runtime does not meet its requirements. Use Docker on Windows or macOS.

Run these commands in a Linux shell from the repository root:

```sh
npm ci
npm run build
install -d -m 0700 "$HOME/.local/state/jellybox-dev/jobs"
JELLYBOX_SPOOL="$HOME/.local/state/jellybox-dev/jobs" \
  node --max-old-space-size=96 build/server/index.js
```

Open `http://localhost:8080`. This command serves the built browser assets and the same-origin native PDF API from one listener.

| Variable | Standalone default |
| --- | --- |
| `JELLYBOX_BIND` | `127.0.0.1` |
| `PORT` | `8080` |
| `JELLYBOX_SPOOL` | `/var/lib/jellybox/jobs` |

The example overrides the spool with a private directory you own. That directory uses disk, not bounded tmpfs. The standalone command does not apply the container's filesystem, CPU, memory, or process-isolation controls. Use synthetic PDFs for this development path and [Compose](docker.md) to exercise the shipped Linux environment.

The image sets `JELLYBOX_BIND=0.0.0.0` for its internal listener; Compose publishes the port to host loopback. Keep the standalone listener on loopback too. See [native runtime](native-runtime.md) for API guards and cleanup behavior.

## Native runtime packaging check

You can build the runtime packaging stage without compiling the application:

```powershell
docker build --target native-base --tag jellybox-native-base:local .
```

This builds the minimal runtime filesystem, checks Node and qpdf, and includes the notices and inventory from the packaging stage. It does not contain the built application; use the `runtime` target or the root Compose file for a runnable Jellybox image.

Review the [runtime versions and notices](native-runtime.md#versions-and-package-pins) before changing the base image or package pins. Check the inventory from the image you plan to distribute, rather than assuming another build has the same dependency versions or size.
