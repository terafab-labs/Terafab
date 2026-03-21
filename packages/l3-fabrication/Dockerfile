FROM node:20-alpine AS builder
WORKDIR /app
COPY package.json turbo.json tsconfig.base.json ./
COPY packages/shared ./packages/shared
COPY packages/l3-fabrication ./packages/l3-fabrication
RUN npm install --workspaces
RUN npm run build --workspace=packages/shared
RUN npm run build --workspace=packages/l3-fabrication

FROM node:20-alpine AS runtime
WORKDIR /app
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/packages/shared/package.json ./packages/shared/
COPY --from=builder /app/packages/l3-fabrication/dist ./packages/l3-fabrication/dist
COPY --from=builder /app/packages/l3-fabrication/package.json ./packages/l3-fabrication/
COPY --from=builder /app/node_modules ./node_modules

EXPOSE 4003
CMD ["node", "packages/l3-fabrication/dist/index.js"]
