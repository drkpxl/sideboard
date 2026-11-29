# Sideboard 2 add-on image. The build context is the sideboard/ folder, which is
# what the Home Assistant Supervisor uses when it builds on the device.
#
# Two stages: a build stage that makes build/ with pnpm, and a runtime stage on the
# Home Assistant base image that holds Node and build/ and nothing else. adapter-node
# bundles every dependency of this app (package.json has no "dependencies"), so the
# runtime needs no node_modules and no package manager.

# A fixed default: since Supervisor 2026.04 the Supervisor no longer passes BUILD_FROM.
# Alpine 3.22 is the newest Home Assistant base tag whose `nodejs` package is Node 22
# (3.23 and 3.24 ship Node 24, which this project has not been run on).
ARG BUILD_FROM=ghcr.io/home-assistant/base:3.22
ARG NODE_BUILD_IMAGE=node:22.23-alpine

# ---------------------------------------------------------------- build stage
FROM ${NODE_BUILD_IMAGE} AS build

ARG PNPM_VERSION=12.15.0
# No Playwright browsers (the test tooling is a devDependency and the build does not
# use it), and no interactive prompts from pnpm.
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 \
    CI=true

RUN npm install --global pnpm@${PNPM_VERSION}

WORKDIR /src

# Dependencies first, so the install layer is reused when only source changes.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

COPY . .
RUN pnpm build

# -------------------------------------------------------------- runtime stage
FROM ${BUILD_FROM} AS runtime

# Node from Alpine, plus the full ICU data: without icu-data-full, Node formats
# Spanish dates (and any other non-English locale) in English. The two checks fail
# the build instead of shipping an image that is wrong in a way nobody sees at once.
RUN apk add --no-cache nodejs icu-data-full \
 && node -e "const [a, b] = process.versions.node.split('.').map(Number); if (a < 22 || (a === 22 && b < 17)) { console.error('Node ' + process.versions.node + ' is older than 22.17'); process.exit(1); }" \
 && node -e "const m = new Intl.DateTimeFormat('es', { month: 'long', timeZone: 'UTC' }).format(0); if (m !== 'enero') { console.error('ICU has no Spanish data: ' + m); process.exit(1); }"

# The Home Assistant base image starts s6-overlay, whose init scrubs the environment
# before CMD runs unless told not to. Without this, SUPERVISOR_TOKEN never reaches
# the server process. config.yaml sets init: false, which s6-overlay needs.
ENV S6_KEEP_ENV=1 \
    NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8090

WORKDIR /app
COPY --from=build /src/build ./build
# "type": "module" in package.json is what makes build/index.js an ES module.
COPY --from=build /src/package.json ./package.json

EXPOSE 8090

CMD ["node", "build/index.js"]
