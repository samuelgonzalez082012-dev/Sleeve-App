# Sleeve themes

Sleeve now includes a built-in theme collection and Theme Studio in the application UI.

Built-in looks include Obsidian, Atelier, Afterhours, Nocturne, Lucent, Analog, Evergreen, and Aurora. Theme Studio lets users create a personal theme by editing the palette, interface and heading typography, corner radius, spacing, and playback-control shape. Custom themes are stored in Sleeve settings and can be exported or imported as validated JSON token files.

Theme files are structured design tokens rather than executable CSS or JavaScript. The application applies tokens through its own trusted renderer code; imported themes cannot supply markup, scripts, selectors, or arbitrary CSS.

This directory remains the resource-updater location for approved passive theme assets. Any CSS resources placed here are installed by the resource updater, but are not automatically loaded as application styles. The updater's executable-content restrictions remain in place.
