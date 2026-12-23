# syntax=docker/dockerfile:1
# Marketa · servidor, web y navegador para dibujar imágenes y videos
FROM node:22-bookworm-slim AS dependencias
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

FROM node:22-bookworm-slim
LABEL org.opencontainers.image.title="Marketa" \
      org.opencontainers.image.description="Agente de marketing: planifica, prepara y publica con confirmación"
RUN apt-get update \
 && apt-get install -y --no-install-recommends chromium fonts-liberation fonts-noto-color-emoji ca-certificates \
 && rm -rf /var/lib/apt/lists/*

# La versión la pasa el workflow de publicación (por ejemplo 1.0.0)
ARG MARKETA_VERSION=dev
ENV NODE_ENV=production \
    CHROME_PATH=/usr/bin/chromium \
    MARKETA_SERVIDOR=1 \
    MARKETA_VERSION=$MARKETA_VERSION

WORKDIR /app
RUN mkdir -p datos marca publicaciones respaldos && chown node:node datos marca publicaciones respaldos
COPY --from=dependencias /app/node_modules ./node_modules
COPY package.json CHANGELOG.md ./
COPY marca-inicial marca-inicial
COPY plantillas plantillas
COPY public public
COPY src src

USER node
EXPOSE 4310
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=5 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:4310/api/salud').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "--no-warnings", "src/server.js"]
