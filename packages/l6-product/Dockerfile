FROM node:20-alpine AS builder
WORKDIR /app
COPY package.json turbo.json tsconfig.base.json ./
COPY packages/shared ./packages/shared
COPY packages/l6-product ./packages/l6-product
RUN npm install --workspaces
RUN npm run build --workspace=packages/shared
RUN npm run build --workspace=packages/l6-product

FROM node:20-alpine AS runtime
WORKDIR /app
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/packages/shared/package.json ./packages/shared/
COPY --from=builder /app/packages/l6-product/dist ./packages/l6-product/dist
COPY --from=builder /app/packages/l6-product/package.json ./packages/l6-product/
COPY --from=builder /app/node_modules ./node_modules

EXPOSE 4006
CMD ["node", "packages/l6-product/dist/index.js"]
