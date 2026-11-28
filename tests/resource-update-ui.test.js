'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

test('Settings exposes manual resource update and restart controls', () => {
  const html = read('index.html');
  assert.match(html, /id="resourceUpdatesCheckBtn"/);
  assert.match(html, /id="resourceUpdatesRestartBtn"/);
  assert.match(html, /id="resourceUpdatesStatus"[^>]*role="status"/);
  assert.match(html, /Approved theme CSS, passive JSON data, and raster images can be included/);
});

test('renderer wires check, status, and restart actions through the preload bridge', () => {
  const renderer = read('renderer.js');
  const preload = read('preload.js');
  assert.match(renderer, /window\.electronAPI\.checkResourceUpdates\(\)/);
  assert.match(renderer, /window\.electronAPI\.getResourceUpdateStatus\(\)/);
  assert.match(renderer, /window\.electronAPI\.restartToApplyResourceUpdates\(\)/);
  assert.match(renderer, /Restart Sleeve to apply the update/);
  assert.match(preload, /checkResourceUpdates: \(\) => ipcRenderer\.invoke\('resources:check-updates'\)/);
  assert.match(preload, /getResourceUpdateStatus: \(\) => ipcRenderer\.invoke\('resources:update-status'\)/);
  assert.match(preload, /restartToApplyResourceUpdates: \(\) => ipcRenderer\.invoke\('resources:restart-to-apply'\)/);
});

test('restart IPC is restricted to the primary window and requires staged updates', () => {
  const main = read('main.js');
  assert.match(main, /ipcMain\.handle\('resources:restart-to-apply'/);
  assert.match(main, /resources:restart-to-apply'[\s\S]*?assertPrimaryWindowSender\(event\)/);
  assert.match(main, /resources:restart-to-apply'[\s\S]*?status\.status !== 'staged'/);
  assert.match(main, /resources:restart-to-apply'[\s\S]*?app\.relaunch\(\)[\s\S]*?app\.exit\(0\)/);
});

test('Settings exposes an opt-in automatic update check toggle and schedule', () => {
  const html = read('index.html');
  const renderer = read('renderer.js');
  const preload = read('preload.js');
  const main = read('main.js');
  assert.match(html, /id="resourceUpdatesAutoCheckToggle"/);
  assert.match(html, /checks when it starts and every 24 hours/);
  assert.match(renderer, /getResourceAutoCheckPreferences\(\)/);
  assert.match(renderer, /setResourceAutoChecks\(requestedValue\)/);
  assert.match(preload, /getResourceAutoCheckPreferences: \(\) => ipcRenderer\.invoke\('resources:auto-check-preferences'\)/);
  assert.match(preload, /setResourceAutoChecks: \(enabled\) => ipcRenderer\.invoke\('resources:set-auto-checks', enabled\)/);
  assert.match(main, /setInterval\(runAutomaticResourceCheck, 24 \* 60 \* 60 \* 1000\)/);
  assert.match(main, /setTimeout\(\(\) => \{[\s\S]*?runAutomaticResourceCheck\(\)/);
  assert.match(main, /automaticChecks/);
});
