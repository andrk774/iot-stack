# Контекст сборки — корень проекта (нужна папка shared/)
FROM node:22-alpine@sha256:2dcba0c1231f6aeb65339ab6c76a46f4c1e5f697de5a48243abdcbf50edbc498
WORKDIR /app/ingest
ENV NODE_ENV=production
COPY --chown=node:node ingest/package*.json ./
RUN --mount=type=secret,id=npm_ca \
    if [ -f /run/secrets/npm_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/npm_ca; fi && \
    npm ci --ignore-scripts --omit=dev --no-audit --no-fund && npm cache clean --force
COPY --chown=node:node shared /app/shared
COPY --chown=node:node ingest/src ./src
# журнал неподтверждённых БД сообщений (том ingest-journal)
RUN mkdir -p /journal && chown node:node /journal
USER node
CMD ["node", "src/index.js"]
