# CartScout server + web app in one image.
FROM node:22-bookworm-slim AS build
WORKDIR /app
ENV CI=1 EXPO_NO_TELEMETRY=1
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY apps/app/package.json apps/app/
COPY packages/shared/package.json packages/shared/
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build -w @cartscout/server && npm run build:web

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production PORT=4000 HOST=0.0.0.0 DATA_DIR=/data
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY apps/app/package.json apps/app/
COPY packages/shared/package.json packages/shared/
RUN npm ci --omit=dev -w @cartscout/server --no-audit --no-fund && npm cache clean --force
COPY --from=build /app/server/dist server/dist
COPY --from=build /app/apps/app/dist apps/app/dist
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s CMD ["node", "-e", "fetch('http://127.0.0.1:4000/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "server/dist/server/src/index.js"]
