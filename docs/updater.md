# Sleeve application updater

The updater reads the Git tree for the configured public repository and compares
Git blob IDs with the active version stored under Electron's writable userData
directory. It does not consume a generated manifest or a committed renderer bundle.

## Managed files

- `html/index.html`
- `css/**/*.css`
- `js/renderer/*.js` (assembled locally into `build/app-renderer.js` in the immutable version)
- `js/main/network.js`
- `js/main/downloads.js`
- `js/main/find-music.js`
- `js/main/preload.js`
- Passive files under `resource-library/` (CSS, JSON, images, fonts, audio/video and text/data formats)

The bundled `js/main/app.js` and `js/main/updates.js` are the bootstrap/recovery boundary and are deliberately not remotely replaceable. Updating that boundary requires a new packaged build.

## Repository file browser

Settings also includes a read-only repository browser. It lists every Git blob in the configured repository tree, including files outside the application updater allowlist such as the bundled bootstrap, updater implementation, package metadata, workflow files and binary assets. Selecting a file fetches it from the immutable commit URL and verifies its Git blob SHA-1 before showing a UTF-8 text preview (when practical) or enabling a native Save dialog download.

Repository browsing is deliberately separate from update staging and activation. Browsed files are never copied into the managed application version or executed. Symlink entries are exposed as their Git blob contents; submodules are not files and are not included. GitHub's per-file size ceiling applies to downloads.

## Transaction model

1. Resolve the current Git commit and complete recursive tree from GitHub.
2. Reject truncated trees, unsafe paths, symlinks, unsupported file types, oversized files and case-colliding paths.
3. Compare Git blob IDs against the active version; download only additions and changes from the immutable commit URL.
4. Verify each downloaded file against its Git blob SHA-1 and record SHA-256 for local integrity checks.
5. Stage downloads under `userData/resource-updates/staging`; deletion candidates are derived only from files previously managed by Sleeve.
6. On the next launch, build a new immutable version beside the application, apply deletions only inside that new managed version, and compile-check executable JavaScript.
7. Replace the active pointer using a recoverable backup-and-rename sequence while retaining the previous version for rollback.
8. The main-process bootstrap loads managed Electron modules from the active version; the renderer and preload readiness checks trigger rollback to the previous version or bundled page if startup fails.

Music, playlists, settings, downloaded media and arbitrary files in userData are outside the updater's managed set.
