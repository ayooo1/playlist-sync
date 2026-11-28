// Decides whether two track records from different services are the same song.
// A track is { title, artists: [..], album, dur (seconds) }.

// Words that make a version a genuinely different recording — never stripped.
const KEEP = /\b(live|remix|acoustic|instrumental|demo|karaoke|a ?cappella|unplugged|sped up|slowed|reprise|extended)\b/i;
// Suffix noise after " - " that services add inconsistently.
const NOISE = /(remaster|version|edit|mono|stereo|deluxe|bonus|feat|ft\.|with |from |single|explicit|clean)/i;

function norm(s) {
  return (s || '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[’'`]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function cleanTitle(title) {
  let t = (title || '')
    .replace(/\s*[([]([^)\]]*)[)\]]/g, (m, inner) => (KEEP.test(inner) ? m : ''))
    .replace(/\s+(feat\.?|ft\.?|featuring)\s+.*$/i, '');
  const dash = t.lastIndexOf(' - ');
  if (dash > 0) {
    const suffix = t.slice(dash + 3);
    if (NOISE.test(suffix) && !KEEP.test(suffix)) t = t.slice(0, dash);
  }
  return norm(t) || norm(title);
}

function splitArtists(s) {
  return (s || '')
    .split(/\s*(?:,|;|&|\band\b|\bfeat\.?|\bft\.?|\bfeaturing\b|\bwith\b|\bx\b)\s*/i)
    .map((a) => a.trim())
    .filter(Boolean);
}

function artistsOverlap(a, b) {
  // Re-split so "A & B" stored as one artist still matches ["A", "B"].
  const na = a.artists.flatMap(splitArtists).concat(a.artists).map(norm).filter(Boolean);
  const nb = b.artists.flatMap(splitArtists).concat(b.artists).map(norm).filter(Boolean);
  return na.some((x) => nb.some((y) => x === y || x.includes(y) || y.includes(x)));
}

function score(a, b) {
  if (cleanTitle(a.title) !== cleanTitle(b.title) && norm(a.title) !== norm(b.title)) return 0;
  if (!artistsOverlap(a, b)) return 0;
  let s = 1;
  if (a.dur && b.dur) {
    const d = Math.abs(a.dur - b.dur);
    if (d <= 3) s += 1;
    else if (d <= 10) s += 0.5;
    else if (d > 30) s -= 0.6;
  }
  if (a.album && b.album && cleanTitle(a.album) === cleanTitle(b.album)) s += 0.3;
  return s;
}

const THRESHOLD = 0.9;

function bestMatch(track, candidates, isUsed) {
  let best = null;
  let bestScore = THRESHOLD;
  for (const c of candidates) {
    if (isUsed && isUsed(c)) continue;
    const s = score(track, c);
    if (s > bestScore) {
      best = c;
      bestScore = s;
    }
  }
  return best;
}

// Index a list by cleaned title so large libraries match quickly.
function buildIndex(tracks) {
  const idx = new Map();
  for (const t of tracks) {
    for (const k of new Set([cleanTitle(t.title), norm(t.title)])) {
      if (!idx.has(k)) idx.set(k, []);
      idx.get(k).push(t);
    }
  }
  return idx;
}

function lookup(index, track, isUsed) {
  const cands = new Set([
    ...(index.get(cleanTitle(track.title)) || []),
    ...(index.get(norm(track.title)) || []),
  ]);
  return bestMatch(track, cands, isUsed);
}

module.exports = { norm, cleanTitle, splitArtists, score, bestMatch, buildIndex, lookup };
