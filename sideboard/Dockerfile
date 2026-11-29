# Sideboard 3 add-on image. The build context is the sideboard/ folder, which is
# what the Home Assistant Supervisor uses when it builds on the device.
#
# Two stages: a build stage that makes build/ with pnpm, and a runtime stage on
# the Home Assistant base image that holds Node and build/ and nothing else.
# adapter-node bundles every dependency, so the runtime needs no node_modules.

ARG BUILD_FROM=ghcr.io/home-assistant/base:3.22
ARG NODE_BUILD_IMAGE=node:22.23-alpine

# ---------------------------------------------------------------- build stage
FROM ${NODE_BUILD_IMAGE} AS build

ARG PNPM_VERSION=12.15.0
# No Playwright browsers (test-only), no interactive prompts.
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 \
    CI=true

RUN npm install --global pnpm@${PNPM_VERSION}

WORKDIR /src

# Dependencies first, so the install layer is reused when only source changes.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

COPY . .
# svelte-kit sync writes .svelte-kit/generated, which vite build needs. The
# prepare script does not run under `pnpm build`, so run sync first.
# The diagnostic prints the client env's input; remove once the image builds.
RUN node node_modules/@sveltejs/kit/svelte-kit.js sync \
 && node -e "import('vite').then(async ({createBuilder}) => { const b = await createBuilder({logLevel:'silent'}); for (const [n,e] of Object.entries(b.environments)) console.log('ENV', n, 'input keys:', Object.keys(e.config.build?.rolldownOptions?.input || {}).length); })" \
 && pnpm build

# -------------------------------------------------------------- runtime stage
FROM ${BUILD_FROM} AS runtime

# Node from Alpine plus full ICU data (Spanish and other locales otherwise
# format in English). Both checks fail the build rather than ship wrong output.
RUN apk add --no-cache nodejs icu-data-full \
 && node -e "const [a, b] = process.versions.node.split('.').map(Number); if (a < 22 || (a === 22 && b < 17)) { console.error('Node ' + process.versions.node + ' is older than 22.17'); process.exit(1); }" \
 && node -e "const m = new Intl.DateTimeFormat('es', { month: 'long', timeZone: 'UTC' }).format(0); if (m !== 'enero') { console.error('ICU has no Spanish data: ' + m); process.exit(1); }"

# s6-overlay scrubs the environment before CMD unless told not to: without
# this, SUPERVISOR_TOKEN never reaches the server process.
ENV S6_KEEP_ENV=1 \
    NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8090

WORKDIR /app
COPY --from=build /src/build ./build
COPY --from=build /src/package.json ./package.json

EXPOSE 8090

CMD ["node", "build/index.js"]
