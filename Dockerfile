# syntax=docker/dockerfile:1
ARG NODE_IMAGE=node:26.12-trixie-slim

FROM ${NODE_IMAGE} AS web
WORKDIR /app/web
COPY web/package.json web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY web/ ./
# web/src/lib imports these types from the server tree; without them the type check fails. Both files import nothing.
COPY server/src/hosting-protocol.ts /app/server/src/hosting-protocol.ts
COPY server/src/locale.ts /app/server/src/locale.ts
COPY docs/store/privacy.md /app/docs/store/privacy.md
RUN npm run build

FROM ${NODE_IMAGE} AS deps
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

FROM ${NODE_IMAGE}
# firefox-esr/xvfb/x11vnc/websockify serve the in-page Google login; the Playwright
# Firefox build (installed below with its system libraries) does the headless collection.
RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates firefox-esr xvfb x11vnc websockify fonts-noto-cjk tini \
    && rm -rf /var/lib/apt/lists/*
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
RUN npx playwright install --with-deps firefox && rm -rf /var/lib/apt/lists/* /root/.npm
COPY server/src ./server/src
COPY mobile/demo-server.mjs ./mobile/demo-server.mjs
COPY server/test/helpers.ts ./server/test/helpers.ts
COPY server/test/fixtures/account-2026-11.html ./server/test/fixtures/account-2026-11.html
COPY --from=web /app/web/out ./web/out
RUN mkdir -p /data && chown node:node /data
USER 1000:1000
ENV DATA_DIR=/data LISTEN_ADDR=0.0.0.0:8080 NODE_ENV=production
VOLUME /data
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:'+(process.env.METRICS_ADDR||process.env.LISTEN_ADDR).split(':').pop()+'/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
ENTRYPOINT ["tini", "--", "node", "server/src/cli.ts"]
CMD ["serve"]
