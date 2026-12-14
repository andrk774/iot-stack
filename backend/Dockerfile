# Контекст сборки — корень проекта (нужна папка shared/)
FROM node:22-alpine@sha256:2dcba0c1231f6aeb65339ab6c76a46f4c1e5f697de5a48243abdcbf50edbc498
WORKDIR /app/backend
ENV NODE_ENV=production
COPY --chown=node:node backend/package*.json ./
RUN --mount=type=secret,id=npm_ca \
    if [ -f /run/secrets/npm_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/npm_ca; fi && \
    npm ci --ignore-scripts --omit=dev --no-audit --no-fund && npm cache clean --force
COPY --chown=node:node shared /app/shared
COPY --chown=node:node backend/src ./src
COPY --chown=node:node backend/migrations ./migrations
COPY --chown=node:node backend/scripts ./scripts
USER node
EXPOSE 8000 8001
CMD ["node", "src/index.js"]
