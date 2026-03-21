FROM node:20-alpine AS builder
WORKDIR /app
COPY package.json turbo.json tsconfig.base.json ./
COPY packages/shared ./packages/shared
COPY packages/l4-packaging ./packages/l4-packaging
RUN npm install --workspaces
RUN npm run build --workspace=packages/shared
RUN npm run build --workspace=packages/l4-packaging

FROM node:20-alpine AS runtime
WORKDIR /app
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/packages/shared/package.json ./packages/shared/
COPY --from=builder /app/packages/l4-packaging/dist ./packages/l4-packaging/dist
COPY --from=builder /app/packages/l4-packaging/package.json ./packages/l4-packaging/
COPY --from=builder /app/node_modules ./node_modules

EXPOSE 4004
CMD ["node", "packages/l4-packaging/dist/index.js"]
