// GYM KoTo - WebSocket ng ESP32. Hiwalay na Worker; walang public na address.
// Ang main Worker (gymkoto) lang ang nakakatawag dito, pagkatapos nitong i-check ang device key.
import { DurableObject } from 'cloudflare:workers';

const CHUNK = 4000; // pira-piraso ang sagot para magkasya sa ESP32

export class DeviceSocket extends DurableObject {
  async fetch(request) {
    if (new URL(request.url).pathname === '/ring') { // "may kailangan ako, mag-report ka"
      for (const ws of this.ctx.getWebSockets()) { try { ws.send('sync'); } catch (e) {} }
      return new Response('ok');
    }
    if ((request.headers.get('upgrade') || '').toLowerCase() !== 'websocket') return new Response('WebSocket only.', { status: 426 });
    for (const old of this.ctx.getWebSockets()) { try { old.close(1000, 'replaced'); } catch (e) {} }
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server); // hibernation: walang bayad na oras habang tahimik
    server.serializeAttachment({
      key: request.headers.get('x-device-key') || '',
      ip: request.headers.get('cf-connecting-ip') || 'unknown'
    });
    return new Response(null, { status: 101, webSocket: client });
  }

  // Report ng ESP32: ipasa sa main Worker (parehong logic ng dati), ibalik ang sagot.
  async webSocketMessage(ws, message) {
    const who = ws.deserializeAttachment() || {};
    let text;
    try {
      const res = await this.env.MAIN.fetch('https://gymkoto/api/device/sync', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-device-key': who.key, 'cf-connecting-ip': who.ip },
        body: message
      });
      text = res.ok ? await res.text() : JSON.stringify({ ok: false, code: res.status });
    } catch (e) { text = JSON.stringify({ ok: false, code: 500 }); }
    try {
      for (let i = 0; i < text.length; i += CHUNK) ws.send('+' + text.slice(i, i + CHUNK));
      ws.send('.');
    } catch (e) {}
  }

  webSocketClose(ws) { try { ws.close(1000, 'bye'); } catch (e) {} }
}

export default {
  fetch(request, env) { return env.DEVICE.get(env.DEVICE.idFromName('esp32')).fetch(request); }
};
