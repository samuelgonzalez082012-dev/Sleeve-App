#!/usr/bin/env node
'use strict';

// Joins the screen scripts in js/renderer/ into build/app-renderer.js, which
// html/index.html loads. The files share one scope, so ORDER MATTERS.
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const rendererFiles = [
  'helpers.js',
  'startup.js',
  'library.js',
  'settings.js',
  'tracks.js',
  'playlists.js',
  'views.js',
  'find-music.js',
  'addons.js',
  'theme-studio.js',
  'statistics.js'
].map((name) => `js/renderer/${name}`);

function buildRuntime() {
  const parts = ["'use strict';\n"];
  for (const file of rendererFiles) {
    const sourcePath = path.join(root, file);
    if (!fs.existsSync(sourcePath)) throw new Error(`Missing screen source: ${sourcePath}`);
    parts.push(`\n/* ===== BEGIN ${file} ===== */\n`);
    parts.push(fs.readFileSync(sourcePath, 'utf8'));
    parts.push(`\n/* ===== END ${file} ===== */\n`);
  }
  // Main process uses this marker to detect a renderer bundle that failed
  // before its final statement, allowing a managed update to roll back.
  parts.push('\n;window.__SLEEVE_RENDERER_READY__ = true;\n');
  const output = path.join(root, 'build', 'app-renderer.js');
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, parts.join(''), 'utf8');
  return { output, rendererSources: rendererFiles };
}

if (require.main === module) {
  try {
    const { rendererSources } = buildRuntime();
    console.log(`Built build/app-renderer.js from ${rendererSources.length} screen sources.`);
  } catch (error) {
    console.error(`[Sleeve build] ${error.message || error}`);
    process.exitCode = 1;
  }
}

module.exports = { buildRuntime, rendererFiles };
