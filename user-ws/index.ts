import 'dotenv/config';
import { createServer } from 'http';
import { WebSocketServer, WebSocket } from 'ws';

type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };
type JsonObject = { [key: string]: JsonValue };

interface HeartbeatWebSocket extends WebSocket {
  isAlive?: boolean;
  rooms?: Set<string>;
}

const USER_WS_PORT = Number(process.env.USER_WS_PORT ?? 8080);
const USER_WS_METRICS_PORT = Number(process.env.USER_WS_METRICS_PORT ?? 9080);
const HEARTBEAT_INTERVAL_MS = Number(process.env.HEARTBEAT_INTERVAL_MS ?? 30000);
const RELAYER_URL = process.env.RELAYER_URL || '';

function log(event: string, meta: JsonObject = {}): void {
  const record = {
    ts: new Date().toISOString(),
    svc: 'user-ws',
    event,
    ...meta
  };
  // Structured JSON logging
  console.log(JSON.stringify(record));
}

// In-memory room registry
const rooms: Map<string, Set<HeartbeatWebSocket>> = new Map();

function addSocketToRoom(roomId: string, ws: HeartbeatWebSocket): void {
  if (!rooms.has(roomId)) {
    rooms.set(roomId, new Set());
  }
  rooms.get(roomId)!.add(ws);
  if (!ws.rooms) ws.rooms = new Set();
  ws.rooms.add(roomId);
}

function removeSocketFromRoom(roomId: string, ws: HeartbeatWebSocket): void {
  const set = rooms.get(roomId);
  if (!set) return;
  set.delete(ws);
  if (set.size === 0) rooms.delete(roomId);
  ws.rooms?.delete(roomId);
}

function broadcastToRoom(roomId: string, data: string, exclude?: HeartbeatWebSocket): number {
  const set = rooms.get(roomId);
  if (!set) return 0;
  let sent = 0;
  for (const client of set) {
    if (exclude && client === exclude) continue;
    if (client.readyState === WebSocket.OPEN) {
      client.send(data);
      sent++;
    }
  }
  return sent;
}

const wss = new WebSocketServer({ port: USER_WS_PORT });

// Metrics
let totalConnections = 0;
let currentConnections = 0;
let messagesReceived = 0;
let messagesSent = 0;

// Heartbeat (ping/pong)
const heartbeatInterval = setInterval(() => {
  for (const client of wss.clients) {
    const hb = client as HeartbeatWebSocket;
    if (hb.isAlive === false) {
      try { hb.terminate(); } catch {}
      continue;
    }
    hb.isAlive = false;
    try { hb.ping(); } catch {}
  }
}, HEARTBEAT_INTERVAL_MS);

// Optional relayer client (outbound)
let relayer: WebSocket | null = null;
let relayerReconnectAttempts = 0;

function connectRelayer(): void {
  if (!RELAYER_URL) return;
  try {
    const ws = new WebSocket(RELAYER_URL);
    relayer = ws;
    ws.on('open', () => {
      relayerReconnectAttempts = 0;
      log('relayer_connected', { relayerUrl: RELAYER_URL });
    });
    ws.on('close', () => {
      log('relayer_disconnected', { relayerUrl: RELAYER_URL });
      relayer = null;
      scheduleRelayerReconnect();
    });
    ws.on('error', (err) => {
      log('relayer_error', { message: (err as Error).message });
    });
    ws.on('message', (data) => {
      // Expect relayed messages as JSON: { type: 'relay_publish', roomId, payload }
      try {
        const str = typeof data === 'string' ? data : data.toString('utf8');
        const msg = JSON.parse(str) as JsonObject;
        if (msg.type === 'relay_publish' && typeof msg.roomId === 'string') {
          const payload = JSON.stringify({ type: 'message', roomId: msg.roomId, payload: msg.payload ?? null });
          const delivered = broadcastToRoom(msg.roomId, payload);
          messagesSent += delivered;
          log('relayed_message_broadcast', { roomId: msg.roomId, delivered });
        }
      } catch (e) {
        log('relayer_message_parse_error', { error: (e as Error).message });
      }
    });
  } catch (e) {
    scheduleRelayerReconnect();
  }
}

function scheduleRelayerReconnect(): void {
  if (!RELAYER_URL) return;
  relayerReconnectAttempts++;
  const delay = Math.min(30000, 1000 * Math.pow(2, relayerReconnectAttempts));
  setTimeout(connectRelayer, delay);
}

connectRelayer();

wss.on('connection', function connection(ws: HeartbeatWebSocket) {
  totalConnections++;
  currentConnections++;
  ws.isAlive = true;
  ws.rooms = new Set();

  ws.on('pong', () => { ws.isAlive = true; });

  ws.on('error', (err) => {
    log('socket_error', { message: (err as Error).message });
  });

  ws.on('close', () => {
    currentConnections--;
    // Remove from all rooms
    for (const roomId of ws.rooms!) {
      removeSocketFromRoom(roomId, ws);
    }
  });

  ws.on('message', function message(data) {
    messagesReceived++;
    let msg: JsonObject | null = null;
    try {
      const str = typeof data === 'string' ? data : data.toString('utf8');
      msg = JSON.parse(str) as JsonObject;
    } catch (e) {
      ws.send(JSON.stringify({ type: 'error', error: 'invalid_json' }));
      return;
    }

    const type = String(msg.type || '');
    if (type === 'join_room') {
      const roomId = String(msg.roomId || '');
      if (!roomId) {
        ws.send(JSON.stringify({ type: 'error', error: 'missing_roomId' }));
        return;
      }
      addSocketToRoom(roomId, ws);
      ws.send(JSON.stringify({ type: 'joined', roomId }));
      log('joined_room', { roomId });
      return;
    }

    if (type === 'leave_room') {
      const roomId = String(msg.roomId || '');
      if (!roomId) {
        ws.send(JSON.stringify({ type: 'error', error: 'missing_roomId' }));
        return;
      }
      removeSocketFromRoom(roomId, ws);
      ws.send(JSON.stringify({ type: 'left', roomId }));
      log('left_room', { roomId });
      return;
    }

    if (type === 'publish') {
      const roomId = String(msg.roomId || '');
      if (!roomId) {
        ws.send(JSON.stringify({ type: 'error', error: 'missing_roomId' }));
        return;
      }
      const payload = msg.payload ?? null;
      const out = JSON.stringify({ type: 'message', roomId, payload });
      const delivered = broadcastToRoom(roomId, out, undefined);
      messagesSent += delivered;
      ws.send(JSON.stringify({ type: 'published', roomId, delivered }));
      log('published', { roomId, delivered });
      // Forward to relayer if connected
      if (relayer && relayer.readyState === WebSocket.OPEN) {
        try {
          relayer.send(JSON.stringify({ type: 'relay_publish', roomId, payload }));
        } catch {}
      }
      return;
    }

    if (type === 'ping') {
      ws.send(JSON.stringify({ type: 'pong' }));
      return;
    }

    ws.send(JSON.stringify({ type: 'error', error: 'unknown_type' }));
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
      `user_ws_total_connections ${totalConnections}`,
      `user_ws_current_connections ${currentConnections}`,
      `user_ws_messages_received ${messagesReceived}`,
      `user_ws_messages_sent ${messagesSent}`,
      `user_ws_rooms ${rooms.size}`
    ].join('\n');
    res.setHeader('Content-Type', 'text/plain');
    res.end(metrics);
    return;
  }
  res.statusCode = 404;
  res.end('not found');
});

metricsServer.listen(USER_WS_METRICS_PORT, () => {
  log('metrics_listening', { port: USER_WS_METRICS_PORT });
});

log('ws_listening', { port: USER_WS_PORT });

function shutdown(): void {
  log('shutdown_start');
  clearInterval(heartbeatInterval);
  try { metricsServer.close(); } catch {}
  try {
    wss.close(() => {
      for (const client of wss.clients) {
        try { client.terminate(); } catch {}
      }
      log('shutdown_complete');
      // Allow Bun/Node to exit
    });
  } catch {}
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);