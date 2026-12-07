'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'js/renderer/theme-studio.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'html/index.html'), 'utf8');
const build = fs.readFileSync(path.join(root, 'scripts/build.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'css/theme-studio.css'), 'utf8');

// Compile without executing the browser-only renderer module.
new vm.Script(source, { filename: 'theme-studio.js' });

const expectedThemes = [
  'obsidian', 'atelier', 'afterhours', 'nocturne',
  'lucent', 'analog', 'evergreen', 'aurora', 'kinetic',
  'spotify', 'deezer', 'tidal', 'qobuz'
];
for (const id of expectedThemes) {
  assert.match(source, new RegExp('^    ' + id + ':', 'm'), 'missing built-in theme ' + id);
}

assert.match(source, /COLOR_KEYS = \['bg','bgSidebar','bgElevated','bgElevated2','bgCard','bgCardHover','text','textDim','textDimmer','accent'\]/);
assert.match(source, /\^#\[0-9a-f\]\{6\}\$/i, 'theme colors must be validated as hex colors');
assert.match(source, /file\.size > 128 \* 1024/, 'imports must have a bounded file size');
assert.match(source, /data\.format !== 'sleeve-theme'/, 'imports must require the Sleeve theme format');
assert.match(source, /data\.version !== 1/, 'imports must require a supported schema version');
assert.match(source, /FONT_STACKS\[design\.design\.font\]/, 'fonts must come from the fixed font allowlist');
assert.match(source, /design\.design\.playback/, 'playback controls must be tokenized');
assert.match(source, /settings\.customThemes\.push\(stored\)/, 'custom themes must be persisted in settings');
assert.match(source, /studioExport/, 'theme export control must be present');
assert.match(source, /studioImportFile/, 'theme import control must be present');
assert.match(html, /id="themeStudioThemeGrid"/, 'theme picker mount must exist');
assert.match(html, /id="themeStudioOpen"/, 'Theme Studio launch control must exist');
assert.match(html, /theme-studio\.css/, 'Theme Studio stylesheet must be loaded');
assert.match(build, /'theme-studio\.js'/, 'Theme Studio must be included in the renderer build');
assert.match(source, /ensureThemeSettings\(\);\s*\/\/ Register the saved theme palette before applying persisted settings\.\s*\/\/ settings\.js runs earlier in the bundle, so its first applySettings\(\) call\s*\/\/ cannot resolve Theme Studio themes yet; reapply now that THEMES is ready\.\s*applySettings\(\);/, 'saved settings must be reapplied after Theme Studio registers built-in and custom palettes');
assert.match(css, /\.theme-studio-modal/, 'Theme Studio modal styles must exist');
assert.match(css, /\.transport \.ctrl-btn/, 'actual Sleeve playback controls must receive theme styling');
assert.match(css, /body\.theme-light/, 'light themes must receive a light contrast treatment');

console.log('[Theme Studio] Syntax, theme catalog, safe token validation, persistence, import/export, and UI wiring checks passed.');
