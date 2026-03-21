FROM node:20-alpine AS builder
WORKDIR /app
COPY package.json turbo.json tsconfig.base.json ./
COPY packages/shared ./packages/shared
COPY packages/l2-design ./packages/l2-design
RUN npm install --workspaces
RUN npm run build --workspace=packages/shared
RUN npm run build --workspace=packages/l2-design

FROM node:20-alpine AS runtime
WORKDIR /app
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/packages/shared/package.json ./packages/shared/
COPY --from=builder /app/packages/l2-design/dist ./packages/l2-design/dist
COPY --from=builder /app/packages/l2-design/package.json ./packages/l2-design/
COPY --from=builder /app/node_modules ./node_modules

EXPOSE 4002
CMD ["node", "packages/l2-design/dist/index.js"]
