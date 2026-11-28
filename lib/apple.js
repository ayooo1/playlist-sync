// Apple Music access through the Music app on this Mac (no developer account needed).
const { execFile } = require('node:child_process');
const path = require('node:path');
const { splitArtists, bestMatch } = require('./match');

const SCRIPT = path.join(__dirname, 'music.jxa.js');

function jxa(cmd, arg) {
  const args = ['-l', 'JavaScript', SCRIPT, cmd];
  if (arg) args.push(JSON.stringify(arg));
  return new Promise((resolve, reject) => {
    execFile('osascript', args, { maxBuffer: 512 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        const msg = (stderr || err.message).trim();
        if (/-1743|not authori[sz]ed/i.test(msg)) {
          return reject(new Error(
            'macOS blocked access to the Music app. Allow it in System Settings → Privacy & Security → Automation, then retry.'));
        }
        return reject(new Error('Music app error: ' + msg));
      }
      try {
        resolve(JSON.parse(stdout));
      } catch (e) {
        reject(new Error('Unreadable reply from the Music app: ' + stdout.slice(0, 200)));
      }
    });
  });
}

const shape = (t) => ({ ...t, artists: splitArtists(t.artist) });

module.exports = {
  playlists: () => jxa('playlists'),
  tracks: async (id) => (await jxa('tracks', { id })).map(shape),
  library: async () => (await jxa('library')).map(shape),
  create: async (name) => (await jxa('create', { name })).id,
  add: (id, trackIds) => jxa('add', { id, trackIds }),

  // Find a song in the Apple Music catalogue (public iTunes Search API) and open it in the
  // Music app so it can be added to the library by hand.
  async openInCatalog(track, country) {
    const term = `${track.title} ${track.artists[0] || ''}`.trim();
    let url = `music://music.apple.com/${country}/search?term=${encodeURIComponent(term)}`;
    let found = false;
    try {
      const res = await fetch(
        `https://itunes.apple.com/search?entity=song&limit=10&country=${country}&term=${encodeURIComponent(term)}`);
      if (res.ok) {
        const { results = [] } = await res.json();
        const cands = results.map((r) => ({
          title: r.trackName || '',
          artists: splitArtists(r.artistName || ''),
          album: r.collectionName || '',
          dur: (r.trackTimeMillis || 0) / 1000,
          url: r.trackViewUrl,
        }));
        const hit = bestMatch(track, cands);
        if (hit && hit.url) {
          url = hit.url.replace(/^https:/, 'music:');
          found = true;
        }
      }
    } catch (e) { /* fall back to the search page */ }
    await new Promise((resolve, reject) =>
      execFile('open', [url], (err) => (err ? reject(err) : resolve())));
    return { found };
  },
};
