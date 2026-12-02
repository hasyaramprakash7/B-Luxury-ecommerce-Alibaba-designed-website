// A4 owns. WebSocket (Hibernation API) chat room, one DO per conversation id.
// The Worker route /ws/chat/:id authenticates + authorises, then forwards the upgrade with trusted x-bl-* headers.
import type { Env } from '../types';

interface Attach { uid: number; name: string }

export class ChatRoomDO implements DurableObject {
  private rate = new Map<number, number[]>();
  constructor(private state: DurableObjectState, private env: Env) {}

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const convId = Number(req.headers.get('x-bl-conv') ?? url.searchParams.get('conv'));
    if (url.pathname === '/broadcast' && req.method === 'POST') {
      // internal call from the Worker (POST fallback path) so live clients see messages sent over HTTP
      const m = await req.json();
      this.broadcast({ type: 'msg', ...(m as object) });
      return new Response('ok');
    }
    if (req.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response('Expected websocket', { status: 426 });
    const uid = Number(req.headers.get('x-bl-uid'));
    if (!Number.isInteger(uid) || uid < 1 || !Number.isInteger(convId)) return new Response('Unauthorized', { status: 401 });
    const name = (req.headers.get('x-bl-name') ?? 'User').slice(0, 80);

    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    this.state.acceptWebSocket(server, [`u${uid}`]);
    server.serializeAttachment({ uid, name } satisfies Attach);
    await this.state.storage.put('conv', convId);

    // history, then presence
    const hist = await this.env.DB.prepare(
      `SELECT m.id, m.sender_id, COALESCE(u.full_name, u.username) AS name, m.body, m.is_inquiry, m.created_at
         FROM messages m JOIN users u ON u.id = m.sender_id WHERE m.conversation_id = ?
        ORDER BY m.id DESC LIMIT 100`).bind(convId).all();
    server.send(JSON.stringify({ type: 'history', messages: hist.results.reverse(), you: uid }));
    this.broadcastPresence();
    return new Response(null, { status: 101, webSocket: client });
  }

  private sockets(exclude?: WebSocket) { return this.state.getWebSockets().filter((w) => w !== exclude); }

  private broadcast(msg: unknown, exclude?: WebSocket) {
    const s = JSON.stringify(msg);
    for (const w of this.sockets(exclude)) { try { w.send(s); } catch { /* closing */ } }
  }

  private broadcastPresence(exclude?: WebSocket) {
    const online = [...new Set(this.sockets(exclude).map((w) => (w.deserializeAttachment() as Attach | null)?.uid).filter(Boolean))];
    this.broadcast({ type: 'presence', online }, exclude);
  }

  async webSocketMessage(ws: WebSocket, data: string | ArrayBuffer) {
    if (typeof data !== 'string' || data.length > 8000) return;
    const me = ws.deserializeAttachment() as Attach | null;
    if (!me) return;
    let m: any;
    try { m = JSON.parse(data); } catch { return; }
    if (m?.type === 'typing') { this.broadcast({ type: 'typing', uid: me.uid, name: me.name }, ws); return; }
    if (m?.type === 'ping') { ws.send('{"type":"pong"}'); return; }
    if (m?.type !== 'msg') return;
    const body = String(m.body ?? '').trim().slice(0, 2000);
    if (!body) return;
    // simple flood guard: 10 msgs / 10s per user (memory only; resets on hibernation which is fine)
    const now = Date.now();
    const hits = (this.rate.get(me.uid) ?? []).filter((t) => now - t < 10_000);
    if (hits.length >= 10) { ws.send(JSON.stringify({ type: 'error', error: 'You are sending messages too quickly.' })); return; }
    hits.push(now); this.rate.set(me.uid, hits);

    const convId = (await this.state.storage.get<number>('conv')) as number;
    const row = await this.env.DB.prepare(
      `INSERT INTO messages (conversation_id, sender_id, body) VALUES (?, ?, ?) RETURNING id, created_at`)
      .bind(convId, me.uid, body).first<{ id: number; created_at: string }>();
    if (!row) return;
    await this.env.DB.prepare(`UPDATE conversations SET last_message_at = datetime('now') WHERE id = ?`).bind(convId).run();
    this.broadcast({ type: 'msg', id: row.id, sender_id: me.uid, name: me.name, body, created_at: row.created_at, is_inquiry: 0 });

    // notify the other party if they are not connected
    try {
      const c = await this.env.DB.prepare(
        `SELECT c.buyer_id, v.user_id AS vendor_user FROM conversations c JOIN vendors v ON v.id = c.vendor_id WHERE c.id = ?`)
        .bind(convId).first<{ buyer_id: number; vendor_user: number }>();
      if (c) {
        const other = me.uid === c.buyer_id ? c.vendor_user : c.buyer_id;
        const online = this.state.getWebSockets(`u${other}`).length > 0;
        if (!online) {
          const link = `/messages/${convId}`;
          const dup = await this.env.DB.prepare('SELECT 1 FROM notifications WHERE user_id = ? AND link = ? AND read = 0').bind(other, link).first();
          if (!dup) await this.env.DB.prepare(`INSERT INTO notifications (user_id, kind, body, link) VALUES (?, 'message', ?, ?)`)
            .bind(other, `New message from ${me.name}`, link).run();
        }
      }
      await this.env.EVENTS.send({ type: 'message.new', conversationId: convId, senderId: me.uid });
    } catch { /* non-fatal */ }
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string) {
    try { ws.close(code === 1005 ? 1000 : code, reason); } catch { /* already closed */ }
    this.broadcastPresence(ws);
  }
  async webSocketError(ws: WebSocket) { this.broadcastPresence(ws); }
}
