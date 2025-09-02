# Realtime User Service

Lightweight WebSocket service for room-based messaging with optional relayer fanout, heartbeats, metrics and graceful shutdown.

## Setup

```bash
bun install
cp .env.example .env  # edit ports as needed
```

## Run

```bash
bun run index.ts
```

## Environment

- `USER_WS_PORT` (default: 8080)
- `USER_WS_METRICS_PORT` (default: 9080)
- `HEARTBEAT_INTERVAL_MS` (default: 30000)
- `RELAYER_URL` (optional, e.g. ws://localhost:3001)

## Protocol

Client messages (JSON):
- `{ "type": "join_room", "roomId": "r1" }`
- `{ "type": "leave_room", "roomId": "r1" }`
- `{ "type": "publish", "roomId": "r1", "payload": any }`
- `{ "type": "ping" }`

Server messages:
- `{ "type": "joined", "roomId": "r1" }`
- `{ "type": "left", "roomId": "r1" }`
- `{ "type": "published", "roomId": "r1", "delivered": 2 }`
- `{ "type": "message", "roomId": "r1", "payload": any }`
- `{ "type": "error", "error": string }`

Health: `GET /health`  Metrics: `GET /metrics`
