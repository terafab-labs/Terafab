FROM node:20-alpine AS builder
WORKDIR /app
COPY package.json turbo.json tsconfig.base.json ./
COPY packages/shared ./packages/shared
COPY packages/l1-infrastructure ./packages/l1-infrastructure
RUN npm install --workspaces
RUN npm run build --workspace=packages/shared
RUN npm run build --workspace=packages/l1-infrastructure

FROM node:20-alpine AS runtime
WORKDIR /app
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/packages/shared/package.json ./packages/shared/
COPY --from=builder /app/packages/l1-infrastructure/dist ./packages/l1-infrastructure/dist
COPY --from=builder /app/packages/l1-infrastructure/package.json ./packages/l1-infrastructure/
COPY --from=builder /app/node_modules ./node_modules

EXPOSE 4001
CMD ["node", "packages/l1-infrastructure/dist/index.js"]
