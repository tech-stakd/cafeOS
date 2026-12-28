import type { Server as HttpServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';

interface ClientMeta {
  ws: WebSocket;
  tenantSlug: string;
  role: string;
}

const clients = new Set<ClientMeta>();

export function setupWebSocket(server: HttpServer) {
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws, req) => {
    const url = new URL(req.url || '/', 'http://localhost');
    const tenantSlug = url.searchParams.get('tenantSlug') || '';
    const role = url.searchParams.get('role') || 'CUSTOMER';

    const meta: ClientMeta = { ws, tenantSlug, role };
    clients.add(meta);

    ws.send(JSON.stringify({ type: 'connected', tenantSlug, role }));

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as { type?: string; tenantSlug?: string; role?: string };
        if (msg.type === 'subscribe' && msg.tenantSlug) {
          meta.tenantSlug = msg.tenantSlug;
          if (msg.role) meta.role = msg.role;
        }
      } catch {
        // ignore malformed frames
      }
    });

    ws.on('close', () => {
      clients.delete(meta);
    });
  });

  return wss;
}

export function broadcastToTenant(
  tenantSlug: string,
  event: { type: string; payload: unknown }
) {
  const serialized = JSON.stringify(event);
  for (const client of clients) {
    if (client.tenantSlug === tenantSlug && client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(serialized);
    }
  }
}
