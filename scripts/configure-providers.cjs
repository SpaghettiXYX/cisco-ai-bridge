#!/usr/bin/env node
'use strict';

const path = require('node:path');
const { detectSoftware, configureProvider } = require('../electron/provider-config.cjs');

const projectRoot = path.resolve(__dirname, '..');
const runtimeFile = path.join(projectRoot, '.trae', 'relay-host.runtime.json');
const serverPath = path.join(projectRoot, 'electron', 'mcp-server.cjs');
const opts = { runtimeFile, serverPath, projectRoot };
const providers = ['trae', 'codex', 'gemini'];

const args = process.argv.slice(2);
if (args.includes('--check')) {
  console.log(JSON.stringify(detectSoftware(opts), null, 2));
  process.exit(0);
}

const before = detectSoftware(opts);
let failed = false;
for (const provider of providers) {
  if (before[provider]?.configured) {
    console.log(`[skip] ${provider} already configured`);
    continue;
  }
  try {
    const result = configureProvider(provider, opts);
    console.log(`[ok]   ${provider} -> ${result.written}`);
  } catch (error) {
    failed = true;
    console.error(`[fail] ${provider}: ${error && error.message ? error.message : String(error)}`);
  }
}

console.log('\n--- final status ---');
console.log(JSON.stringify(detectSoftware(opts), null, 2));
process.exit(failed ? 1 : 0);
