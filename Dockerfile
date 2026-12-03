ARG NODE_IMAGE=node:24-trixie-slim@sha256:83079001d4ca6bf276035aa1c7b819b9542fc87a858a4fdc52ccc014bbf92143

FROM ${NODE_IMAGE} AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY tsconfig*.json vite.config.ts index.html ./
COPY public ./public
COPY src ./src
COPY shared ./shared
COPY server ./server
RUN npm run build

FROM ${NODE_IMAGE} AS native-base
ARG NODE_IMAGE
WORKDIR /app
RUN apt-get update \
    && apt-get install --yes --no-install-recommends \
        qpdf=12.2.0-1 \
        libqpdf30=12.2.0-1 \
        util-linux=2.41.5-0+deb13u1 \
        tini=0.19.0-3+b8 \
    && rm -rf /var/lib/apt/lists/*
COPY runtime ./runtime
RUN sed -i 's/\r$//' runtime/start.sh \
    && node runtime/generate-native-notices.mjs /opt/jellybox-native "$NODE_IMAGE" \
    && install -d -o 1000 -g 1000 -m 0700 /var/lib/jellybox/jobs
ENV NODE_ENV=production \
    PORT=8080 \
    JELLYBOX_BIND=0.0.0.0 \
    JELLYBOX_SPOOL=/var/lib/jellybox/jobs
EXPOSE 8080
USER 1000:1000
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 CMD ["node", "--max-old-space-size=32", "/app/runtime/healthcheck.mjs"]
ENTRYPOINT ["/usr/bin/tini", "-g", "--", "/bin/sh", "/app/runtime/start.sh"]
CMD ["node", "--max-old-space-size=96", "build/server/index.js"]

FROM native-base AS runtime
USER root
COPY --from=build /app/package.json ./
COPY --from=build /app/dist ./dist
COPY --from=build /app/build ./build
RUN cp /opt/jellybox-native/native-notices.txt dist/native-notices.txt \
    && cp /opt/jellybox-native/native-runtime-inventory.txt dist/native-runtime-inventory.txt \
    && test -s build/server/index.js
USER 1000:1000
