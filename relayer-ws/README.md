# Realtime Relayer Service

Fanout WebSocket relay with heartbeats, metrics and graceful shutdown.

## Setup

```bash
bun install
cp .env.example .env  # optional
```

## Run

```bash
bun run index.ts
```

## Environment

- `RELAYER_PORT` (default: 3001)
- `RELAYER_METRICS_PORT` (default: 9081)
- `HEARTBEAT_INTERVAL_MS` (default: 30000)

Health: `GET /health`  Metrics: `GET /metrics`
