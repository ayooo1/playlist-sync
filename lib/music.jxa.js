// Runs inside `osascript -l JavaScript`. Talks to the Music app and prints JSON.
// Usage: osascript -l JavaScript music.jxa.js <command> [jsonArgs]

function bulkTracks(tracks) {
  let names;
  try {
    names = tracks.name();
  } catch (e) {
    return []; // empty playlist
  }
  if (!names || !names.length) return [];
  const artists = tracks.artist();
  const albums = tracks.album();
  const durations = tracks.duration();
  const ids = tracks.persistentID();
  return names.map((name, i) => ({
    id: ids[i],
    title: name || '',
    artist: artists[i] || '',
    album: albums[i] || '',
    dur: durations[i] || 0,
  }));
}

function findPlaylist(music, id) {
  const hits = music.playlists.whose({ persistentID: id });
  if (!hits.length) throw new Error('Apple Music playlist not found: ' + id);
  return hits[0];
}

function listOf(collection, writable) {
  let names;
  try {
    names = collection.name();
  } catch (e) {
    return [];
  }
  const ids = collection.persistentID();
  let kinds = [];
  let smart = [];
  try { kinds = collection.specialKind(); } catch (e) {}
  try { smart = collection.smart(); } catch (e) {}
  const out = [];
  for (let i = 0; i < names.length; i++) {
    if (kinds[i] && kinds[i] !== 'none') continue; // folders, Purchased, etc.
    let count = null;
    try { count = collection[i].tracks.length; } catch (e) {}
    out.push({ id: ids[i], name: names[i], count: count, writable: writable && !smart[i] });
  }
  return out;
}

const handlers = {
  playlists: function (music) {
    return listOf(music.userPlaylists, true).concat(listOf(music.subscriptionPlaylists, false));
  },
  tracks: function (music, arg) {
    return bulkTracks(findPlaylist(music, arg.id).tracks);
  },
  library: function (music) {
    return bulkTracks(music.libraryPlaylists[0].tracks);
  },
  create: function (music, arg) {
    const p = music.UserPlaylist({ name: arg.name }).make();
    return { id: p.persistentID() };
  },
  add: function (music, arg) {
    const pl = findPlaylist(music, arg.id);
    const lib = music.libraryPlaylists[0];
    const added = [];
    const failed = [];
    arg.trackIds.forEach(function (tid) {
      try {
        const t = lib.tracks.whose({ persistentID: tid })[0];
        music.duplicate(t, { to: pl });
        added.push(tid);
      } catch (e) {
        failed.push({ id: tid, error: String(e.message || e) });
      }
    });
    return { added: added, failed: failed };
  },
};

function run(argv) {
  const cmd = argv[0];
  const arg = argv[1] ? JSON.parse(argv[1]) : {};
  if (!handlers[cmd]) throw new Error('unknown command ' + cmd);
  return JSON.stringify(handlers[cmd](Application('Music'), arg));
}
