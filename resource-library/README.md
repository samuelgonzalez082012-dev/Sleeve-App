# Sleeve Resource Library

Place installable, non-executable resources anywhere under this directory. The manifest builder discovers files recursively, including files in newly created subfolders; you do not need to add each file to `resource-updates/config.json`.

The installed destination is under Sleeve's managed `userData/resources/versions/<version>/` directory.

Recognized resource categories:

- `themes/**/*.css` — theme stylesheets; loaded after bundled stylesheets on startup.
- `presets/**/*.json` and `metadata/**/*.json` — passive data for app features.
- `icons/**/*.(png|jpg|jpeg|webp)` — raster images.
- Other supported files anywhere under this directory are stored as generic assets. Supported extensions are CSS, JSON, PNG/JPG/JPEG/WebP, WOFF/WOFF2/TTF/OTF, MP3/WAV/OGG/FLAC/M4A, MP4/WEBM, TXT/MD/CSV/XML/YAML/YML.

When a change is pushed to `main`, the resource-manifest publishing workflow regenerates and commits `resource-updates/manifest.json`. To generate it locally, run `npm run build:resource-manifest`.

The updater intentionally rejects executable or active-content formats such as JavaScript, HTML, executables, Python, SVG, and symlinks. Application source code is not part of the resource feed. Files must be non-empty and remain within the updater's per-file, total-size, and file-count limits.

Files are staged and SHA-256 verified before activation. The active version is switched only after the full staged set verifies. Resources absent from a later manifest are retained; deletion/garbage-collection is not part of this updater.
