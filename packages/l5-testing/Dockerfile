FROM node:20-alpine AS builder
WORKDIR /app
COPY package.json turbo.json tsconfig.base.json ./
COPY packages/shared ./packages/shared
COPY packages/l5-testing ./packages/l5-testing
RUN npm install --workspaces
RUN npm run build --workspace=packages/shared
RUN npm run build --workspace=packages/l5-testing

FROM node:20-alpine AS runtime
WORKDIR /app
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/packages/shared/package.json ./packages/shared/
COPY --from=builder /app/packages/l5-testing/dist ./packages/l5-testing/dist
COPY --from=builder /app/packages/l5-testing/package.json ./packages/l5-testing/
COPY --from=builder /app/node_modules ./node_modules

EXPOSE 4005
CMD ["node", "packages/l5-testing/dist/index.js"]
