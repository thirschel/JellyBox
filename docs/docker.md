# Docker

Use Docker with Linux containers and Docker Compose v2 or newer. Run the PowerShell commands below from the repository root.

You can build through the root Compose file or run a prebuilt image with the standalone image example. Both recipes manage the same `jellybox` Compose project and use host port 8080 by default. Choose one recipe at a time.

## Build and run with Compose

Use the root [compose.yaml](../compose.yaml) as the canonical source-build recipe:

```powershell
$env:JELLYBOX_HOST_PORT = "8080"
docker compose -p jellybox up --build --detach --wait
curl.exe --fail "http://localhost:$env:JELLYBOX_HOST_PORT/healthz"
```

Open `http://localhost:8080`. Choose another unused port through `JELLYBOX_HOST_PORT` if needed.

To stop and remove this project's containers and network:

```powershell
docker compose -p jellybox down
```

## Run a prebuilt image with Compose

The standalone [image example](examples/compose.image.yaml) has no build context or source mounts. It keeps the root Compose file's hardening controls.

Build and tag the runtime image, then start the image example:

```powershell
docker build --target runtime --tag jellybox:local .
$env:JELLYBOX_IMAGE = "jellybox:local"
$env:JELLYBOX_HOST_PORT = "8080"
docker compose -p jellybox -f .\docs\examples\compose.image.yaml up --detach --wait --pull never
curl.exe --fail "http://localhost:$env:JELLYBOX_HOST_PORT/healthz"
```

`--pull never` uses the image you built without attempting a registry pull. The file defaults to `jellybox:local` when you leave `JELLYBOX_IMAGE` unset.

To stop this project:

```powershell
docker compose -p jellybox -f .\docs\examples\compose.image.yaml down
```

After maintainers publish an image, set `$env:JELLYBOX_IMAGE` to the documented image reference. Pull it before using the same startup command:

```powershell
docker compose -p jellybox -f .\docs\examples\compose.image.yaml pull
```

Use a Jellybox runtime image with the entrypoint, health check, and runtime defaults from the [Dockerfile](../Dockerfile).

## Publish a release image

Publish a stable GitHub Release from this repository with a tag such as `v0.1.0`. The [release workflow](../.github/workflows/publish-container.yml) builds `linux/amd64`, runs the image with the hardened Compose settings, and exercises health and native PDF extraction. It then uploads the [matching native sources](native-runtime.md#download-release-sources) before pushing the tested image to `ghcr.io/thirschel/jellybox:0.1.0`. A missing source package or failed check stops publication. Pre-releases are skipped; there is no moving `latest` tag.

GHCR visibility is managed separately. Before making the package public, review the redistributable contents and keep each labeled source artifact available for as long as its image is distributed. Users install the chosen version by setting `JELLYBOX_IMAGE` to its GHCR reference in the Compose example above.

## Network and browser requirements

Both examples publish port 8080 from the container to **127.0.0.1 on the host**. Node listens on port 8080 inside the container. Changing `JELLYBOX_HOST_PORT` does not require changing the internal `PORT`.

Use `localhost` or `127.0.0.1` in your browser. The service accepts Host values for `localhost`, `127.0.0.1`, or `[::1]` with a valid external port; mutations require an Origin that matches that external origin. The Compose examples publish IPv4 loopback, not IPv6.

Keep the loopback binding. Do not publish a LAN or wildcard interface, or place the service behind an unauthenticated reverse proxy. The service and qpdf share one UID and container trust domain. These controls do not provide an Internet-facing or multi-tenant native-code sandbox. Authenticated HTTPS alone would not add native-code isolation; broader exposure needs a separate design.

`localhost` supplies the browser secure context needed for Web Crypto and clipboard features. If your browser lacks a required capability, Jellybox reports an error instead of using weaker randomness or uploading browser-tool inputs.

## Runtime controls

| Control | Setting in both examples |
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

Inspect the source-build project without changing it:

```powershell
docker compose -p jellybox ps
docker compose -p jellybox logs --tail 100 jellybox
```

For the image example, add `-f .\docs\examples\compose.image.yaml` before `ps` or `logs`.

Stopping or restarting the service invalidates in-memory jobs. Treat job files and artifacts as disposable; tmpfs does not provide persistent storage. File removal and tmpfs teardown do not promise secure erasure.

The service pauses processing after filesystem cleanup failures. It resumes queued, consented work after confirming all pending cleanup. If it cannot confirm native-process reaping or a job-creation rollback, investigate and restart the container; do not assume a retry removed the files. See [job lifetime and cleanup](native-runtime.md#job-lifetime-and-cleanup).

## Check Compose configuration

These commands validate configuration without building images or starting containers:

```powershell
docker compose -p jellybox config --quiet
docker compose -p jellybox -f .\docs\examples\compose.image.yaml config --quiet
```

For source builds outside Docker, see [development](development.md).
