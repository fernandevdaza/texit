import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';

const env = { ALLOWED_ORIGINS: 'https://app.test,http://localhost:5173', TURN_KEY_ID: 'kid', TURN_KEY_API_TOKEN: 'secret', TTL_SECONDS: '3600' };
const req = (path, origin, method = 'GET') => new Request(`https://w.test${path}`, { method, headers: origin ? { Origin: origin } : {} });

test('issues ICE servers to allowed origins', async () => {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init });
    return new Response(JSON.stringify({ iceServers: [{ urls: ['stun:stun.cloudflare.com:3478'] }, { urls: ['turn:turn.cloudflare.com:3478?transport=udp'], username: 'u', credential: 'c' }] }), { status: 201 });
  };
  const res = await worker.fetch(req('/ice', 'https://app.test'), env);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), 'https://app.test');
  const body = await res.json();
  assert.equal(body.iceServers.length, 2);
  assert.equal(body.ttl, 3600);
  assert.match(calls[0].url, /\/keys\/kid\/credentials\/generate-ice-servers$/);
  assert.equal(calls[0].init.headers.Authorization, 'Bearer secret');
});

test('refuses unknown origins and requests without Origin', async () => {
  globalThis.fetch = async () => assert.fail('must not call Cloudflare');
  assert.equal((await worker.fetch(req('/ice', 'https://evil.test'), env)).status, 403);
  assert.equal((await worker.fetch(req('/ice', null), env)).status, 403);
});

test('wraps the legacy single-object response', async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({ iceServers: { urls: ['turn:x'], username: 'u', credential: 'c' } }), { status: 201 });
  const body = await (await worker.fetch(req('/ice', 'http://localhost:5173'), env)).json();
  assert.equal(body.iceServers.length, 1);
});

test('CORS preflight', async () => {
  const ok = await worker.fetch(req('/ice', 'https://app.test', 'OPTIONS'), env);
  assert.equal(ok.status, 204);
  const bad = await worker.fetch(req('/ice', 'https://evil.test', 'OPTIONS'), env);
  assert.equal(bad.status, 403);
});
