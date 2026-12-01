# Where things are

```text
html/index.html          the app's one page
css/
  Main.css               main look, plus the playlist import dialog
  Preset-overide.css     app style presets
  find-music.css         Find Music
  spotdl-integration.css Spotify link downloader
js/
  renderer/              runs in the window (what you see)
  main/                  runs behind the window (files, network, tools)
assets/Icon.ico
scripts/                 build.js and build-manifest.js
tests/
docs/                    notes on individual features
resource-library/        extra themes the updater can deliver
resource-updates/        the updater's file list
```

## "I want to change..."

| What | File |
| --- | --- |
| App start-up, shared playback state, stem mixer | `js/renderer/startup.js` |
| Library saving, stem splitting, FLAC playback, paired libraries | `js/renderer/library.js` |
| Settings, themes, audio output, update buttons | `js/renderer/settings.js` |
| Folder import, tags, artwork, lyrics, equalizer, stats | `js/renderer/tracks.js` |
| Queue, favorites, playlists, smart playlists | `js/renderer/playlists.js` |
| Drawing the screen, playback controls, fullscreen | `js/renderer/views.js` |
| Find Music, playlist import, conversion and spotDL screens | `js/renderer/find-music.js` |
| Mini player, audio quality tools, visualizer | `js/renderer/addons.js` |
| Small logic with no screen code (testable) | `js/renderer/helpers.js` |
| Window, stems, AI restoration, spotDL processes | `js/main/app.js` |
| The bridge between window and background (`window.electronAPI`) | `js/main/preload.js` |
| Catalog search, watched folder, link details | `js/main/find-music.js` |
| Downloading and FFmpeg conversion | `js/main/downloads.js` |
| Local network sharing | `js/main/network.js` |
| The updater | `js/main/updates.js` |

## How the files connect

- `package.json` starts `js/main/app.js`.
- `app.js` loads the other files in `js/main/` with `require()`, opens `html/index.html` and attaches `preload.js`.
- `index.html` loads the four stylesheets and `build/app-renderer.js`.
- `scripts/build.js` makes `build/app-renderer.js` by joining the files in `js/renderer/`.
  They share one scope, so they use each other's functions without `require()`, and
  **their order in `build.js` matters**. Add any new screen file to that list.
- Never edit anything in `build/`; it is overwritten.

## Commands

```bash
npm install
npm start      # builds, then runs the app
npm test       # builds, then runs the tests
npm run make   # builds the installers
```
