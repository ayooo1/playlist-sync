// Spotify Web API client (PKCE auth, post-February-2026 endpoints).
const crypto = require('node:crypto');
const store = require('./store');
const { cleanTitle, bestMatch } = require('./match');

const SCOPES = 'playlist-read-private playlist-read-collaborative playlist-modify-private playlist-modify-public';
const API = 'https://api.spotify.com/v1';
const TOKEN_URL = 'https://accounts.spotify.com/api/token';

let pending = null; // { state, verifier } for the login in progress

const clientId = () => store.load('config', {}).clientId;
const b64url = (buf) => buf.toString('base64url');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function loginUrl(redirectUri) {
  const verifier = b64url(crypto.randomBytes(48));
  const state = b64url(crypto.randomBytes(16));
  pending = { state, verifier };
  const q = new URLSearchParams({
    client_id: clientId(),
    response_type: 'code',
    redirect_uri: redirectUri,
    code_challenge_method: 'S256',
    code_challenge: b64url(crypto.createHash('sha256').update(verifier).digest()),
    state,
    scope: SCOPES,
  });
  return 'https://accounts.spotify.com/authorize?' + q;
}

async function tokenRequest(params) {
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: clientId(), ...params }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error('Spotify sign-in failed: ' + (body.error_description || body.error || res.status));
    err.code = body.error;
    throw err;
  }
  return body;
}

function saveTokens(t, previous) {
  store.save('spotify', {
    access: t.access_token,
    refresh: t.refresh_token || (previous && previous.refresh),
    expires: Date.now() + t.expires_in * 1000,
  });
}

async function finishLogin(code, state, redirectUri) {
  if (!pending || state !== pending.state) throw new Error('Login state mismatch — start the login again.');
  const { verifier } = pending;
  pending = null;
  saveTokens(await tokenRequest({
    grant_type: 'authorization_code', code, redirect_uri: redirectUri, code_verifier: verifier,
  }));
}

async function accessToken() {
  const t = store.load('spotify', null);
  if (!t) throw new Error('Spotify is not connected.');
  if (Date.now() < t.expires - 60_000) return t.access;
  try {
    saveTokens(await tokenRequest({ grant_type: 'refresh_token', refresh_token: t.refresh }), t);
  } catch (e) {
    if (e.code === 'invalid_grant') {
      store.save('spotify', null);
      throw new Error('Spotify login expired — connect Spotify again.');
    }
    throw e;
  }
  return store.load('spotify').access;
}

async function api(method, pathOrUrl, body) {
  const url = pathOrUrl.startsWith('http') ? pathOrUrl : API + pathOrUrl;
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, {
      method,
      headers: {
        Authorization: 'Bearer ' + (await accessToken()),
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 429 && attempt < 4) {
      const wait = Number(res.headers.get('retry-after') || 2);
      if (wait > 60) throw new Error(`Spotify rate limit reached; try again in ${Math.ceil(wait / 60)} min.`);
      await sleep((wait + 1) * 1000);
      continue;
    }
    if (res.status >= 500 && attempt < 2) {
      await sleep(1500);
      continue;
    }
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch (e) { /* non-JSON body */ }
    if (!res.ok) {
      throw new Error(`Spotify ${method} ${new URL(url).pathname} → ${res.status} ${(data && data.error && data.error.message) || text.slice(0, 120)}`);
    }
    return data;
  }
}

const connected = () => !!store.load('spotify', null);
const me = () => api('GET', '/me');

async function playlists() {
  const user = await me();
  const out = [];
  for (let url = '/me/playlists?limit=50'; url;) {
    const page = await api('GET', url);
    for (const p of page.items || []) {
      if (!p) continue;
      const counter = p.items || p.tracks;
      const mine = p.owner && p.owner.id === user.id;
      if (!mine && !p.collaborative) continue; // contents of other people's playlists are not readable
      out.push({ id: p.id, name: p.name, count: counter ? counter.total : null, writable: true });
    }
    url = page.next;
  }
  return out;
}

function shape(t) {
  return {
    id: t.id,
    uri: t.uri,
    title: t.name,
    artists: (t.artists || []).map((a) => a.name),
    artist: (t.artists || []).map((a) => a.name).join(', '),
    album: (t.album && t.album.name) || '',
    dur: (t.duration_ms || 0) / 1000,
  };
}

async function tracks(playlistId) {
  const out = [];
  for (let url = `/playlists/${playlistId}/items?limit=50`; url;) {
    const page = await api('GET', url);
    for (const entry of page.items || []) {
      const t = entry.item || entry.track;
      if (!t || t.type !== 'track' || entry.is_local || !t.uri) continue;
      out.push(shape(t));
    }
    url = page.next;
  }
  return out;
}

async function create(name) {
  const p = await api('POST', '/me/playlists', {
    name, public: false, description: 'Synced with Apple Music',
  });
  return p.id;
}

async function add(playlistId, uris) {
  for (let i = 0; i < uris.length; i += 100) {
    await api('POST', `/playlists/${playlistId}/items`, { uris: uris.slice(i, i + 100) });
  }
}

async function search(track) {
  const artist = track.artists[0] || '';
  const queries = [
    `track:${cleanTitle(track.title)} artist:${artist}`,
    `${track.title} ${artist}`,
  ];
  for (const q of queries) {
    const res = await api('GET', '/search?type=track&limit=10&q=' + encodeURIComponent(q));
    const hit = bestMatch(track, ((res.tracks && res.tracks.items) || []).filter(Boolean).map(shape));
    if (hit) return hit;
  }
  return null;
}

module.exports = { loginUrl, finishLogin, connected, me, playlists, tracks, create, add, search, clientId };
