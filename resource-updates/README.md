# Sleeve Resource Updates — Phase 1

This directory defines the first version of Sleeve's **resource-only** update feed. It is intentionally separate from Electron application updates.

## Current allowlist

`config.json` is the source of truth. The two root stylesheets remain required baseline resources. Phase 6 also auto-discovers supported files placed directly in four approved `resource-library/` directories:

- `Main.css`
- `Preset-overide.css`

These names are the files that `index.html` currently loads. The similarly named files under `assets/` are not included because the current page does not reference them. JavaScript, HTML, executables, Python runtimes, and arbitrary repository files are not eligible for resource updates.

## Manifest

`manifest.json` is the public feed consumed by the future updater. Each entry contains:

- `path`: relative destination filename under Sleeve's user-managed resource directory
- `type`: `stylesheet`, passive `json`, or raster `image`
- `size`: expected byte count
- `sha256`: SHA-256 of the exact source file bytes
- `url`: HTTPS raw GitHub URL for the source file

The updater must treat the manifest as untrusted input: validate schema, file count and size limits, URL host/repository/branch, file type, target path, and hash before writing anything.

## Regenerating the manifest

After changing a baseline file or adding/updating a file inside one of the approved resource-library directories, run:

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

## Phase 2 implementation

The Electron main process owns `services/resource-update-service.js`. The renderer can only call two narrow preload methods:

- `checkResourceUpdates()` — fetches and validates the manifest, compares hashes, downloads changed allowlisted stylesheets, verifies byte counts and SHA-256, then stages them.
- `getResourceUpdateStatus()` — returns a metadata-only status snapshot.

The updater requires the two baseline CSS files and accepts only resource paths matching the Phase 6 category rules. It requires HTTPS URLs on `raw.githubusercontent.com` with the expected repository/branch/path, limits manifest and resource sizes, limits redirects, and rejects path traversal or duplicate entries. Downloaded bytes are staged under:

```
app.getPath('userData')/resource-updates/staging/
```

A small `pending.json` pointer is atomically replaced after all files pass verification. The updater does not overwrite application files or apply the CSS yet. Phase 3 will load/apply the staged user-managed resources. No update UI is exposed yet.

## Phase 3 implementation

At application startup, before the main window is created, the main process applies a pending update into a new versioned directory under `app.getPath('userData')/resources/versions/`. It verifies each staged file's byte count and SHA-256 again, carries forward any previously active managed stylesheet not present in the new partial update, and atomically switches `resources/active.json` only after the new version is complete.

The preload script asks the main process for verified active stylesheet file URLs and appends those links after the bundled stylesheet links. If no valid active version exists, Sleeve continues using the bundled CSS. Old version directories are retained as rollback material; this phase does not delete user data or modify the extracted ZIP's application files.

## Phase 4 — Settings interface

The Settings drawer includes a manual **Check for Updates** action and a live status message for checking, up-to-date, failed, or staged states. A **Restart to Apply** action is enabled only when the main process reports a verified staged update. Restart requests are restricted to the primary application window and are rejected unless a pending update exists.

The interface describes the current scope accurately: only the two allowlisted stylesheets are updated. A successful check downloads and verifies changes; the next launch activates them using the Phase 3 versioned-resource mechanism. This phase does not enable automatic background checks or application-code updates.

## Phase 5 — optional automatic checks

Automatic checks are **off by default** and are opt-in from Settings. The preference is stored separately at:

```
app.getPath('userData')/resource-updates/preferences.json
```

When enabled, Sleeve runs a check shortly after startup and then every 24 hours while the app remains open. Turning the option on also starts a check immediately. Turning it off cancels scheduled checks. Automatic checks use the same main-process validation, allowlist, HTTPS restrictions, size limits, and SHA-256 verification as manual checks.

Automatic checks only download and stage approved resource files. They do not restart Sleeve, apply files while the current session is running, update JavaScript/application code, or change the music library, playlists, stems, or settings. A staged update still requires the user to choose **Restart to Apply**.

## Phase 6 — safe resource library

The updater now supports additional passive resources, with a path-and-extension allowlist:

| Repository source | Installed relative path | Type | Runtime behavior |
| --- | --- | --- | --- |
| `Main.css`, `Preset-overide.css` | same filename | stylesheet | Loaded after bundled styles |
| `resource-library/themes/*.css` | `themes/*.css` | stylesheet | Loaded after bundled styles |
| `resource-library/presets/*.json` | `presets/*.json` | JSON data | Installed and integrity-checked; not yet consumed by current preset UI |
| `resource-library/metadata/*.json` | `metadata/*.json` | JSON data | Installed and integrity-checked; available for future metadata features |
| `resource-library/icons/*.(png|jpg|jpeg|webp)` | `icons/*` | raster image | Installed and integrity-checked; available for future UI features |

New files placed directly inside an approved resource-library directory are discovered automatically by `npm run build:resource-manifest`; no per-file config entry is needed. Commit the resource and regenerated manifest together. The directory itself is explicitly allowlisted, unsupported file types cause manifest generation to fail, and a file merely appearing in the repository is not published until the manifest is regenerated and committed.

The updater allows at most 100 resources, 2 MiB per file, and 20 MiB total per manifest. It rejects JavaScript, HTML, executables, Python files, SVG, fonts, archives, and all paths outside the listed categories. In particular, visualizer scripts are executable code and are not included.

The resource service now creates and verifies nested directories during staging and activation. It tracks active resources by full relative path, carries them forward across partial updates, and only returns stylesheet paths to the preload loader. JSON and image files are stored in the active version for future app features but are not automatically executed or interpreted.

There is intentionally no automatic deletion when a file disappears from a future manifest. Existing active resources are retained; removal and version garbage collection require a separately designed, explicit policy.
