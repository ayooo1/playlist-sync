# Playlist Sync

Two-way playlist sync between Apple Music and Spotify, running locally on your Mac.

## Run

```sh
cd ~/Projects/playlist-sync
node server.js        # opens http://127.0.0.1:8888
node server.js sync   # sync every linked playlist without the UI (for cron/launchd)
```

No dependencies to install. Needs Node 20+ and the Music app.

## First-time setup

1. Create an app at <https://developer.spotify.com/dashboard> (needs Spotify Premium).
   Redirect URI: `http://127.0.0.1:8888/callback`. API: Web API.
2. Paste its Client ID into the page, then click **Connect Spotify**.
3. The first time it reads Apple Music, macOS asks to let your terminal control Music — allow it.

## How it syncs

- Link an Apple Music playlist to a Spotify playlist (or choose "Create new" on one side).
- **Preview** shows what would change; **Sync** does it.
- Songs missing from either side are added to the other. Nothing is removed — if you delete a
  song on one side, the next sync puts it back from the other.
- Apple Music → Spotify is fully automatic.
- Spotify → Apple Music can only add songs **already in your Apple Music library**, because
  Apple's catalogue API requires a paid developer account. Songs that are not in your library
  are listed with an "open in Apple Music" link; add them to your library there and sync again.

Tokens and link state live in `data/` (not committed).
