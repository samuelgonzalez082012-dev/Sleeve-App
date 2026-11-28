# Sleeve Resource Library

Add deliberately approved, non-executable resources here. Every installable file must also be listed in `resource-updates/config.json`; then regenerate `resource-updates/manifest.json` with `npm run build:resource-manifest`.

Supported resource categories (the installed destination is under Sleeve's managed `userData/resources/versions/<version>/` directory):

- `themes/*.css` — theme stylesheets; verified and loaded after bundled stylesheets on startup.
- `presets/*.json` — passive preset data, installed for future app features to consume.
- `metadata/*.json` — passive metadata/catalog data, installed for future app features to consume.
- `icons/*.(png|jpg|jpeg|webp)` — raster images, installed for future app features to consume.

The updater intentionally rejects JavaScript, HTML, executables, Python files, SVG, fonts, archives, and files outside these categories. Visualizer scripts are executable code and are not resource updates.

Files are staged and SHA-256 verified before activation. The active version is switched only after the full staged set verifies. Resources absent from a later manifest are retained; deletion/garbage-collection is not part of this updater.
