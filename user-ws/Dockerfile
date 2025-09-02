FROM oven/bun:1.1.22
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY . .
EXPOSE 8080 9080
CMD ["bun", "run", "index.ts"]


