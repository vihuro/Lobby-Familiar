# Imagem de produção para Cloud Run.
# O build do front (Vite) gera dist/, que o próprio server.ts serve em NODE_ENV=production.

FROM oven/bun:1 AS build
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY . .
RUN bun run build

FROM oven/bun:1
WORKDIR /app
ENV NODE_ENV=production
# Cloud Run injeta PORT (padrão 8080); o server.ts já lê essa variável.
ENV PORT=8080
COPY --from=build /app /app
EXPOSE 8080
CMD ["bun", "server.ts"]
