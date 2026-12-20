FROM node:24-bookworm-slim
ENV NEXT_TELEMETRY_DISABLED=1
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates python-is-python3 python3 python3-bs4 python3-lxml python3-requests && rm -rf /var/lib/apt/lists/*
RUN npm install --global pnpm@11.25.0
WORKDIR /app
RUN mkdir -p /data && chown node:node /app /data
USER node
COPY --chown=node:node package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=cache,id=maildesk-pnpm,target=/home/node/.local/share/pnpm/store,uid=1000,gid=1000 \
    pnpm install --ignore-scripts --frozen-lockfile --fetch-timeout=300000
COPY --chown=node:node . .
RUN DATABASE_URL=postgresql://build@localhost/build pnpm db:generate && DATABASE_URL=postgresql://build@localhost/build pnpm build
ENV NODE_ENV=production DATA_DIR=/data
CMD ["node","node_modules/next/dist/bin/next","start","-H","0.0.0.0","-p","3000"]
