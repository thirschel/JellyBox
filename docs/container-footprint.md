# Container footprint

The browser runs the client tools. Keep their dependencies in the Vite build. The container needs one Node process to serve the compiled assets and native PDF API, `tini` as PID 1, and qpdf through `prlimit` during a job.

## What changed

Linux/amd64, Docker Engine 29.8.0 with the containerd image store, Node 24.23.0. Baseline: commit `48a1002`. Both builds used the same Node digest and Compose resource limits.

| Metric | Baseline | Optimized |
| --- | ---: | ---: |
| Uncompressed image layers, MB | 257.4 | 132.3 |
| Gzip-compressed image layers, MB | 88.9 | 51.2 |
| Docker-reported local disk usage, MB | 359 | 184 |
| Idle CPU time over about two minutes | 281 ms in 121 s | 113 ms in 123 s |
| Idle memory, median of five `docker stats` samples | 17.62 MiB | 15.55 MiB |
| Idle tasks including threads | 12 | 9 |
| Node RSS at the last sample | 60.5 MiB | 60.1 MiB |

Image figures use decimal MB. The layer figures sum the `linux/amd64` layers from `docker image save`; they exclude the manifest and image configuration. Local disk usage depends on the image store and shared layers. It does not tell you how many bytes deleting a tag would free.

`native-packaging` installs the pinned Debian tools and prepares a fresh filesystem. The release includes the executable paths listed in `runtime/stage-native-runtime.mjs`, their platform-specific loaders and libraries, notices, and scanner metadata. It has no package manager. Stripping non-runtime symbols reduced the Node binary from 126.9 MB to 108.8 MB; use the unstripped packaging stage for native-symbol debugging. The application adds about 1.5 MB of compiled assets and server code.

The 30-second health check now uses Bash and `cmp` rather than starting V8. Across 100 probes against the same healthy server, the probe processes used **38.0 ms vs. 1.8 ms of CPU per check** (user plus system time). They still check the local HTTP endpoint, status 200 and the exact `ok\n` body, with the same Docker timeout and retry count.

The server uses one V8 background worker for its one-CPU budget. Job deadlines and expiry still have timers; cleanup no longer scans the job map every five seconds when there is nothing to retry. Idle Node RSS changed by less than 1 MiB. The larger savings are in image bytes and CPU, not the resident server heap.

## Repeat the idle comparison

Run this PowerShell block from each revision with a distinct Compose project name. Use the same Docker engine, architecture and limits. Leave the browser closed and submit no jobs while sampling. The CPU counter below requires Linux cgroup v2.

```powershell
$project = "jellybox-audit-after" # use a fresh name for each build
$env:JELLYBOX_HOST_PORT = "0"     # Docker picks an unused loopback port
docker compose -p $project -f .\compose.local.yml up --build --detach --wait
$id = docker compose -p $project -f .\compose.local.yml ps -q jellybox
$image = docker inspect --format '{{.Config.Image}}' $id
docker image ls --tree $image
docker image history $image

function Read-CpuUsec($id) {
    [long](docker exec $id /bin/bash -c 'read -r key usec < /sys/fs/cgroup/cpu.stat; [[ $key == usage_usec ]] && echo "$usec"')
}
Start-Sleep 35
$start = Read-CpuUsec $id
$clock = [Diagnostics.Stopwatch]::StartNew()
foreach ($i in 0..4) {
    docker stats --no-stream --format '{{.MemUsage}}; {{.PIDs}} tasks' $id
    if ($i -lt 4) { Start-Sleep 29 }
}
$cpuMs = ((Read-CpuUsec $id) - $start) / 1000
"$cpuMs ms of CPU over $($clock.Elapsed.TotalSeconds) s"
docker top $id -eo pid,rss,nlwp,args
docker inspect --format '{{.State.Health.Status}}' $id
docker compose -p $project -f .\compose.local.yml down
```

Measure across several probe intervals: a single `0.00%` CPU sample can miss all the work. Docker counts threads in `PIDs`; at rest you should see only tini and Node in `docker top`. Compare Docker's memory figure with process RSS before attributing a change to the Node heap. File-cache accounting, shared mappings and recent PDF jobs affect the readings.

## Checks for the next change

- **Dependencies:** Add build tools to an intermediate stage. Deleting a file in a later layer leaves its bytes in the earlier layer. Keep the final `COPY` list narrow. For a new native executable, update the staging list and check its inventory and licenses. `ldd` cannot discover data files or libraries loaded at runtime: exercise the feature on each architecture you publish.
- **Idle work:** Start subprocesses and timers when a job needs them; clear them on completion and shutdown. An unreferenced interval still wakes the process. Keep health checks meaningful. Lowering the memory, PID or tmpfs ceiling does not save that amount at idle and can break a valid PDF job.
- **Release smoke check:** Use Compose's non-root user, read-only root, private tmpfs and dropped capabilities. Fetch `/`, a hashed asset, `/healthz`, `/third-party-notices.txt`, `/native-notices.txt` and `/native-runtime-inventory.txt`. Merge, extract and reorder synthetic PDFs; download and delete a result. Stop the container and check for `native_stopped` and exit code 0.

To check probe success and failure cases against the image built above, run from the repo root:

```powershell
$probeTest = (Resolve-Path .\tests\native\container-health.mjs).Path
docker run --rm --read-only --cap-drop ALL --security-opt no-new-privileges `
  --mount "type=bind,source=$probeTest,target=/audit/container-health.mjs,readonly" `
  $image node --test /audit/container-health.mjs
```
