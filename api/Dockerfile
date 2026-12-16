# Single base image for dev, test and production (norma 1).
# Pinned by digest (docker image inspect, 2026-11-01). Update together with the tag.
ARG NODE_IMAGE=node:26.13.0-alpine@sha256:c6ad9e9c1d80f6eb607c26b4b0a132ff7a2344fad1c78ea3baa2a7d4c8de6d94

# ---------- deps: install and build native addons for Alpine ----------
FROM ${NODE_IMAGE} AS deps
RUN apk add --no-cache python3 make g++ \
 && npm install -g pnpm@12.16.1
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm ci

# ---------- dev: code is bind-mounted; node_modules lives in a named volume ----------
FROM deps AS dev
# Listen on every interface inside the container; compose publishes the port on 127.0.0.1 only.
ENV NODE_ENV=development \
    HOST=0.0.0.0
EXPOSE 8080
CMD ["pnpm", "dev"]

# ---------- prod-deps: production dependencies only ----------
FROM deps AS prod-deps
RUN pnpm ci --prod

# ---------- final: non-root, read-only rootfs (set in compose) ----------
# SPA_DIR is optional: the API mounts the built SPA only when /app/public/index.html exists.
# In production compose mounts the host client folder read-only at /app/public.
FROM ${NODE_IMAGE} AS final
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx \
 && mkdir -p /data /app/public && chown node:node /data
WORKDIR /app
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    TZ=America/Bogota \
    DATA_DIR=/data \
    SPA_DIR=/app/public
COPY --from=prod-deps /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src
COPY drizzle ./drizzle
USER node
EXPOSE 8080
CMD ["node", "--permission", "--allow-addons", "--allow-net", \
     "--allow-fs-read=/app", "--allow-fs-read=/data", "--allow-fs-read=/tmp", \
     "--allow-fs-read=/etc/alpine-release", \
     "--allow-fs-write=/data", "--allow-fs-write=/tmp", \
     "src/main.js"]
