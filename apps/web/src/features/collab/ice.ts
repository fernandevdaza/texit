/**
 * TURN credentials from an "ICE endpoint": a URL returning `{ iceServers, ttl? }`
 * (see apps/turn-worker — a Cloudflare Worker issuing short-lived Cloudflare
 * TURN credentials). A TURN relay is needed when peers can't reach each other
 * directly (mobile data / carrier-grade NAT, strict firewalls); it only relays
 * already end-to-end encrypted traffic.
 *
 * The endpoint comes from Collaboration settings, or from the build
 * (`VITE_TEXIT_ICE_ENDPOINT`) so the published web app works out of the box.
 */

interface CachedIce {
  url: string;
  servers: RTCIceServer[];
  expiresAt: number;
}

let cache: CachedIce | null = null;

/** The ICE endpoint configured at build time (empty when none). */
export const BUILD_ICE_ENDPOINT: string = (import.meta.env?.VITE_TEXIT_ICE_ENDPOINT as string | undefined)?.trim() ?? '';

function sanitize(list: unknown): RTCIceServer[] {
  if (!Array.isArray(list)) return [];
  const out: RTCIceServer[] = [];
  for (const e of list) {
    if (!e || typeof e !== 'object') continue;
    const raw = (e as RTCIceServer).urls;
    const urls = (Array.isArray(raw) ? raw : [raw]).filter((u): u is string => typeof u === 'string' && /^(stun|turns?):/i.test(u));
    if (!urls.length) continue;
    const { username, credential } = e as RTCIceServer;
    out.push({ urls, ...(typeof username === 'string' ? { username } : {}), ...(typeof credential === 'string' ? { credential } : {}) });
  }
  return out;
}

/**
 * Fetch (or reuse cached) ICE servers. Never throws: on failure returns []
 * (collaboration still works on networks that allow direct connections).
 */
export async function fetchIceServers(url: string, opts: { timeoutMs?: number; force?: boolean } = {}): Promise<RTCIceServer[]> {
  const endpoint = url.trim();
  if (!endpoint) return [];
  if (!opts.force && cache && cache.url === endpoint && cache.expiresAt > Date.now()) return cache.servers;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 5000);
  try {
    const res = await fetch(endpoint, { signal: ctrl.signal, credentials: 'omit', cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = (await res.json()) as { iceServers?: unknown; ttl?: unknown };
    const servers = sanitize(body.iceServers);
    const ttl = typeof body.ttl === 'number' && body.ttl > 0 ? body.ttl : 3600;
    // Refresh well before the credentials expire.
    cache = { url: endpoint, servers, expiresAt: Date.now() + Math.max(60, ttl / 2) * 1000 };
    return servers;
  } catch (err) {
    console.warn('[texit/collab] could not fetch TURN credentials', err);
    return [];
  } finally {
    clearTimeout(timer);
  }
}

export interface IceTestResult {
  ok: boolean;
  servers: number;
  /** A relay (TURN) candidate was gathered — the relay works from this network. */
  relay: boolean;
  error?: string;
}

/** Check an endpoint end to end: fetch credentials and gather a TURN relay candidate. */
export async function testIceEndpoint(url: string): Promise<IceTestResult> {
  const servers = await fetchIceServers(url, { force: true });
  if (!servers.length) return { ok: false, servers: 0, relay: false, error: 'no-servers' };
  if (typeof RTCPeerConnection === 'undefined') return { ok: true, servers: servers.length, relay: false };
  const pc = new RTCPeerConnection({ iceServers: servers, iceTransportPolicy: 'relay' });
  try {
    pc.createDataChannel('texit-ice-test');
    const relay = new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(false), 8000);
      pc.onicecandidate = (e) => {
        if (e.candidate && / typ relay /.test(e.candidate.candidate)) {
          clearTimeout(timer);
          resolve(true);
        } else if (!e.candidate) {
          clearTimeout(timer);
          resolve(false);
        }
      };
    });
    await pc.setLocalDescription(await pc.createOffer());
    const ok = await relay;
    return { ok, servers: servers.length, relay: ok, ...(ok ? {} : { error: 'no-relay' }) };
  } finally {
    pc.close();
  }
}
