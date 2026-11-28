// Two-way, add-only sync of one linked playlist pair. Nothing is ever removed.
//
// Each run: read both playlists, pair up songs that are the same (remembered pairs first, then
// title/artist/length matching), then add what each side lacks. Apple -> Spotify searches the
// Spotify catalogue. Spotify -> Apple can only use songs already in the Music library; the rest
// are reported so they can be added by hand. Used by the UI buttons, the hourly auto-sync and
// `node server.js sync`; only one sync runs at a time.
const apple = require('./apple');
const spotify = require('./spotify');
const store = require('./store');
const { buildIndex, lookup } = require('./match');

const MISS_TTL = 7 * 24 * 3600 * 1000; // re-check "not on Spotify" songs weekly
const brief = (t) => ({ title: t.title, artist: t.artist, album: t.album, artists: t.artists, dur: t.dur });

let running = false;

async function syncLink(linkId, { dry = false } = {}) {
  if (running) throw new Error('A sync is already running.');
  running = true;
  try {
    return await run(linkId, dry);
  } finally {
    running = false;
  }
}

async function run(linkId, dry) {
  const links = store.load('links', []);
  const link = links.find((l) => l.id === linkId);
  if (!link) throw new Error('Link not found.');
  link.pairs = link.pairs || {}; // Apple track id -> Spotify URI, remembered between runs
  link.misses = link.misses || {};

  // Create whichever side does not exist yet.
  if (!dry) {
    if (!link.appleId) link.appleId = await apple.create(link.name);
    if (!link.spotifyId) link.spotifyId = await spotify.create(link.name);
    store.save('links', links);
  }

  const A = link.appleId ? await apple.tracks(link.appleId) : [];
  const S = link.spotifyId ? await spotify.tracks(link.spotifyId) : [];

  const sByUri = new Map(S.map((s) => [s.uri, s]));
  const usedS = new Set();
  const report = { dry, matched: 0, toSpotify: [], toApple: [], notOnSpotify: [], notInLibrary: [], errors: [] };

  // 1. Pairs we already know about, then fuzzy-match the rest.
  const sIndex = buildIndex(S);
  const unmatchedA = [];
  for (const a of A) {
    const known = link.pairs[a.id];
    if (known && sByUri.has(known)) {
      usedS.add(known);
      report.matched++;
      continue;
    }
    const hit = lookup(sIndex, a, (s) => usedS.has(s.uri));
    if (hit) {
      usedS.add(hit.uri);
      link.pairs[a.id] = hit.uri;
      report.matched++;
    } else {
      unmatchedA.push(a);
    }
  }
  const unmatchedS = S.filter((s) => !usedS.has(s.uri));

  // 2. Apple -> Spotify: search the catalogue for each song Spotify lacks.
  const addUris = [];
  for (const a of unmatchedA) {
    if (link.misses[a.id] && Date.now() - link.misses[a.id] < MISS_TTL) {
      report.notOnSpotify.push(brief(a));
      continue;
    }
    let hit;
    try {
      hit = await spotify.search(a);
    } catch (e) {
      report.errors.push(`Search failed for "${a.title}": ${e.message}`);
      break;
    }
    if (!hit) {
      link.misses[a.id] = Date.now();
      report.notOnSpotify.push(brief(a));
      continue;
    }
    link.pairs[a.id] = hit.uri;
    if (!sByUri.has(hit.uri) && !addUris.includes(hit.uri)) {
      addUris.push(hit.uri);
      report.toSpotify.push(brief(a));
    }
  }
  if (!dry && addUris.length) await spotify.add(link.spotifyId, addUris);

  // 3. Spotify -> Apple: only songs already in the Music library can be added.
  // Smart and Apple-curated playlists cannot be edited, so those links only flow towards Spotify.
  if (unmatchedS.length && !link.appleReadOnly) {
    const inPlaylist = new Set(A.map((a) => a.id));
    const taken = new Set();
    const libIndex = buildIndex((await apple.library()).filter((t) => !inPlaylist.has(t.id)));
    const addIds = [];
    for (const s of unmatchedS) {
      const hit = lookup(libIndex, s, (t) => taken.has(t.id));
      if (hit) {
        taken.add(hit.id);
        addIds.push(hit.id);
        link.pairs[hit.id] = s.uri;
        report.toApple.push(brief(s));
      } else {
        report.notInLibrary.push(brief(s));
      }
    }
    if (!dry && addIds.length) {
      const res = await apple.add(link.appleId, addIds);
      for (const f of res.failed) report.errors.push(`Could not add a song to Apple Music: ${f.error}`);
    }
  }

  if (!dry) {
    link.lastSync = new Date().toISOString();
    link.lastSummary = {
      toSpotify: report.toSpotify.length,
      toApple: report.toApple.length,
      notOnSpotify: report.notOnSpotify.length,
      notInLibrary: report.notInLibrary.length,
    };
    store.save('links', links);
  }
  return report;
}

module.exports = { syncLink };
