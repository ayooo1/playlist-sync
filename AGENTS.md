# Playlist Sync — Project Rules

- **Stack:** Zero-dependency Node.js (`>= 20`) local macOS app (`server.js`, `lib/`, `public/index.html`). Spotify uses the Web API with PKCE (`lib/spotify.js`); Apple Music uses Music.app JXA scripting (`lib/apple.js`, `lib/music.jxa.js`)—macOS-only, cannot run in containers or Linux servers.
- **Commands:** `npm start` (`node server.js` → `http://127.0.0.1:8888`), `npm run sync` (`node server.js sync`), `npm test` (`node test/match.test.js`).
- **Keep zero runtime dependencies:** Use Node built-ins only; don't add npm packages unless explicitly requested.
- **Sync invariants:**
  - Sync is **additive only**—never auto-remove tracks from either side.
  - Track matching (`lib/match.js`) uses title, artist, and length: keep live, remix, and acoustic versions distinct while ignoring label noise ("Remastered", "feat."). Always run `npm test` after modifying matching logic.
  - Spotify → Apple Music can only add tracks already in the user's Apple Music library; smart and Apple-curated playlists are read-only (sync toward Spotify only).
- **Secrets:** Never commit `data/` (holds Spotify OAuth tokens and local playlist link state).
