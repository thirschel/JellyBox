# Native runtime

Jellybox serves browser assets and three native PDF tools through one Node.js 24 listener. The native tools use qpdf on that server after an explicit processing action and fresh consent. Browser tools keep their processing in the tab or a browser worker; they do not use a server-processing fallback.

Use the hardened [Docker recipes](docker.md) for the shipped runtime. For a Linux development service, see [development](development.md#native-service-development-on-linux).

## Same-origin static and API boundary

The Node service handles static requests. The runtime image does not include [nginx.conf](../nginx.conf).

The service sets MIME types and security headers for static responses and supports GET and HEAD. Assets use one-year caching; HTML stays uncached. `/healthz` returns status 200, `text/plain`, and the exact body `ok\n`. The Docker health check verifies that response.

Tool routes use URL fragments such as `/#json` and `/#pdf-merge`. Unknown static paths return 404 without an SPA fallback. Native routes live under `/api/native/v1`. Requests to `/api/jobs`, `/api/files`, or unrelated `/api/*` paths return 404. Unknown native routes return 404 after the API request guards pass; a rejected request can fail a guard before routing.

The API supports bounded job creation, upload, run, status, cancellation, and result retrieval. It accepts no arbitrary commands, filenames, or filesystem paths. Each processing attempt uses a fresh bearer capability that the browser keeps in tab memory, outside URLs, cookies, and browser storage. The server keeps the capability's digest.

Native requests must pass Host/Origin checks and carry `X-Jellybox-Native: 1`. Accepted hosts are `localhost`, `127.0.0.1`, or `[::1]` with a valid external port. Mutations require an exact matching Origin, including the external port. The service sends no CORS allowances and does not trust forwarded headers.

The production CSP permits `connect-src 'self'` for intentional same-origin API traffic. Workers use `worker-src 'self'`; scripts, styles, and fonts stay same-origin. The policy also includes `object-src 'none'`, `form-action 'none'`, and `frame-ancestors 'none'`. `img-src 'self' blob:` permits local validated output thumbnails. Browser-tool processing makes no API requests.

## Job lifetime and cleanup

Selecting files or changing options does not start processing. Before each native processing action, you must check fresh consent covering upload, temporary server storage, cleanup limits, and PDF fidelity. Starting an attempt consumes that consent. The client sends document bytes and bounded operation/page descriptors, without client filenames or paths. Download requires a separate explicit action.

| Native job resource | Inclusive limit |
| --- | --- |
| Each input / aggregate input / result | 16 MiB / 32 MiB / 32 MiB |
| Admitted source pages / output pages | 1,000 / 1,000 |
| Global retained or staging job slots / native processes | 2 / 1, shared across tabs and browser profiles |
| Processing deadline | 30 seconds from job creation, including uploads and queue wait; progress does not extend it |
| Completed artifact retention | 5 minutes after completion, unless confirmed cancellation or removal happens first |
| Global payload reservation / dedicated writable spool | At most 128 MiB / 160 MiB tmpfs |

Before accepting bytes, the service reserves space for the inputs and the full output allowance. It removes inputs after processing, discards failed partial output, and expires successful artifacts.

Cancel, Clear, input or option changes, and navigation abort local work and attempt authenticated server cleanup. The service confirms deletion after confirming file removal. If a connection failure prevents confirmation, the UI reports unconfirmed cleanup and explains expiry. It does not claim deletion or secure erasure.

A restart invalidates in-memory jobs. Before admitting new work, the service cleans recognized leftovers that it owns. Neither file removal nor tmpfs teardown guarantees secure erasure.

Filesystem cleanup failures pause processing. The service resumes queued, consented work after confirming all pending cleanup and restores the original cancellation or error status. Unconfirmed native-process reaping or a failed job-creation rollback keeps processing paused. Investigate and restart the container instead of assuming a retry removed its files.

Treat result PDFs as untrusted. Jellybox offers fixed-name attachments with `nosniff` and `no-store`, without PDF previews. Native page assembly does not sanitize, redact, remove all hidden or active content, or prove that a PDF is safe. Open downloaded PDFs if you trust them.

## Runtime isolation limits

The service and qpdf share a UID and container trust domain. The read-only filesystem, private tmpfs, dropped capabilities, and resource limits in [Compose](docker.md#runtime-controls) do not provide an Internet-facing or multi-tenant native-code sandbox. Keep the host port on loopback. Broader exposure needs a separate design; authenticated HTTPS alone does not establish native-code isolation.

The image contains qpdf and its linked distribution libraries. It installs no Office suite, Poppler, system font packages, or browser tooling, and it offers no generic native-command endpoint.

## Versions and package pins

The [Dockerfile](../Dockerfile) pins the official `node:24-trixie-slim` multi-platform index to:

```text
sha256:83079001d4ca6bf276035aa1c7b819b9542fc87a858a4fdc52ccc014bbf92143
```

The recorded Linux/amd64 manifest is `sha256:efb444a6c8b45a1ebdd70974912147dc2be917714174f52334e236aa23c0e3a6`, from the [official image recipe at revision 124c150](https://github.com/nodejs/docker-node/tree/124c15078a1583bc7507428f416af056abb0ee2b/24/trixie-slim). That base contains Node **24.23.0** and Debian **13 (trixie)**.

The Dockerfile pins qpdf/libqpdf30 **12.2.0-1**, util-linux **2.41.5-0+deb13u1** for `prlimit`, and tini **0.19.0-3+b8**, with no recommended packages.

The recorded Linux/amd64 build added ten binary packages to the pinned base:

| Added binary package | Version |
| --- | --- |
| qpdf / libqpdf30 | 12.2.0-1 |
| tini | 0.19.0-3+b8 |
| libgnutls30t64 | 3.8.9-3+deb13u4 |
| libjpeg62-turbo | 1:2.1.5-4 |
| libp11-kit0 | 0.25.5-3 |
| libffi8 | 3.4.8-2 |
| libidn2-0 | 2.3.8-2 |
| libtasn1-6 | 4.20.0-2+deb13u1 |
| libunistring5 | 1.3-2 |

These measurements describe that build. Rebuilds can resolve different transitive Debian dependencies despite the principal package pins. Use the inventory from your own image, update the base and pins for security fixes, and measure that image's size and dependency set.

## Notices and redistribution

Read these files from a running Jellybox container:

| URL | Contents |
| --- | --- |
| `/third-party-notices.txt` | Browser dependency notices, from `public/third-party-notices.txt` |
| `/native-notices.txt` | Exact installed native notice and license bytes, with path/hash delimiters |
| `/native-runtime-inventory.txt` | Installed versions, source references, linked libraries, and notice hashes |

During the image build, `runtime/generate-native-notices.mjs` preserves browser notices byte-for-byte and generates separate native notices and an inventory. You can also inspect the original license files under `/usr/share/doc`, `/usr/share/common-licenses`, and `/usr/local/LICENSE` in the image.

The inventory records installed Debian binary and source versions with versioned source references, inherited Node tooling packages, and Node's bundled component versions. It includes `ldd` output for Node, qpdf, `prlimit`, and tini, plus file-owning packages and SHA-256 hashes of the included notice files. The generator limits notices to 8 MiB and the inventory to 256 KiB.

qpdf's Apache-2.0 label does not cover the whole runtime. Its dependency closure includes GnuTLS, libjpeg-turbo, p11-kit, libidn2, libunistring, libtasn1, nettle/hogweed, GMP, libffi, zlib, glibc, and GCC runtime libraries. `prlimit` also links libsmartcols. The installed copyrights include LGPL/GPL terms and exceptions, IJG/BSD-style terms, and other component licenses. Node uses MIT plus bundled-component notices; tini uses MIT/Expat. Read the exact files and their per-file scopes before assigning license terms to an image.

Source references include the matching [Node 24.23.0 source release](https://nodejs.org/download/release/v24.23.0/node-v24.23.0.tar.xz), the image recipe above, and each Debian source version in the generated inventory, such as [qpdf 12.2.0-1](https://snapshot.debian.org/package/qpdf/12.2.0-1/).

References and notices do not provide legal approval or a complete corresponding-source distribution. Before redistributing an image, assess the applicable licenses, retain notices, and supply corresponding source, Debian patches, build or relinking material, or valid offers where required. A link alone does not establish compliance.

See the [native runtime packaging check](development.md#native-runtime-packaging-check) to build the package-and-notice stage without compiling the application.
