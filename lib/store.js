// Tiny JSON-file persistence in ./data (kept out of git; holds your Spotify tokens).
const fs = require('node:fs');
const path = require('node:path');

const DIR = path.join(__dirname, '..', 'data');

function file(name) {
  return path.join(DIR, name + '.json');
}

function load(name, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file(name), 'utf8'));
  } catch (e) {
    return fallback;
  }
}

function save(name, value) {
  fs.mkdirSync(DIR, { recursive: true, mode: 0o700 });
  const tmp = file(name) + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, file(name));
}

module.exports = { load, save };
