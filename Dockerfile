ARG NODE_IMAGE=node:24-trixie-slim@sha256:83079001d4ca6bf276035aa1c7b819b9542fc87a858a4fdc52ccc014bbf92143

FROM ${NODE_IMAGE} AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY tsconfig*.json vite.config*.ts index.html ./
COPY public ./public
COPY mcp ./mcp
COPY src ./src
COPY shared ./shared
COPY server ./server
RUN npm run build
RUN for package in @modelcontextprotocol/core @modelcontextprotocol/server zod punycode diff entities papaparse yaml; do \
      mkdir -p "/opt/jellybox-mcp-licenses/$package" \
      && cp "node_modules/$package"/LICEN[CS]E* "/opt/jellybox-mcp-licenses/$package/" || exit 1; \
    done

FROM ${NODE_IMAGE} AS native-packaging
ARG NODE_IMAGE
WORKDIR /app
RUN apt-get update \
    && apt-get install --yes --no-install-recommends \
        binutils \
        qpdf=12.2.0-1 \
        libqpdf30=12.2.0-1 \
        util-linux=2.41.5-0+deb13u1 \
        tini=0.19.0-3+b8 \
    && rm -rf /var/lib/apt/lists/*
COPY runtime ./runtime
RUN node runtime/stage-native-runtime.mjs /rootfs "$NODE_IMAGE" \
    && strip --strip-unneeded /rootfs/usr/local/bin/node \
    && getent passwd root node > /rootfs/etc/passwd \
    && getent group root node > /rootfs/etc/group \
    && install -d -o 1000 -g 1000 /rootfs/home/node \
    && install -d -o 1000 -g 1000 -m 0700 /rootfs/run/jellybox-worker \
    && install -d /rootfs/app/runtime \
    && sed 's/\r$//' runtime/start.sh > /rootfs/app/runtime/start.sh \
    && sed 's/\r$//' runtime/healthcheck.sh > /rootfs/app/runtime/healthcheck.sh \
    && install -d -o 1000 -g 1000 -m 0700 /rootfs/var/lib/jellybox/jobs

FROM scratch AS native-base
COPY --from=native-packaging /rootfs/ /
WORKDIR /app
ENV NODE_ENV=production \
    PATH=/usr/local/bin:/usr/bin:/bin \
    PORT=8080 \
    JELLYBOX_BIND=0.0.0.0 \
    JELLYBOX_SPOOL=/var/lib/jellybox/jobs
EXPOSE 8080
USER 1000:1000
RUN ["/usr/bin/tini", "-g", "--", "/bin/sh", "/app/runtime/start.sh", "/usr/bin/prlimit", "--", "/usr/bin/qpdf", "--version"]
RUN ["/usr/local/bin/node", "--version"]
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 CMD ["/bin/bash", "/app/runtime/healthcheck.sh"]
ENTRYPOINT ["/usr/bin/tini", "-g", "--", "/bin/sh", "/app/runtime/start.sh"]
CMD ["node", "--v8-pool-size=1", "--max-old-space-size=96", "build/server/index.js"]

FROM native-base AS runtime
COPY LICENSE ./
COPY --from=build /app/package.json ./
COPY --from=build /app/dist ./dist
COPY --from=build /app/build ./build
COPY --from=build /opt/jellybox-mcp-licenses /opt/jellybox-mcp-licenses
