## Scalable Stateful Realtime App

Production-ready realtime messaging built with Bun + TypeScript. It has two services:

- `relayer-ws`: Fanout relay that broadcasts messages to all connected relayer clients.
- `user-ws`: Room-based WebSocket server with join/leave/publish, optional relayer fanout, heartbeats, metrics, and graceful shutdown.

### Why this design

- The user service handles end-user connections and room membership.
- The relayer is an optional layer to fan out messages across multiple user-service instances or regions.
- Heartbeats detect dead connections. Metrics and health endpoints make it observable.

### Features

- Room-based pub/sub (join, leave, publish)
- Optional cross-instance fanout via relayer connection
- Heartbeats (ping/pong) and reconnect with exponential backoff (relayer client)
- Structured JSON logs
- Health and Prometheus-style metrics: `/health`, `/metrics`
- Dockerfiles and `docker-compose.yml`
- ESLint + Prettier and strict TS configs

### Requirements

- Bun 1.0+
- Docker (optional)

### Quickstart (Bun)

1) Install deps
```bash
cd relayer-ws && bun install
cd ../user-ws && bun install
```

2) Run relayer (optional but recommended)
```bash
cd ../relayer-ws
bun run index.ts
```

3) Run user service (in a second terminal)
```bash
cd user-ws
# copy env and adjust if needed
cp env.sample .env # Windows: copy env.sample .env
bun run index.ts
```

Defaults:
- user-ws: ws `8080`, metrics `9080`
- relayer-ws: ws `3001`, metrics `9081`

### Docker Compose

```bash
docker compose up --build
```

### Environment variables

user-ws (`user-ws/.env`):
- `USER_WS_PORT` (default: 8080)
- `USER_WS_METRICS_PORT` (default: 9080)
- `HEARTBEAT_INTERVAL_MS` (default: 30000)
- `RELAYER_URL` (optional, e.g. `ws://localhost:3001`)

relayer-ws (`relayer-ws/.env`):
- `RELAYER_PORT` (default: 3001)
- `RELAYER_METRICS_PORT` (default: 9081)
- `HEARTBEAT_INTERVAL_MS` (default: 30000)

Environment samples are provided as `env.sample` in each service.

### Protocol (user-ws)

Client → server (JSON):
- `{ "type": "join_room", "roomId": "room-1" }`
- `{ "type": "leave_room", "roomId": "room-1" }`
- `{ "type": "publish", "roomId": "room-1", "payload": any }`
- `{ "type": "ping" }`

Server → client:
- `{ "type": "joined", "roomId": "room-1" }`
- `{ "type": "left", "roomId": "room-1" }`
- `{ "type": "published", "roomId": "room-1", "delivered": number }`
- `{ "type": "message", "roomId": "room-1", "payload": any }`
- `{ "type": "error", "error": string }`

### Example usage (wscat)

With `wscat` installed:
```bash
wscat -c ws://localhost:8080
> {"type":"join_room","roomId":"room-1"}
> {"type":"publish","roomId":"room-1","payload":{"text":"hello"}}
```

Open a second `wscat` client and join the same room to receive messages.

### Development scripts

In each service directory:
- `bun run index.ts` – start service
- `bun test` – run tests (where present)
- `bun x eslint .` – lint
- `bun x prettier -w .` – format

### Notes

- The relayer is optional. If you do not set `RELAYER_URL` on the user service, it will still work for single-instance setups.


