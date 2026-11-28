# Sleeve Resource Updates — Phase 1

This directory defines the first version of Sleeve's **resource-only** update feed. It is intentionally separate from Electron application updates.

## Current allowlist

`config.json` is the source of truth. Phase 1 permits only these two existing stylesheets:

- `Main.css`
- `Preset-overide.css`

These names are the files that `index.html` currently loads. The similarly named files under `assets/` are not included because the current page does not reference them. JavaScript, HTML, executables, Python runtimes, and arbitrary repository files are not eligible for resource updates.

## Manifest

`manifest.json` is the public feed consumed by the future updater. Each entry contains:

- `path`: relative destination filename under Sleeve's user-managed resource directory
- `type`: currently only `stylesheet`
- `size`: expected byte count
- `sha256`: SHA-256 of the exact source file bytes
- `url`: HTTPS raw GitHub URL for the source file

The updater must treat the manifest as untrusted input: validate schema, file count and size limits, URL host/repository/branch, file type, target path, and hash before writing anything.

## Regenerating the manifest

After changing an allowlisted file, run:

```bash
npm run build:resource-manifest
```

Then commit both the changed resource and the regenerated `resource-updates/manifest.json`. The default feed branch is `main`; set `SLEEVE_RESOURCE_BRANCH` only for deliberate testing.

## Install destination

The planned writable destination is:

```
app.getPath('userData')/resources/
```

This keeps updates outside the extracted ZIP application directory and outside Sleeve's music library and other user data. Phase 1 defines the feed contract only; later phases will implement the safe downloader/installer and make the app load the managed stylesheet copies.
