# Playlist Sync

Keeps playlists matched between Apple Music and Spotify. It runs locally on a Mac, syncs both
ways, and re-syncs automatically every hour while it is running.

- **Spotify** is accessed through the official Web API (needs Spotify Premium to create the app).
- **Apple Music** is accessed by scripting the Music app, so no Apple Developer account is needed —
  but it is macOS-only and cannot run in a container or on a server.

## Run

```sh
node server.js        # web UI at http://127.0.0.1:8888, plus hourly automatic sync
node server.js sync   # sync every linked playlist once, then exit
```

No dependencies to install. Needs Node 20+ and the Music app.

## First-time setup

1. Create an app at <https://developer.spotify.com/dashboard>.
   Redirect URI: `http://127.0.0.1:8888/callback`. API: Web API.
2. Paste its Client ID into the page, then click **Connect Spotify**.
3. The first time it reads Apple Music, macOS asks to let the app control Music — allow it.

## How it syncs

- Link an Apple Music playlist to a Spotify playlist (or choose "Create new" on one side).
- **Preview** shows what would change; **Sync** does it.
- Songs missing from either side are added to the other. Nothing is removed — if you delete a
  song on one side, the next sync puts it back from the other.
- Songs are matched on title, artist and length. Live versions, remixes and acoustic versions
  count as different songs; "Remastered", "feat." and similar label noise is ignored.
- Apple Music → Spotify is fully automatic.
- Spotify → Apple Music can only add songs **already in your Apple Music library**, because
  Apple's catalogue API requires a paid developer account. Songs that are not in your library
  are listed with an "open in Apple Music" link; add them to your library there and sync again.
- Smart playlists and Apple-curated playlists are read-only, so they only sync towards Spotify.

## Automatic sync

While `node server.js` is running, every linked playlist is synced once an hour. Nothing syncs
while the Mac is asleep; it catches up shortly after waking.

Change the interval in `data/config.json` (`0` turns it off):

```json
{ "autoSyncMinutes": 15 }
```

### Keep it running in the background

To start the app at login and keep it running, save this as
`~/Library/LaunchAgents/com.playlist-sync.server.plist` (fix the two paths for your machine):

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>com.playlist-sync.server</string>
  <key>ProgramArguments</key>
  <array>
    <string>/opt/homebrew/bin/node</string>
    <string>/path/to/playlist-sync/server.js</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict><key>NO_OPEN</key><string>1</string></dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>/tmp/playlist-sync.log</string>
  <key>StandardErrorPath</key><string>/tmp/playlist-sync.log</string>
</dict>
</plist>
```

```sh
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.playlist-sync.server.plist   # start
launchctl bootout gui/$(id -u)/com.playlist-sync.server                                  # stop
```

## Files

| Path | What it does |
| --- | --- |
| `server.js` | Web server, routes, auto-sync timer |
| `lib/sync.js` | The sync algorithm for one linked pair |
| `lib/match.js` | Decides whether two tracks are the same song |
| `lib/spotify.js` | Spotify login (PKCE) and API calls |
| `lib/apple.js`, `lib/music.jxa.js` | Reads and writes playlists through the Music app |
| `public/index.html` | The UI |
| `data/` | Your Spotify token and link state (not committed) |
