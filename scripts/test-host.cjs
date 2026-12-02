'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const readline = require('node:readline');
const { createSettingsStore } = require('../electron/settings-store.cjs');
const { createHostControl } = require('../electron/host-control.cjs');

function temporaryDirectory() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'relay-host-test-'));
}

function setup(directory) {
  const store = createSettingsStore(path.join(directory, 'settings.json'));
  const runtimeFile = path.join(directory, 'runtime.json');
  const serverPath = path.join(directory, 'mcp-server.cjs');
  const projectRoot = directory;
  const delivered = [];
  const host = createHostControl({
    ...store,
    runtimeFile,
    serverPath,
    projectRoot,
    canDisplay: () => true,
    onNotice: (notice) => delivered.push(notice),
  });
  return { store, host, runtimeFile, delivered };
}

async function request(runtimeFile, route, options = {}) {
  const runtime = JSON.parse(fs.readFileSync(runtimeFile, 'utf8'));
  const response = await fetch(`${runtime.baseUrl}${route}`, {
    method: options.method || 'GET',
    headers: {
      Authorization: `Bearer ${options.token === undefined ? runtime.token : options.token}`,
      ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: options.raw !== undefined
      ? options.raw
      : options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  return { status: response.status, body: await response.json() };
}

function startMcp(runtimeFile) {
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'electron', 'mcp-server.cjs')], {
    env: { ...process.env, RELAY_HOST_RUNTIME_FILE: runtimeFile },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const pending = new Map();
  let nextId = 0;
  const lines = readline.createInterface({ input: child.stdout });
  lines.on('line', (line) => {
    const message = JSON.parse(line);
    const entry = pending.get(message.id);
    if (entry) {
      pending.delete(message.id);
      clearTimeout(entry.timer);
      entry.resolve(message);
    }
  });
  return {
    child,
    call(method, params) {
      const id = ++nextId;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error(`MCP timeout: ${method}`));
        }, 5000);
        pending.set(id, { resolve, timer });
        child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
      });
    },
    notify(method, params) {
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method, params })}\n`);
    },
    stop() {
      lines.close();
      child.kill();
    },
  };
}

async function initialize(client) {
  const response = await client.call('initialize', {
    protocolVersion: '2025-03-26',
    capabilities: {},
    clientInfo: { name: 'host-test', version: '1.0.0' },
  });
  assert.equal(response.result.serverInfo.name, 'relay-host');
  client.notify('notifications/initialized');
}

test('settings migration preserves SIP/ESL secrets and normalizes host fields', () => {
  const directory = temporaryDirectory();
  try {
    const store = createSettingsStore(path.join(directory, 'settings.json'));
    const defaults = store.readSettings();
    assert.deepEqual(defaults.host.features, { notifications: true, aiDirectory: true });
    store.writeSettings({
      ...defaults,
      sip: { ...defaults.sip, secret: 'sip-secret' },
      esl: { ...defaults.esl, password: 'esl-secret' },
      host: {
        enabled: true,
        provider: 'claude',
        features: { notifications: false, unknown: true },
      },
    });
    const saved = store.readSettings();
    assert.equal(saved.sip.secret, 'sip-secret');
    assert.equal(saved.esl.password, 'esl-secret');
    assert.equal(saved.host.provider, 'none');
    assert.deepEqual(saved.host.features, { notifications: false, aiDirectory: true });

    store.writeSettings({ ...saved, host: { ...saved.host, provider: 'gemini' } });
    assert.equal(store.readSettings().host.provider, 'gemini');
    store.writeSettings({ ...saved, host: { ...saved.host, provider: 'codex' } });
    assert.equal(store.readSettings().host.provider, 'codex');
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('host API enforces authentication and reports real delivery state', async () => {
  const directory = temporaryDirectory();
  const { store, host, runtimeFile, delivered } = setup(directory);
  try {
    await host.start();
    const runtime = JSON.parse(fs.readFileSync(runtimeFile, 'utf8'));
    assert.match(runtime.baseUrl, /^http:\/\/127\.0\.0\.1:\d+$/);
    if (process.platform !== 'win32') {
      assert.equal(fs.statSync(runtimeFile).mode & 0o777, 0o600);
    }

    assert.equal((await request(runtimeFile, '/v1/status', { token: '' })).status, 401);
    assert.equal((await request(runtimeFile, '/v1/status', { token: 'wrong' })).status, 401);
    const status = await request(runtimeFile, '/v1/status');
    assert.equal(status.status, 200);
    assert.equal(status.body.result.runtime.apiState, 'running');
    assert.ok(!JSON.stringify(status.body).includes(runtime.token));

    const changed = await request(runtimeFile, '/v1/features/aiDirectory', {
      method: 'PATCH', body: { enabled: false },
    });
    assert.equal(changed.status, 200);
    assert.equal(store.readSettings().host.features.aiDirectory, false);
    assert.equal((await request(runtimeFile, '/v1/features/nope', {
      method: 'PATCH', body: { enabled: true },
    })).status, 400);
    assert.equal((await request(runtimeFile, '/v1/provider', {
      method: 'POST', body: { provider: 'claude' },
    })).status, 400);
    assert.equal((await request(runtimeFile, '/v1/status', {
      method: 'POST', raw: '{bad',
    })).status, 405);
    assert.equal((await request(runtimeFile, '/v1/notifications', {
      method: 'POST', raw: '{bad',
    })).status, 400);
    assert.equal((await request(runtimeFile, '/v1/notifications', {
      method: 'POST', raw: JSON.stringify({ title: 'x'.repeat(17000), body: '' }),
    })).status, 413);

    const sent = await request(runtimeFile, '/v1/notifications', {
      method: 'POST', body: { title: 'Done', body: 'Task complete' },
    });
    assert.equal(sent.body.result.delivery, 'sent-to-simulator');
    assert.equal(delivered.length, 1);

    const current = store.readSettings();
    store.writeSettings({ ...current, mode: 'sip' });
    await host.refresh();
    const queued = await request(runtimeFile, '/v1/notifications', {
      method: 'POST', body: { title: 'Queued', body: 'Not on hardware' },
    });
    assert.equal(queued.body.result.delivery, 'queued');
    assert.equal(queued.body.result.reason, 'physical-delivery-unavailable');
    assert.ok(!JSON.stringify(queued).includes(store.readSettings().esl.password));

    await request(runtimeFile, '/v1/features/notifications', {
      method: 'PATCH', body: { enabled: false },
    });
    assert.equal((await request(runtimeFile, '/v1/notifications', {
      method: 'POST', body: { title: 'Blocked', body: '' },
    })).status, 409);
  } finally {
    await host.stop();
    assert.equal(fs.existsSync(runtimeFile), false);
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('MCP performs handshake and reports host offline without exiting', async () => {
  const directory = temporaryDirectory();
  const client = startMcp(path.join(directory, 'missing-runtime.json'));
  try {
    await initialize(client);
    const tools = await client.call('tools/list', {});
    assert.equal(tools.result.tools.length, 7);
    assert.ok(tools.result.tools.some((tool) => tool.name === 'relay_set_model'));
    assert.ok(tools.result.tools.some((tool) => tool.name === 'relay_get_notifications'));
    const offline = await client.call('tools/call', {
      name: 'relay_get_status', arguments: {},
    });
    assert.equal(offline.result.isError, true);
    assert.match(offline.result.content[0].text, /host-unavailable/);
    const unknown = await client.call('unknown/method', {});
    assert.equal(unknown.error.code, -32601);
  } finally {
    client.stop();
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('MCP controls host and rereads credentials after host restart', async () => {
  const directory = temporaryDirectory();
  const { store, host, runtimeFile } = setup(directory);
  let client;
  try {
    await host.start();
    const firstToken = JSON.parse(fs.readFileSync(runtimeFile, 'utf8')).token;
    client = startMcp(runtimeFile);
    await initialize(client);

    const changed = await client.call('tools/call', {
      name: 'relay_set_feature',
      arguments: { id: 'aiDirectory', enabled: false },
    });
    assert.equal(changed.result.isError, undefined);
    assert.equal(store.readSettings().host.features.aiDirectory, false);

    await client.call('tools/call', {
      name: 'relay_select_provider', arguments: { provider: 'trae' },
    });
    assert.equal(store.readSettings().host.provider, 'trae');

    await client.call('tools/call', {
      name: 'relay_select_provider', arguments: { provider: 'codex' },
    });
    assert.equal(store.readSettings().host.provider, 'codex');

    const invalidProvider = await client.call('tools/call', {
      name: 'relay_select_provider', arguments: { provider: 'claude' },
    });
    assert.equal(invalidProvider.result.isError, true);

    const sent = await client.call('tools/call', {
      name: 'relay_send_notification',
      arguments: { title: 'Trae', body: 'MCP notification' },
    });
    const notice = JSON.parse(sent.result.content[0].text);
    assert.equal(notice.source, 'mcp');
    assert.equal(notice.delivery, 'sent-to-simulator');

    await host.stop();
    await host.start();
    const secondToken = JSON.parse(fs.readFileSync(runtimeFile, 'utf8')).token;
    assert.notEqual(firstToken, secondToken);
    const status = await client.call('tools/call', {
      name: 'relay_get_status', arguments: {},
    });
    assert.equal(status.result.isError, undefined);
    assert.equal(JSON.parse(status.result.content[0].text).runtime.apiState, 'running');
  } finally {
    if (client) client.stop();
    await host.stop();
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('host configure endpoint writes Codex/Gemini entries into HOME', async () => {
  const directory = temporaryDirectory();
  const prevHome = process.env.HOME;
  process.env.HOME = directory;
  const { host, runtimeFile } = setup(directory);
  try {
    await host.start();
    const codex = await request(runtimeFile, '/v1/providers/codex/configure', { method: 'POST' });
    assert.equal(codex.status, 200);
    assert.ok(codex.body.result.snapshot.runtime.software);
    const toml = fs.readFileSync(path.join(directory, '.codex', 'config.toml'), 'utf8');
    assert.match(toml, /\[mcp_servers\.relay-host\]/);

    const gemini = await request(runtimeFile, '/v1/providers/gemini/configure', { method: 'POST' });
    assert.equal(gemini.status, 200);
    const settings = JSON.parse(fs.readFileSync(path.join(directory, '.gemini', 'settings.json'), 'utf8'));
    assert.equal(settings.mcpServers['relay-host'].command, 'node');

    assert.equal(
      (await request(runtimeFile, '/v1/providers/claude/configure', { method: 'POST' })).status,
      400,
    );
  } finally {
    process.env.HOME = prevHome;
    await host.stop();
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('provider-config is idempotent and preserves existing Gemini settings', () => {
  const directory = temporaryDirectory();
  const prevHome = process.env.HOME;
  process.env.HOME = directory;
  try {
    const pc = require('../electron/provider-config.cjs');
    const opts = { runtimeFile: '/tmp/r.json', serverPath: '/tmp/s.cjs', projectRoot: directory };
    fs.mkdirSync(path.join(directory, '.gemini'), { recursive: true });
    fs.writeFileSync(
      path.join(directory, '.gemini', 'settings.json'),
      JSON.stringify({ model: 'gemini-2.0-flash', mcpServers: { other: { command: 'x' } } }),
    );
    pc.configureProvider('gemini', opts);
    const data = JSON.parse(fs.readFileSync(path.join(directory, '.gemini', 'settings.json'), 'utf8'));
    assert.equal(data.model, 'gemini-2.0-flash');
    assert.equal(data.mcpServers.other.command, 'x');
    assert.equal(data.mcpServers['relay-host'].command, 'node');

    pc.configureProvider('codex', opts);
    pc.configureProvider('codex', opts);
    const toml = fs.readFileSync(path.join(directory, '.codex', 'config.toml'), 'utf8');
    assert.equal((toml.match(/\[mcp_servers\.relay-host\]/g) || []).length, 1);
  } finally {
    process.env.HOME = prevHome;
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('model defaults to auto and can be pinned via API and MCP', async () => {
  const directory = temporaryDirectory();
  const { store, host, runtimeFile } = setup(directory);
  let client;
  try {
    await host.start();

    const status = await request(runtimeFile, '/v1/status');
    assert.equal(status.body.result.settings.model, 'auto');

    const pinned = await request(runtimeFile, '/v1/model', {
      method: 'POST', body: { model: '  gpt-4o  ' },
    });
    assert.equal(pinned.status, 200);
    assert.equal(pinned.body.result.settings.model, 'gpt-4o');
    assert.equal(store.readSettings().host.model, 'gpt-4o');

    const reset = await request(runtimeFile, '/v1/model', { method: 'POST', body: { model: '' } });
    assert.equal(reset.body.result.settings.model, 'auto');

    assert.equal(
      (await request(runtimeFile, '/v1/model', { method: 'POST', body: { model: 123 } })).status,
      400,
    );
    assert.equal(
      (await request(runtimeFile, '/v1/model', { method: 'POST', body: { model: 'x', extra: 1 } })).status,
      400,
    );
    assert.equal((await request(runtimeFile, '/v1/model', { method: 'GET' })).status, 405);

    client = startMcp(runtimeFile);
    await initialize(client);
    const viaMcp = await client.call('tools/call', {
      name: 'relay_set_model', arguments: { model: 'claude-3-5-sonnet' },
    });
    assert.equal(viaMcp.result.isError, undefined);
    const after = await client.call('tools/call', { name: 'relay_get_status', arguments: {} });
    assert.equal(JSON.parse(after.result.content[0].text).settings.model, 'claude-3-5-sonnet');

    const bad = await client.call('tools/call', {
      name: 'relay_set_model', arguments: { model: '   ' },
    });
    assert.equal(bad.result.isError, true);

    const notice = await client.call('tools/call', {
      name: 'relay_send_notification',
      arguments: { title: 'Hi', body: 'there', model: 'gemini-2.0-flash' },
    });
    assert.equal(JSON.parse(notice.result.content[0].text).model, 'gemini-2.0-flash');
  } finally {
    if (client) client.stop();
    await host.stop();
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('settings migration defaults missing model to auto and preserves a pinned model', () => {
  const directory = temporaryDirectory();
  try {
    const store = createSettingsStore(path.join(directory, 'settings.json'));
    const defaults = store.readSettings();
    assert.equal(defaults.host.model, 'auto');

    store.writeSettings({
      ...defaults,
      host: { enabled: true, features: { notifications: true, aiDirectory: true }, provider: 'none' },
    });
    assert.equal(store.readSettings().host.model, 'auto');

    store.writeSettings({ ...defaults, host: { ...defaults.host, model: 'o3-mini' } });
    assert.equal(store.readSettings().host.model, 'o3-mini');

    store.writeSettings({ ...defaults, host: { ...defaults.host, model: '   ' } });
    assert.equal(store.readSettings().host.model, 'auto');
    store.writeSettings({ ...defaults, host: { ...defaults.host, model: 42 } });
    assert.equal(store.readSettings().host.model, 'auto');
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('typed notifications validate options and only ring in away mode', async () => {
  const directory = temporaryDirectory();
  const { host, runtimeFile } = setup(directory);
  try {
    await host.start();

    assert.equal((await request(runtimeFile, '/v1/notifications', {
      method: 'POST', body: { title: 'I', body: 'b', type: 'info', options: ['a', 'b'] },
    })).status, 400);
    assert.equal((await request(runtimeFile, '/v1/notifications', {
      method: 'POST', body: { title: 'A', body: 'b', type: 'approval' },
    })).status, 400);
    assert.equal((await request(runtimeFile, '/v1/notifications', {
      method: 'POST', body: { title: 'A', body: 'b', type: 'approval', options: ['only'] },
    })).status, 400);
    assert.equal((await request(runtimeFile, '/v1/notifications', {
      method: 'POST', body: { title: 'A', body: 'b', type: 'nope' },
    })).status, 400);

    const deskWarn = await request(runtimeFile, '/v1/notifications', {
      method: 'POST', body: { title: 'W', body: 'desk', type: 'warning' },
    });
    assert.equal(deskWarn.body.result.type, 'warning');
    assert.equal(deskWarn.body.result.ring, undefined);

    assert.equal((await request(runtimeFile, '/v1/notification-mode', {
      method: 'POST', body: { mode: 'sleep' },
    })).status, 400);
    const away = await request(runtimeFile, '/v1/notification-mode', {
      method: 'POST', body: { mode: 'away' },
    });
    assert.equal(away.body.result.settings.notificationMode, 'away');

    const awayWarn = await request(runtimeFile, '/v1/notifications', {
      method: 'POST', body: { title: 'W2', body: 'away', type: 'warning' },
    });
    assert.equal(awayWarn.body.result.ring, true);
    const awayInfo = await request(runtimeFile, '/v1/notifications', {
      method: 'POST', body: { title: 'I2', body: 'away', type: 'info' },
    });
    assert.equal(awayInfo.body.result.ring, undefined);
    assert.equal(awayInfo.body.result.acknowledged, false);
  } finally {
    await host.stop();
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('approval and question notices can be answered and warnings acknowledged', async () => {
  const directory = temporaryDirectory();
  const { host, runtimeFile } = setup(directory);
  try {
    await host.start();

    const question = await request(runtimeFile, '/v1/notifications', {
      method: 'POST', body: { title: 'Pick', body: 'one', type: 'question', options: ['A', 'B'] },
    });
    const qId = question.body.result.id;
    assert.equal(question.body.result.options.length, 2);

    assert.equal((await request(runtimeFile, `/v1/notifications/${qId}/answer`, {
      method: 'POST', body: { option: 'Z' },
    })).status, 400);
    assert.equal((await request(runtimeFile, `/v1/notifications/missing/answer`, {
      method: 'POST', body: { option: 'A' },
    })).status, 404);

    const answered = await request(runtimeFile, `/v1/notifications/${qId}/answer`, {
      method: 'POST', body: { option: 'B' },
    });
    assert.equal(answered.status, 200);
    const answeredNotice = answered.body.result.notices.find((n) => n.id === qId);
    assert.equal(answeredNotice.acknowledged, true);
    assert.equal(answeredNotice.answer, 'B');
    assert.equal(answeredNotice.ring, false);

    assert.equal((await request(runtimeFile, `/v1/notifications/${qId}/answer`, {
      method: 'POST', body: { option: 'A' },
    })).status, 200);

    const warning = await request(runtimeFile, '/v1/notifications', {
      method: 'POST', body: { title: 'Warn', body: 'x', type: 'warning' },
    });
    const wId = warning.body.result.id;
    assert.equal((await request(runtimeFile, `/v1/notifications/${wId}/answer`, {
      method: 'POST', body: { option: 'x' },
    })).status, 409);
    const acked = await request(runtimeFile, `/v1/notifications/${wId}/acknowledge`, { method: 'POST' });
    assert.equal(acked.status, 200);
    assert.equal(acked.body.result.notices.find((n) => n.id === wId).acknowledged, true);
    assert.equal((await request(runtimeFile, `/v1/notifications/${wId}/acknowledge`, { method: 'POST' })).status, 200);
  } finally {
    await host.stop();
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('MCP reads notification history and approval ask resolves with the chosen answer', async () => {
  const directory = temporaryDirectory();
  const { host, runtimeFile } = setup(directory);
  let client;
  try {
    await host.start();
    client = startMcp(runtimeFile);
    await initialize(client);

    await request(runtimeFile, '/v1/notifications', {
      method: 'POST', body: { title: 'From API', body: 'hi', type: 'info' },
    });
    const got = await client.call('tools/call', { name: 'relay_get_notifications', arguments: {} });
    const parsed = JSON.parse(got.result.content[0].text);
    assert.ok(Array.isArray(parsed.notices));
    assert.equal(parsed.notices[0].title, 'From API');

    const badOptions = await client.call('tools/call', {
      name: 'relay_send_notification',
      arguments: { title: 'X', body: 'y', type: 'approval', options: ['one'] },
    });
    assert.equal(badOptions.result.isError, true);

    const askCall = client.call('tools/call', {
      name: 'relay_send_notification',
      arguments: { title: 'Approve?', body: 'x', type: 'approval', options: ['Yes', 'No'] },
    });
    let pending;
    for (let i = 0; i < 40; i++) {
      await sleep(25);
      const list = await request(runtimeFile, '/v1/notifications');
      pending = list.body.result.notices.find((n) => n.title === 'Approve?');
      if (pending) break;
    }
    assert.ok(pending, 'approval notice registered on host');
    assert.equal(pending.acknowledged, false);

    await request(runtimeFile, `/v1/notifications/${pending.id}/answer`, {
      method: 'POST', body: { option: 'Yes' },
    });
    const askResult = JSON.parse((await askCall).result.content[0].text);
    assert.equal(askResult.answer, 'Yes');
    assert.equal(askResult.timeout, false);
  } finally {
    if (client) client.stop();
    await host.stop();
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('notification history persists across a host restart', async () => {
  const directory = temporaryDirectory();
  const { host, runtimeFile } = setup(directory);
  try {
    await host.start();
    await request(runtimeFile, '/v1/notifications', {
      method: 'POST', body: { title: 'Persist', body: 'me', type: 'info' },
    });
    await host.stop();

    const store = createSettingsStore(path.join(directory, 'settings.json'));
    const host2 = createHostControl({
      ...store,
      runtimeFile,
      serverPath: path.join(directory, 'mcp-server.cjs'),
      projectRoot: directory,
      canDisplay: () => true,
      onNotice: () => {},
    });
    const snap = host2.snapshot();
    assert.equal(snap.notices.length, 1);
    assert.equal(snap.notices[0].title, 'Persist');
    assert.equal(snap.notices[0].type, 'info');
  } finally {
    await host.stop();
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
