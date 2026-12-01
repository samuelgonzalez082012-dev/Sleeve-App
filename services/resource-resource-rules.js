'use strict';

const path = require('node:path');

const APP_SHELL_TYPES = new Map([
  ['index.html', 'document'],
  ['app-renderer.js', 'script']
]);

const SAFE_RESOURCE_EXTENSIONS = new Set([
  '.css', '.json', '.png', '.jpg', '.jpeg', '.webp',
  '.woff', '.woff2', '.ttf', '.otf',
  '.mp3', '.wav', '.ogg', '.flac', '.m4a',
  '.mp4', '.webm',
  '.txt', '.md', '.csv', '.xml', '.yaml', '.yml'
]);

// Spaces are supported inside names, but not at the beginning/end of a segment;
// trailing dots/spaces are rejected for Windows filesystem compatibility.
function isSafeRelativePath(value) {
  if (typeof value !== 'string' || !value || value.length > 180 ||
      path.isAbsolute(value) || value.startsWith('/') || value.includes('\\')) {
    return false;
  }
  return value.split('/').every((part) =>
    /^[A-Za-z0-9](?:[A-Za-z0-9._ -]*[A-Za-z0-9_-])?$/.test(part)
  );
}

function getResourceType(target) {
  if (APP_SHELL_TYPES.has(target)) return APP_SHELL_TYPES.get(target);
  if (target === 'Main.css' || target === 'Preset-overide.css' ||
      target === 'find-music.css' || target === 'spotdl-integration.css') return 'stylesheet';
  if (/^themes\/.+\.css$/i.test(target)) return 'theme';
  if (/\.css$/i.test(target)) return 'stylesheet';
  if (/^(presets|metadata)\/.+\.json$/i.test(target)) return 'json';
  if (/^icons\/.+\.(png|jpe?g|webp)$/i.test(target)) return 'image';
  // Executable scripts and HTML are deliberately limited to the two exact
  // application-shell paths above; arbitrary repository JS/HTML is not loadable.
  if (/\.(?:js|mjs|cjs|html?)$/i.test(target)) return null;
  return SAFE_RESOURCE_EXTENSIONS.has(path.posix.extname(target).toLowerCase()) ? 'asset' : null;
}

module.exports = { APP_SHELL_TYPES, SAFE_RESOURCE_EXTENSIONS, isSafeRelativePath, getResourceType };
