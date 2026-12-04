'use strict';

// Checks that the files point at each other correctly.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { rendererFiles } = require('../scripts/build');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const mainFiles = fs.readdirSync(path.join(root, 'js/main')).map((name) => `js/main/${name}`);

test('every local require() points at a file that exists', () => {
  for (const file of [...mainFiles, 'scripts/build.js']) {
    for (const [, request] of read(file).matchAll(/require\(['"](\.{1,2}\/[^'"]+)['"]\)/g)) {
      assert.doesNotThrow(() => require.resolve(path.resolve(root, path.dirname(file), request)), `${file} -> ${request}`);
    }
  }
});

test('the page only links files that exist', () => {
  const links = [...read('html/index.html').matchAll(/(?:href|src)="(\.{1,2}\/[^"]+)"/g)].map((match) => match[1]);
  assert.equal(links.length, 6, 'five stylesheets and one script');
  for (const link of links) assert.ok(fs.existsSync(path.join(root, 'html', link)), link);
});

test('every screen script is part of the build', () => {
  const onDisk = fs.readdirSync(path.join(root, 'js/renderer')).map((name) => `js/renderer/${name}`);
  assert.deepEqual([...rendererFiles].sort(), onDisk.sort());
});

test('files named by the app and its packaging exist', () => {
  for (const file of [require('../package.json').main, 'js/main/preload.js', 'html/index.html', require('../forge.config').packagerConfig.icon]) {
    assert.ok(fs.existsSync(path.join(root, file)), file);
  }
});

test('every preload request has a handler in the main process', () => {
  const asked = [...read('js/main/preload.js').matchAll(/ipcRenderer\.invoke\(\s*'([^']+)'/g)].map((match) => match[1]);
  const handled = new Set(mainFiles.flatMap((file) => [...read(file).matchAll(/ipcMain\.handle\(\s*'([^']+)'/g)].map((match) => match[1])));
  // These two exposed compatibility methods are not called by the current renderer.
  assert.deepEqual(asked.filter((channel) => !handled.has(channel)), ['media:file-url', 'find-music:taste-recommendations']);
});
