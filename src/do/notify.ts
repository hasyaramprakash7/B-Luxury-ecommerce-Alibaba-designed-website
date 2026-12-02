import { pushToDevices } from '../lib/pushsend';
// Live notifications: one Durable Object per user ("u<id>") holding that user's open WebSocket(s),
// one per open tab or app. Anything that creates a notification row also pushes it here, so every open
// page shows it at once (toast, badge, system notification) without polling.
// Uses the WebSocket Hibernation API: idle sockets cost nothing while they wait.
import type { Env } from '../types';

export interface LiveNote { kind: string; body: string; link?: string | null; at?: string }

export class NotifyHubDO implements DurableObject {
  constructor(private state: DurableObjectState, private env: Env) {
    // answer keep-alive pings without waking the object
    this.state.setWebSocketAutoResponse(new WebSocketRequestResponsePair('{"type":"ping"}', '{"type":"pong"}'));
  }

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === '/push' && req.method === 'POST') {
      const note = (await req.json()) as LiveNote;
      const msg = JSON.stringify({ type: 'note', ...note, at: note.at ?? new Date().toISOString() });
      let n = 0;
      for (const ws of this.state.getWebSockets()) { try { ws.send(msg); n++; } catch { /* closing */ } }
      return Response.json({ delivered: n });
    }
    if (req.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response('Expected websocket', { status: 426 });
    const pair = new WebSocketPair();
    this.state.acceptWebSocket(pair[1]);
    pair[1].send(JSON.stringify({ type: 'hello', unread: Number(req.headers.get('x-bl-unread') ?? 0) }));
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  async webSocketMessage() { /* clients only listen; pings are auto-answered */ }
  async webSocketClose(ws: WebSocket, code: number, reason: string) { try { ws.close(code === 1005 ? 1000 : code, reason); } catch { /* closed */ } }
  async webSocketError() { /* the client reconnects */ }
}

/** Push a notification live to every open page of `userId`. Best effort, never throws. */
export async function pushLive(env: Env, userId: number, note: LiveNote): Promise<void> {
  // phones and computers with the app closed get it as a Web Push alert at the same time
  const devices = pushToDevices(env, userId, note).catch(() => 0);
  try {
    if (env.NOTIFY && userId) await env.NOTIFY.get(env.NOTIFY.idFromName('u' + userId)).fetch('https://do/push', {
      method: 'POST', body: JSON.stringify(note), headers: { 'content-type': 'application/json' },
    });
  } catch { /* user offline or DO unavailable: the stored notification still shows later */ }
  await devices;
}
