FROM node:22-bookworm-slim

ENV TZ=Asia/Jakarta \
    PORT=4000 \
    TERMINAL_PORT=4001

RUN apt-get update && apt-get install -y --no-install-recommends \
      git ca-certificates tzdata \
    && ln -snf /usr/share/zoneinfo/$TZ /etc/localtime \
    && echo $TZ > /etc/timezone \
    && rm -rf /var/lib/apt/lists/* \
    && git config --global --add safe.directory /app

WORKDIR /app

COPY package.json package-lock.json ./
COPY server/package.json ./server/package.json
COPY packages/shared/package.json ./packages/shared/package.json
COPY apps/admin-portal/package.json ./apps/admin-portal/package.json
COPY apps/mobile-karyawan/package.json ./apps/mobile-karyawan/package.json

RUN npm ci

COPY . .

RUN npm run build

RUN mkdir -p /app/server/data

ENV NODE_ENV=production

EXPOSE 4000 4001

CMD ["node", "server/src/index.js"]
