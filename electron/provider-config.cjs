'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const PROVIDERS = ['trae', 'codex', 'gemini'];

function home() {
  return os.homedir();
}

function fileExists(file) {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

function commandExists(cmd) {
  try {
    execFileSync('/bin/sh', ['-c', `command -v ${cmd}`], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function codexConfigPath() {
  return path.join(home(), '.codex', 'config.toml');
}

function geminiConfigPath() {
  return path.join(home(), '.gemini', 'settings.json');
}

function traeConfigPath(projectRoot) {
  return path.join(projectRoot, '.trae', 'mcp.json');
}

function mcpEntry(runtimeFile, serverPath) {
  return {
    command: 'node',
    args: [serverPath],
    env: { RELAY_HOST_RUNTIME_FILE: runtimeFile },
  };
}

function installCommand(provider) {
  if (provider === 'codex') return 'npm install -g @openai/codex';
  if (provider === 'gemini') return 'npm install -g @google/gemini-cli';
  return '';
}

function readText(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return '';
  }
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return {};
  }
}

function writeAtomic(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, content, { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(temporary, file);
  fs.chmodSync(file, 0o600);
}

function stripCodexBlock(text) {
  const lines = text.split('\n');
  const out = [];
  let skipping = false;
  for (const line of lines) {
    if (/^\s*\[mcp_servers\.relay-host\]\s*$/.test(line)) {
      skipping = true;
      continue;
    }
    if (skipping && /^\s*\[/.test(line)) skipping = false;
    if (!skipping) out.push(line);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n');
}

function tomlString(value) {
  return JSON.stringify(String(value));
}

function configureCodex(runtimeFile, serverPath) {
  const file = codexConfigPath();
  const cleaned = stripCodexBlock(readText(file));
  const entry = mcpEntry(runtimeFile, serverPath);
  const block = [
    '',
    '[mcp_servers.relay-host]',
    'enabled = true',
    `command = ${tomlString(entry.command)}`,
    `args = [${tomlString(entry.args[0])}]`,
    `env = { ${tomlString('RELAY_HOST_RUNTIME_FILE')} = ${tomlString(entry.env.RELAY_HOST_RUNTIME_FILE)} }`,
    '',
  ].join('\n');
  const next = `${cleaned.replace(/\n*$/, '')}\n${block}`;
  writeAtomic(file, next);
  return file;
}

function configureGemini(runtimeFile, serverPath) {
  const file = geminiConfigPath();
  const data = readJson(file);
  if (!data.mcpServers || typeof data.mcpServers !== 'object') data.mcpServers = {};
  data.mcpServers['relay-host'] = mcpEntry(runtimeFile, serverPath);
  writeAtomic(file, `${JSON.stringify(data, null, 2)}\n`);
  return file;
}

function configureTrae(projectRoot, runtimeFile, serverPath) {
  const file = traeConfigPath(projectRoot);
  const data = readJson(file);
  if (!data.mcpServers || typeof data.mcpServers !== 'object') data.mcpServers = {};
  data.mcpServers['relay-host'] = {
    command: 'node',
    args: ['${workspaceFolder}/electron/mcp-server.cjs'],
    env: { RELAY_HOST_RUNTIME_FILE: '${workspaceFolder}/.trae/relay-host.runtime.json' },
  };
  writeAtomic(file, `${JSON.stringify(data, null, 2)}\n`);
  return file;
}

function detectSoftware({ runtimeFile, serverPath, projectRoot }) {
  const codexInstalled = commandExists('codex');
  const geminiInstalled = commandExists('gemini');
  const codexConfigured = codexInstalled
    ? /\[\s*mcp_servers\.relay-host\s*\]/.test(readText(codexConfigPath()))
    : false;
  const geminiConfigured = geminiInstalled
    ? Boolean(readJson(geminiConfigPath()).mcpServers?.['relay-host'])
    : false;
  const traeConfigured = Boolean(
    projectRoot && readJson(traeConfigPath(projectRoot)).mcpServers?.['relay-host'],
  );

  return {
    trae: { installed: true, configured: traeConfigured, installCommand: '' },
    codex: { installed: codexInstalled, configured: codexConfigured, installCommand: installCommand('codex') },
    gemini: { installed: geminiInstalled, configured: geminiConfigured, installCommand: installCommand('gemini') },
  };
}

function configureProvider(provider, { runtimeFile, serverPath, projectRoot }) {
  if (!PROVIDERS.includes(provider)) {
    throw new Error('provider-unsupported');
  }
  let written;
  if (provider === 'codex') written = configureCodex(runtimeFile, serverPath);
  else if (provider === 'gemini') written = configureGemini(runtimeFile, serverPath);
  else written = configureTrae(projectRoot, runtimeFile, serverPath);
  return { written };
}

module.exports = {
  PROVIDERS,
  detectSoftware,
  configureProvider,
  installCommand,
  codexConfigPath,
  geminiConfigPath,
  traeConfigPath,
};
