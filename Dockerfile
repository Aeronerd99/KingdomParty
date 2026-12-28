FROM node:26.15.1-slim AS base
WORKDIR /app
RUN npm install --global pnpm@12.30.1
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/engine/package.json packages/engine/
COPY packages/harness/package.json packages/harness/
COPY packages/sdk/package.json packages/sdk/
COPY packages/server/package.json packages/server/
COPY packages/ui/package.json packages/ui/
COPY packages/web/package.json packages/web/

# The pages, and the built-in games packed like any other.
FROM base AS build
RUN pnpm install --frozen-lockfile --filter "@kingdom-party/web..." --filter "@kingdom-party/harness..."
COPY tsconfig.base.json ./
COPY packages packages
COPY games games
RUN pnpm --filter @kingdom-party/web build && node packages/harness/src/kp.ts build

FROM base AS server-deps
RUN pnpm install --frozen-lockfile --prod --filter "@kingdom-party/server..."

FROM node:26.15.1-slim
ENV NODE_ENV=production DATA_DIR=/data GAMES_DIR=/games
WORKDIR /app
COPY --from=server-deps /app ./
COPY LICENSE ./
COPY packages packages
COPY --from=build /app/packages/web/dist packages/web/dist
COPY --from=build /app/dist/games dist/games
# The server runs as an ordinary user, and a new volume copies this folder's owner.
RUN mkdir /data /games && chown node:node /data
VOLUME /data
USER node
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --start-period=10s \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT ?? 8080) + '/healthz').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
# Node runs the TypeScript source directly, so the server has no build step.
CMD ["node", "packages/server/src/main.ts"]
