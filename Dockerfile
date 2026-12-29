# The site on any server with Docker, such as Coolify. See docs/deploy.md.
# Debian and not Alpine: the DuckDB engine needs glibc.
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# The prerendered pages read the published edition, so the build needs the bucket too. NEXT_PUBLIC_SITE_URL stays written in the pages.
ARG NEXT_PUBLIC_SITE_URL ATLAS_BUCKET ATLAS_BUCKET_ENDPOINT ATLAS_BUCKET_KEY_ID ATLAS_BUCKET_SECRET
RUN npm run build && rm -rf .next/cache && npm prune --omit=dev
# The extension of the MCP queries. Without it, the first query downloads it, but only if the folder does not exist.
RUN mkdir /extra && if [ -d .duckdb ]; then mv .duckdb /extra/; fi

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production PORT=3000
# Next.js renews the prerendered pages inside .next.
COPY --from=build --chown=node:node /app/.next ./.next
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/public ./public
COPY --from=build /app/src/assets ./src/assets
COPY --from=build /extra ./
COPY --from=build /app/package.json /app/next.config.ts ./
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD ["node", "-e", "fetch('http://127.0.0.1:' + process.env.PORT + '/robots.txt').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node_modules/.bin/next", "start", "--hostname", "0.0.0.0"]
