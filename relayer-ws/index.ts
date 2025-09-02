import 'dotenv/config';
import { createServer } from 'http';
import { WebSocketServer, WebSocket } from 'ws';

interface HeartbeatWebSocket extends WebSocket {
  isAlive?: boolean;
}

const RELAYER_PORT = Number(process.env.RELAYER_PORT ?? 3001);
const RELAYER_METRICS_PORT = Number(process.env.RELAYER_METRICS_PORT ?? 9081);
const HEARTBEAT_INTERVAL_MS = Number(process.env.HEARTBEAT_INTERVAL_MS ?? 30000);

const wss = new WebSocketServer({ port: RELAYER_PORT });

// Metrics
let totalConnections = 0;
let currentConnections = 0;
let messagesRelayed = 0;

const servers: Set<HeartbeatWebSocket> = new Set();

// Heartbeat
const heartbeatInterval = setInterval(() => {
  for (const client of servers) {
    if (client.isAlive === false) {
      try { client.terminate(); } catch {}
      servers.delete(client);
      currentConnections = Math.max(0, currentConnections - 1);
      continue;
    }
    client.isAlive = false;
    try { client.ping(); } catch {}
  }
}, HEARTBEAT_INTERVAL_MS);

wss.on('connection', function connection(ws: HeartbeatWebSocket) {
  totalConnections++;
  currentConnections++;
  servers.add(ws);
  ws.isAlive = true;

  ws.on('pong', () => { ws.isAlive = true; });

  ws.on('error', () => {});

  ws.on('close', () => {
    servers.delete(ws);
    currentConnections = Math.max(0, currentConnections - 1);
  });

  ws.on('message', function message(data: string) {
    messagesRelayed++;
    for (const socket of servers) {
      if (socket.readyState === WebSocket.OPEN) {
        try { socket.send(data); } catch {}
      }
    }
  });
});

// Metrics/health HTTP server
const metricsServer = createServer((req, res) => {
  if (!req.url) { res.statusCode = 400; res.end('bad request'); return; }
  if (req.url.startsWith('/health')) {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ status: 'ok' }));
    return;
  }
  if (req.url.startsWith('/metrics')) {
    const metrics = [
      `relayer_total_connections ${totalConnections}`,
      `relayer_current_connections ${currentConnections}`,
      `relayer_messages_relayed ${messagesRelayed}`
    ].join('\n');
    res.setHeader('Content-Type', 'text/plain');
    res.end(metrics);
    return;
  }
  res.statusCode = 404;
  res.end('not found');
});

metricsServer.listen(RELAYER_METRICS_PORT);
console.log(JSON.stringify({ ts: new Date().toISOString(), svc: 'relayer-ws', event: 'ws_listening', port: RELAYER_PORT }));

function shutdown(): void {
  clearInterval(heartbeatInterval);
  try { metricsServer.close(); } catch {}
  try {
    wss.close(() => {
      for (const client of wss.clients) {
        try { client.terminate(); } catch {}
      }
    });
  } catch {}
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);