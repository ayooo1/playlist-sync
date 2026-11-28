#!/usr/bin/env node
// Playlist Sync — keeps linked Apple Music and Spotify playlists matched (two-way, add-only).
//
//   node server.js        Serve the web UI on http://127.0.0.1:8888 and, while running, sync every
//                         linked playlist automatically (hourly by default; see autoSyncMinutes).
//   node server.js sync   Sync every linked playlist once and exit.
//
// Spotify is reached through its Web API; Apple Music through the Music app on this Mac, so this
// only runs on macOS. Environment: PORT (default 8888), NO_OPEN=1 to not open a browser on start.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFile } = require('node:child_process');

const store = require('./lib/store');
const apple = require('./lib/apple');
const spotify = require('./lib/spotify');
const { syncLink } = require('./lib/sync');

const PORT = Number(process.env.PORT || 8888);
const ORIGIN = `http://127.0.0.1:${PORT}`;
const REDIRECT = ORIGIN + '/callback';

function country() {
  const cfg = store.load('config', {});
  if (cfg.country) return cfg.country;
  const m = /[-_]([A-Za-z]{2})\b/.exec(Intl.DateTimeFormat().resolvedOptions().locale);
  return (m ? m[1] : 'us').toLowerCase();
}

function send(res, status, body, headers = {}) {
  const isJson = typeof body !== 'string' && !Buffer.isBuffer(body);
  res.writeHead(status, { 'Content-Type': isJson ? 'application/json' : 'text/html; charset=utf-8', ...headers });
  res.end(isJson ? JSON.stringify(body) : body);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c) => {
      data += c;
      if (data.length > 1e6) reject(new Error('Request too large'));
    });
    req.on('end', () => {
      try { resolve(data ? JSON.parse(data) : {}); } catch (e) { reject(new Error('Bad JSON')); }
    });
    req.on('error', reject);
  });
}

async function route(req, res) {
  const url = new URL(req.url, ORIGIN);
  const p = url.pathname;
  const m = req.method;

  // Only this machine's browser, on this page, may talk to the app.
  if (req.headers.host !== `127.0.0.1:${PORT}`) return send(res, 403, { error: 'Open ' + ORIGIN });
  if (m !== 'GET' && req.headers.origin !== ORIGIN) return send(res, 403, { error: 'Cross-site request refused' });

  if (m === 'GET' && p === '/') {
    return send(res, 200, fs.readFileSync(path.join(__dirname, 'public', 'index.html')));
  }

  if (m === 'GET' && p === '/login') {
    if (!spotify.clientId()) return send(res, 400, 'Add your Spotify client ID first.');
    return send(res, 302, '', { Location: spotify.loginUrl(REDIRECT) });
  }

  if (m === 'GET' && p === '/callback') {
    if (url.searchParams.get('error')) return send(res, 400, 'Spotify said: ' + url.searchParams.get('error').replace(/[^\w ]/g, ''));
    await spotify.finishLogin(url.searchParams.get('code'), url.searchParams.get('state'), REDIRECT);
    return send(res, 302, '', { Location: '/' });
  }

  if (m === 'GET' && p === '/api/state') {
    let user = null;
    let error = null;
    if (spotify.connected()) {
      try { user = (await spotify.me()).display_name || 'connected'; } catch (e) { error = e.message; }
    }
    return send(res, 200, {
      hasClientId: !!spotify.clientId(),
      redirectUri: REDIRECT,
      spotifyUser: user,
      spotifyError: error,
      autoSyncMinutes: autoSyncMinutes(),
      links: store.load('links', []).map(({ pairs, misses, ...l }) => l),
    });
  }

  if (m === 'POST' && p === '/api/config') {
    const { clientId } = await readJson(req);
    if (!/^[0-9a-f]{32}$/i.test((clientId || '').trim())) {
      return send(res, 400, { error: 'That does not look like a Spotify client ID (32 letters and digits).' });
    }
    store.save('config', { ...store.load('config', {}), clientId: clientId.trim() });
    return send(res, 200, { ok: true });
  }

  if (m === 'POST' && p === '/api/disconnect') {
    store.save('spotify', null);
    return send(res, 200, { ok: true });
  }

  if (m === 'GET' && p === '/api/playlists') {
    const [a, s] = await Promise.allSettled([apple.playlists(), spotify.playlists()]);
    return send(res, 200, {
      apple: a.status === 'fulfilled' ? a.value : [],
      spotify: s.status === 'fulfilled' ? s.value : [],
      appleError: a.status === 'rejected' ? a.reason.message : null,
      spotifyError: s.status === 'rejected' ? s.reason.message : null,
    });
  }

  if (m === 'POST' && p === '/api/links') {
    const b = await readJson(req);
    if (!b.appleId && !b.spotifyId) return send(res, 400, { error: 'Pick an existing playlist on at least one side.' });
    if (!b.name) return send(res, 400, { error: 'Missing playlist name.' });
    const links = store.load('links', []);
    const link = {
      id: crypto.randomUUID(),
      name: String(b.name),
      appleId: b.appleId || null,
      appleName: b.appleName || b.name,
      appleReadOnly: !!b.appleReadOnly,
      spotifyId: b.spotifyId || null,
      spotifyName: b.spotifyName || b.name,
    };
    links.push(link);
    store.save('links', links);
    return send(res, 200, link);
  }

  const linkMatch = /^\/api\/links\/([\w-]+)(\/sync)?$/.exec(p);
  if (linkMatch && m === 'DELETE' && !linkMatch[2]) {
    store.save('links', store.load('links', []).filter((l) => l.id !== linkMatch[1]));
    return send(res, 200, { ok: true });
  }
  if (linkMatch && m === 'POST' && linkMatch[2]) {
    return send(res, 200, await syncLink(linkMatch[1], { dry: url.searchParams.get('dry') === '1' }));
  }

  if (m === 'POST' && p === '/api/open-apple') {
    const b = await readJson(req);
    return send(res, 200, await apple.openInCatalog(
      { title: String(b.title || ''), artists: [].concat(b.artists || []).map(String), album: String(b.album || ''), dur: Number(b.dur) || 0 },
      country()));
  }

  send(res, 404, { error: 'Not found' });
}

// Minutes between automatic syncs while the server runs; 0 turns it off (data/config.json: autoSyncMinutes).
function autoSyncMinutes() {
  const v = store.load('config', {}).autoSyncMinutes;
  return Number.isFinite(v) && v >= 0 ? v : 60;
}

async function syncAll() {
  let failed = false;
  for (const l of store.load('links', [])) {
    try {
      const r = await syncLink(l.id);
      console.log(`${new Date().toISOString()} ${l.name}: +${r.toSpotify.length} to Spotify, +${r.toApple.length} to Apple Music, ` +
        `${r.notOnSpotify.length} not on Spotify, ${r.notInLibrary.length} not in Apple library`);
      r.errors.forEach((e) => console.log('  ! ' + e));
    } catch (e) {
      failed = true;
      console.error(`${new Date().toISOString()} ${l.name}: failed — ${e.message}`);
    }
  }
  return !failed;
}

async function headless() {
  if (!store.load('links', []).length) return console.log('No linked playlists yet — run `node server.js` and link some first.');
  process.exit((await syncAll()) ? 0 : 1);
}

function scheduleAutoSync() {
  let last = Date.now();
  // Check once a minute rather than one long timer, so it catches up after the Mac sleeps.
  setInterval(() => {
    const every = autoSyncMinutes();
    if (!every || Date.now() - last < every * 60_000) return;
    last = Date.now();
    if (spotify.connected()) syncAll().catch((e) => console.error('Auto-sync failed: ' + e.message));
  }, 60_000);
}

if (process.argv[2] === 'sync') {
  headless();
} else {
  const server = http.createServer((req, res) => {
    route(req, res).catch((e) => {
      if (!res.headersSent) send(res, 500, { error: e.message });
      else res.end();
    });
  });
  server.requestTimeout = 0; // a big first sync can take a few minutes
  server.listen(PORT, '127.0.0.1', () => {
    console.log(`Playlist Sync running at ${ORIGIN}`);
    if (!process.env.NO_OPEN) execFile('open', [ORIGIN], () => {});
    scheduleAutoSync();
  });
}
