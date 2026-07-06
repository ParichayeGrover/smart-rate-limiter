# Multi-stage build for the demo example app that consumes smart-rate-limiter.
# The npm package itself doesn't ship as an image — this file exists so you can
# run the full stack (app + Redis + Qdrant) with `docker compose up -d`.

FROM node:20-alpine AS builder
WORKDIR /pkg

COPY package.json package-lock.json* tsconfig*.json ./
COPY scripts ./scripts
COPY src ./src

RUN npm ci --omit=optional --ignore-scripts
RUN npm run build

FROM node:20-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000

# Bring the built library and the example app in.
COPY --from=builder /pkg /pkg
COPY examples/express-basic/package.json ./package.json
COPY examples/express-basic/index.js ./index.js

# Install the example's deps and link the built package.
RUN npm install --omit=dev express \
  && npm install --no-save /pkg

EXPOSE 3000
USER node
CMD ["node", "index.js"]
