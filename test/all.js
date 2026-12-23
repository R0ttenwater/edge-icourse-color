#!/usr/bin/env node
'use strict';

// 依次运行全部 jsdom 自测；任一脚本非零退出则整体失败。
// 用法：npm test  或  node test/all.js
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const TESTS = [
  'run.js',
  'wire.js',
  'summary.js',
  'assess.js',
  'auto.js',
  'order.js',
  'batch.js',
  'query.js',
  'dwr.js',
];

const started = Date.now();
const failed = [];

for (const name of TESTS) {
  process.stdout.write(`\n=== test/${name} ===\n`);
  const r = spawnSync(process.execPath, [path.join(__dirname, name)], { stdio: 'inherit' });
  if (r.status !== 0) {
    failed.push(`${name} (exit ${r.status}${r.signal ? `, signal ${r.signal}` : ''})`);
  }
}

const seconds = ((Date.now() - started) / 1000).toFixed(1);
process.stdout.write('\n============================\n');
if (failed.length) {
  process.stdout.write(`FAIL: ${failed.length}/${TESTS.length} failed in ${seconds}s\n`);
  for (const f of failed) process.stdout.write(`  - test/${f}\n`);
  process.exit(1);
}
process.stdout.write(`ALL PASS: ${TESTS.length}/${TESTS.length} test scripts in ${seconds}s\n`);
