# Docker

Use Docker with Linux containers and Docker Compose v2 or newer. Run the PowerShell commands below from the directory containing the Compose file you chose.

## Run on your local network

Use [compose.lan.yaml](../compose.lan.yaml) on a trusted LAN. In Portainer, create a stack on a **Docker Standalone** endpoint and set `JELLYBOX_LAN_IP` to the Docker host's IPv4 address (for example, `192.168.1.125`). The stack uses `ghcr.io/thirschel/jellybox:0.2.1` on `linux/amd64` and `linux/arm64`. `JELLYBOX_HOST_PORT` defaults to `5174`. Open `http://192.168.1.125:5174` from another device on the network.

To try a source build, build once and use the same local image for both services:

```powershell
docker build --target runtime --tag jellybox:lan .
$env:JELLYBOX_IMAGE = "jellybox:lan"
$env:JELLYBOX_LAN_IP = "192.168.1.125"
docker compose -p jellybox-lan -f .\compose.lan.yaml up --detach --wait --pull never
```

The LAN stack runs two containers. Only the web service publishes a port. The PDF worker has no network, no Docker socket, and a private tmpfs for documents. The shared Unix socket lives in a separate 1 MiB tmpfs; the web service mounts it read-only. To opt in to [LAN MCP](mcp.md#enable-http-mcp-on-the-lan), set `JELLYBOX_MCP_TOKEN` in the stack to a connection key of at least 16 characters. Browser Settings cannot read or change it.

Anyone who can reach the port can use the tools and consume the shared PDF job slots. Restrict the port to your trusted LAN using the host firewall. Don't forward it through your router or expose it to the public Internet. HTTP sends PDFs and job access keys unencrypted and does not protect the app page from tampering. Use trusted HTTPS for sensitive data. Tools that need a browser secure context, such as file hashing and clipboard access, may also need HTTPS.

For HTTPS, put a trusted TLS reverse proxy **on the Docker host**, set `JELLYBOX_LAN_IP` to `127.0.0.1`, and set `JELLYBOX_PUBLIC_ORIGIN` to the exact external origin, such as `https://jellybox.example.net` (no trailing slash). Have the proxy preserve the browser's `Host` header and forward to the selected loopback port. The configured origin is used for Host and Origin checks; Jellybox ignores forwarded headers. Configure the proxy or firewall to keep access on the LAN.

## Localhost-only recipes

The following two recipes manage the same `jellybox` Compose project and use host port 8080 by default. Choose one at a time.

### Run a prebuilt image with Compose

Download [compose.yaml](../compose.yaml) to run `ghcr.io/thirschel/jellybox:0.2.1` (`linux/amd64` or `linux/arm64`). The file needs no build context or source mounts. Set `JELLYBOX_IMAGE` to use a different Jellybox image and `JELLYBOX_HOST_PORT` to use a different host port.

```powershell
docker compose -p jellybox up --detach --wait
curl.exe --fail "http://localhost:8080/healthz"
```

Open `http://localhost:8080` (or the host port you set). To run an image you already built and tagged locally, set `JELLYBOX_IMAGE` to that tag and add `--pull never` to `up`.

To stop and remove the containers and network:

```powershell
docker compose -p jellybox down
```

### Build and run with Compose

From a source checkout, use [compose.local.yml](../compose.local.yml) to build the `runtime` target with the same hardening settings:

```powershell
docker compose -p jellybox -f .\compose.local.yml up --build --detach --wait
```

To stop this project:

```powershell
docker compose -p jellybox -f .\compose.local.yml down
```

## Publish a release image

Publish a stable GitHub Release from this repository with a `vMAJOR.MINOR.PATCH` tag. The [release workflow](../.github/workflows/publish-container.yml) builds and exercises health and native PDF extraction on `linux/amd64` and `linux/arm64` (64-bit Raspberry Pi). It uploads the [matching native sources](native-runtime.md#download-release-sources) for each platform before publishing the multi-platform version tag. A missing source package or failed check stops publication. Pre-releases are skipped; there is no moving `latest` tag.

Run the workflow manually before tagging to check both platforms and gather their sources without publishing to GHCR.

GHCR visibility is managed separately. Review the redistributable contents for each release, and keep each labeled source artifact available for as long as its image is distributed. To install a version other than the default, set `JELLYBOX_IMAGE` to its GHCR reference.

## Network and browser requirements

The localhost recipes publish port 8080 from the container to **127.0.0.1 on the host**. Node listens on port 8080 inside the web container. Changing `JELLYBOX_HOST_PORT` does not require changing the internal `PORT`.

In localhost mode, the service accepts Host values for `localhost`, `127.0.0.1`, or `[::1]` with a valid external port; mutations require an Origin that matches. Keep these recipes loopback-only: the web service and qpdf share a container. Use the dedicated LAN stack rather than broadening their port binding.

`localhost` supplies the browser secure context needed for Web Crypto and clipboard features. If your browser lacks a required capability, Jellybox reports an error instead of using weaker randomness or uploading browser-tool inputs.

## Runtime controls

| Control | Localhost service or LAN PDF worker |
| --- | --- |
| Identity and filesystem | UID/GID 1000:1000, read-only root filesystem, image entrypoint with `0077` umask |
| Writable job storage | Private 160 MiB tmpfs at `/var/lib/jellybox/jobs`, mode 0700, UID/GID 1000:1000, `noexec,nosuid,nodev`; no persistent job volume |
| Privileges | Drop all capabilities; enable `no-new-privileges` |
| Processes | 64 PIDs; image-provided `tini` as PID 1 for signal forwarding and orphan reaping; 10-second stop grace period |
| CPU and memory | 1 CPU, 768 MiB memory, equal memory-plus-swap limit to allow no additional swap |
| Node heap | 96 MiB old-space cap through the image's default command |

These settings impose ceilings; they do not guarantee low peak memory. Node's old-space cap does not bound total RSS, native allocations, subprocesses, or tmpfs usage. Do not add a second Compose init process; the image runs `tini`.

See [Container footprint](container-footprint.md) for before/after measurements, the idle benchmark, and what to check before adding runtime dependencies or timers.

The image uses qpdf as its PDF engine, with its linked distribution libraries. It installs no Office suite, Poppler, system font packages, or browser tooling. See [native runtime](native-runtime.md) for the API boundary, job limits, package versions, and license obligations.

## Health and troubleshooting

The image health check verifies a 200 response with the exact body `ok\n` from `/healthz`. `up --wait` waits for container health; the `curl.exe` command also checks access through the published host port.

Inspect the running project without changing it:

```powershell
docker compose -p jellybox ps
docker compose -p jellybox logs --tail 100 jellybox
```

For a localhost source build, add `-f .\compose.local.yml` before `ps` or `logs`. For LAN, use `-p jellybox-lan -f .\compose.lan.yaml` and check both `jellybox` and `pdf-worker` logs. A failed LAN health check can mean the web service cannot reach a ready PDF worker; browser-only pages can still load.

Stopping or restarting the service invalidates in-memory jobs. Treat job files and artifacts as disposable; tmpfs does not provide persistent storage. File removal and tmpfs teardown do not promise secure erasure.

The service pauses processing after filesystem cleanup failures. It resumes queued, consented work after confirming all pending cleanup. If it cannot confirm native-process reaping or a job-creation rollback, investigate and restart the container; do not assume a retry removed the files. See [job lifetime and cleanup](native-runtime.md#job-lifetime-and-cleanup).

## Check Compose configuration

These commands validate configuration without building images or starting containers:

```powershell
docker compose -p jellybox config --quiet
docker compose -p jellybox -f .\compose.local.yml config --quiet
```

For source builds outside Docker, see [development](development.md).
