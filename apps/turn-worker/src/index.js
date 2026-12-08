/**
 * TexIt TURN credentials — a Cloudflare Worker.
 *
 * Peer-to-peer collaboration needs a TURN relay when a direct WebRTC
 * connection is impossible (mobile data / carrier-grade NAT, strict corporate
 * firewalls). Cloudflare Realtime TURN issues short-lived credentials from a
 * TURN key; this Worker keeps the key secret server-side and hands browsers
 * an `iceServers` list:
 *
 *   GET /ice  →  200 { "iceServers": [...], "ttl": 86400 }
 *
 * Only origins listed in ALLOWED_ORIGINS get CORS headers. Room content never
 * passes through this Worker; TURN only relays already end-to-end encrypted
 * WebRTC traffic.
 *
 * Secrets (wrangler secret put …): TURN_KEY_ID, TURN_KEY_API_TOKEN
 * Vars (wrangler.toml):            ALLOWED_ORIGINS, TTL_SECONDS
 */

const CLOUDFLARE_TURN = 'https://rtc.live.cloudflare.com/v1/turn/keys';

function allowedOrigin(request, env) {
  const origin = request.headers.get('Origin') || '';
  const list = (env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return list.includes(origin) ? origin : null;
}

function corsHeaders(origin) {
  return origin
    ? {
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Methods': 'GET, OPTIONS',
        'Access-Control-Max-Age': '86400',
        Vary: 'Origin',
      }
    : { Vary: 'Origin' };
}

function json(body, status, origin) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders(origin) },
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = allowedOrigin(request, env);

    if (request.method === 'OPTIONS') return new Response(null, { status: origin ? 204 : 403, headers: corsHeaders(origin) });
    if (url.pathname === '/' || url.pathname === '/health') return json({ ok: true, service: 'texit-turn' }, 200, origin);
    if (url.pathname !== '/ice' || request.method !== 'GET') return json({ error: 'not found' }, 404, origin);
    // Browsers always send Origin on cross-origin fetches; refuse anything else.
    if (!origin) return json({ error: 'origin not allowed' }, 403, null);
    if (!env.TURN_KEY_ID || !env.TURN_KEY_API_TOKEN) return json({ error: 'TURN key not configured' }, 500, origin);

    const ttl = Math.min(Math.max(Number(env.TTL_SECONDS) || 86400, 600), 172800);
    const res = await fetch(`${CLOUDFLARE_TURN}/${env.TURN_KEY_ID}/credentials/generate-ice-servers`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.TURN_KEY_API_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ttl }),
    });
    if (!res.ok) return json({ error: `cloudflare turn: HTTP ${res.status}` }, 502, origin);
    const data = await res.json();
    const iceServers = Array.isArray(data.iceServers) ? data.iceServers : data.iceServers ? [data.iceServers] : [];
    return json({ iceServers, ttl }, 200, origin);
  },
};
