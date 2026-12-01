'use strict';

const path = require('node:path');

const SAFE_RESOURCE_EXTENSIONS = new Set([
  '.css', '.json', '.png', '.jpg', '.jpeg', '.webp',
  '.woff', '.woff2', '.ttf', '.otf',
  '.mp3', '.wav', '.ogg', '.flac', '.m4a',
  '.mp4', '.webm',
  '.txt', '.md', '.csv', '.xml', '.yaml', '.yml'
]);

// Keep this path policy shared by manifest generation and runtime validation.
// Spaces are supported inside names, but not at the beginning/end of a segment;
// trailing dots/spaces are rejected for Windows filesystem compatibility.
function isSafeRelativePath(value, maxLength = 180) {
  if (typeof value !== 'string' || !value || value.length > maxLength ||
      path.isAbsolute(value) || value.startsWith('/') || value.includes('\\')) {
    return false;
  }
  return value.split('/').every((part) =>
    /^[A-Za-z0-9](?:[A-Za-z0-9._ -]*[A-Za-z0-9_-])?$/.test(part)
  );
}

function getResourceType(target) {
  if (target === 'Main.css' || target === 'Preset-overide.css') return 'stylesheet';
  if (/^themes\/.+\.css$/i.test(target)) return 'theme';
  if (/\.css$/i.test(target)) return 'stylesheet';
  if (/^(presets|metadata)\/.+\.json$/i.test(target)) return 'json';
  if (/^icons\/.+\.(png|jpe?g|webp)$/i.test(target)) return 'image';
  return SAFE_RESOURCE_EXTENSIONS.has(path.posix.extname(target).toLowerCase()) ? 'asset' : null;
}

module.exports = { SAFE_RESOURCE_EXTENSIONS, isSafeRelativePath, getResourceType };
