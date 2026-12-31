'use strict';
const { spawnSync } = require('node:child_process');
const { readdirSync } = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
for (const folder of ['src', 'renderer', 'test']) {
  for (const file of readdirSync(path.join(root, folder)).filter(name => /\.[cm]?js$/.test(name))) {
    const result = spawnSync(process.execPath, ['--check', path.join(root, folder, file)], { stdio: 'inherit' });
    if (result.status !== 0) process.exit(result.status ?? 1);
  }
}
