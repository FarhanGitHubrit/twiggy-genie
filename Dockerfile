FROM node:24.22.0-bookworm-slim@sha256:91acba91b842bec0bf7ea6f5e09c644c7ccad72c4996ed9616d861d1c7cd60d4 AS base
WORKDIR /app

FROM base AS catalog
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl unzip
RUN curl --fail --silent --show-error --location --proto '=https' --retry 2 --max-time 90 \
      https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip \
      --output /tmp/catalog.zip || { echo "Official catalog download failed" >&2; exit 1; }
RUN echo 'c05d33d4d9099778d618b759b38c6c995690047e83b50cb12ba56ad35ce5c68f  /tmp/catalog.zip' | sha256sum --check - \
    || { echo "Official catalog SHA-256 mismatch" >&2; exit 1; }
RUN unzip -q /tmp/catalog.zip twiggy_genie_v1/restaurants.json twiggy_genie_v1/dishes.json -d /app/data

FROM base AS build
COPY package.json package-lock.json ./
RUN npm ci --include=dev --no-audit --no-fund
COPY tsconfig.json ./
COPY src ./src
COPY scripts ./scripts
COPY tests ./tests
RUN npm run build && npm prune --omit=dev --no-audit --no-fund

FROM base AS runtime
ENV NODE_ENV=production
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist/src ./dist/src
COPY --from=build /app/dist/scripts ./dist/scripts
COPY --from=build /app/src ./src
COPY --from=build /app/scripts ./scripts
COPY --from=catalog /app/data ./data
COPY public ./public
COPY package.json package-lock.json railway-start.mjs ./
CMD ["node", "railway-start.mjs"]
