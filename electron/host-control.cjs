'use strict';

const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const { configureProvider: writeProviderConfig, detectSoftware } = require('./provider-config.cjs');

const FEATURE_IDS = new Set(['notifications', 'aiDirectory']);
const PROVIDER_IDS = new Set(['trae', 'codex', 'gemini']);
const NOTICE_TYPES = new Set(['info', 'warning', 'approval', 'question']);
const MAX_BODY = 16 * 1024;
const MAX_NOTICES = 50;
const MAX_OPTION_LEN = 40;
const MAX_OPTIONS = 4;
const ASK_TIMEOUT_MS = 5 * 60 * 1000;
const SOFTWARE_CACHE_TTL = 30 * 1000;

class HostError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

function createHostControl(options) {
  const {
    readSettings,
    writeSettings,
    runtimeFile,
    serverPath,
    projectRoot,
    onChange = () => {},
    onNotice = () => {},
    canDisplay = () => false,
  } = options;

  let server = null;
  let token = '';
  let baseUrl;
  let apiState = 'stopped';
  let apiError;
  let lastMcpRequestAt = null;
  let instanceId = '';
  let noticeSeq = 0;
  let softwareCache = null;
  let softwareCacheAt = 0;
  const notices = [];
  const pending = new Map();
  const historyFile = path.join(path.dirname(runtimeFile), 'relay-host.notifications.json');

  function loadHistory() {
    try {
      const parsed = JSON.parse(fs.readFileSync(historyFile, 'utf8'));
      if (Array.isArray(parsed)) {
        for (const entry of parsed) {
          if (entry && typeof entry.id === 'string') notices.push(entry);
        }
        if (notices.length > MAX_NOTICES) notices.length = MAX_NOTICES;
      }
    } catch {
      /* no history yet */
    }
  }

  function saveHistory() {
    try {
      fs.mkdirSync(path.dirname(historyFile), { recursive: true });
      const temporary = `${historyFile}.${process.pid}.tmp`;
      fs.writeFileSync(temporary, JSON.stringify(notices), { encoding: 'utf8', mode: 0o600 });
      fs.renameSync(temporary, historyFile);
      fs.chmodSync(historyFile, 0o600);
    } catch {
      /* best-effort persistence */
    }
  }

  loadHistory();

  function detectSoftwareCached() {
    const now = Date.now();
    if (softwareCache && now - softwareCacheAt < SOFTWARE_CACHE_TTL) return softwareCache;
    try {
      softwareCache = detectSoftware({ runtimeFile, serverPath, projectRoot });
    } catch {
      softwareCache = softwareCache || {
        trae: { installed: true, configured: false, installCommand: '' },
        codex: { installed: false, configured: false, installCommand: '' },
        gemini: { installed: false, configured: false, installCommand: '' },
      };
    }
    softwareCacheAt = now;
    return softwareCache;
  }

  function snapshot() {
    const settings = readSettings();
    return {
      settings: {
        enabled: settings.host.enabled,
        features: { ...settings.host.features },
        provider: settings.host.provider,
        model: settings.host.model,
        notificationMode: settings.host.notificationMode,
      },
      runtime: {
        kind: 'electron',
        apiState,
        address: baseUrl,
        lastMcpRequestAt,
        error: apiError,
        software: detectSoftwareCached(),
      },
      notices: notices.map((notice) => ({ ...notice })),
    };
  }

  function emit() {
    onChange(snapshot());
  }

  function updateSettings(mutator) {
    const next = mutator(readSettings());
    const saved = writeSettings(next);
    emit();
    return saved;
  }

  async function start() {
    if (server || apiState === 'starting') return;
    if (!readSettings().host.enabled) {
      apiState = 'stopped';
      emit();
      return;
    }

    apiState = 'starting';
    apiError = undefined;
    emit();

    token = crypto.randomBytes(32).toString('hex');
    instanceId = crypto.randomBytes(16).toString('hex');
    const nextServer = http.createServer((req, res) => {
      void handle(req, res);
    });
    nextServer.requestTimeout = 310000;
    nextServer.headersTimeout = 5000;
    server = nextServer;

    try {
      await new Promise((resolve, reject) => {
        nextServer.once('error', reject);
        nextServer.listen(0, '127.0.0.1', resolve);
      });
      const address = nextServer.address();
      if (!address || typeof address === 'string') throw new Error('invalid-address');
      baseUrl = `http://127.0.0.1:${address.port}`;
      writeRuntimeFile();
      apiState = 'running';
      emit();
    } catch (error) {
      server = null;
      baseUrl = undefined;
      apiState = 'error';
      apiError = error && error.message ? error.message : String(error);
      try {
        nextServer.close();
      } catch {
        /* listener never opened */
      }
      emit();
    }
  }

  async function stop() {
    const current = server;
    server = null;
    baseUrl = undefined;
    apiState = 'stopped';
    apiError = undefined;
    clearRuntimeFile();
    if (current) {
      current.closeAllConnections?.();
      await new Promise((resolve) => current.close(resolve));
    }
    emit();
  }

  async function refresh() {
    if (!readSettings().host.enabled) {
      if (server) await stop();
      else emit();
    } else if (!server) {
      await start();
    } else {
      emit();
    }
  }

  async function setEnabled(enabled) {
    updateSettings((settings) => ({
      ...settings,
      host: { ...settings.host, enabled: Boolean(enabled) },
    }));
    if (enabled) await start();
    else await stop();
    return snapshot();
  }

  function setFeature(id, enabled) {
    if (!FEATURE_IDS.has(id) || typeof enabled !== 'boolean') {
      throw new HostError(400, 'invalid-feature');
    }
    updateSettings((settings) => ({
      ...settings,
      host: {
        ...settings.host,
        features: { ...settings.host.features, [id]: enabled },
      },
    }));
    return snapshot();
  }

  function selectProvider(provider) {
    if (provider !== 'none' && !PROVIDER_IDS.has(provider)) {
      throw new HostError(400, 'provider-unsupported');
    }
    updateSettings((settings) => ({
      ...settings,
      host: { ...settings.host, provider },
    }));
    return snapshot();
  }

  function setModel(model) {
    if (typeof model !== 'string') {
      throw new HostError(400, 'invalid-model');
    }
    const trimmed = model.trim();
    const next = trimmed ? trimmed.slice(0, 64) : 'auto';
    updateSettings((settings) => ({
      ...settings,
      host: { ...settings.host, model: next },
    }));
    return snapshot();
  }

  function configureProvider(provider) {
    if (!PROVIDER_IDS.has(provider)) {
      throw new HostError(400, 'provider-unsupported');
    }
    const result = writeProviderConfig(provider, { runtimeFile, serverPath, projectRoot });
    softwareCache = null;
    softwareCacheAt = 0;
    emit();
    return { ...result, snapshot: snapshot() };
  }

  function notify(input, source) {
    if (!readSettings().host.features.notifications) {
      throw new HostError(409, 'feature-disabled');
    }
    if (!input || typeof input.title !== 'string' || typeof input.body !== 'string') {
      throw new HostError(400, 'invalid-notification');
    }
    const title = input.title.trim();
    const body = input.body.trim();
    if (!title || title.length > 80 || body.length > 2000) {
      throw new HostError(400, 'invalid-notification');
    }
    let model;
    if (input.model !== undefined) {
      if (typeof input.model !== 'string') {
        throw new HostError(400, 'invalid-notification');
      }
      const trimmedModel = input.model.trim();
      if (trimmedModel) model = trimmedModel.slice(0, 64);
    }

    let type = 'info';
    if (input.type !== undefined) {
      if (typeof input.type !== 'string' || !NOTICE_TYPES.has(input.type)) {
        throw new HostError(400, 'invalid-notification');
      }
      type = input.type;
    } else if (input.warning === true) {
      type = 'warning';
    }

    let options;
    if (type === 'approval' || type === 'question') {
      if (
        !Array.isArray(input.options) ||
        input.options.length < 2 ||
        input.options.length > MAX_OPTIONS ||
        input.options.some(
          (opt) => typeof opt !== 'string' || !opt.trim() || opt.length > MAX_OPTION_LEN,
        )
      ) {
        throw new HostError(400, 'invalid-notification');
      }
      options = input.options.map((opt) => opt.trim().slice(0, MAX_OPTION_LEN));
    } else if (input.options !== undefined) {
      throw new HostError(400, 'invalid-notification');
    }

    const settings = readSettings();
    const notice = {
      id: `notice-${Date.now()}-${noticeSeq++}`,
      title,
      body,
      source: source === 'mcp' ? 'mcp' : 'ui',
      createdAt: Date.now(),
      type,
      acknowledged: false,
      delivery: 'queued',
    };
    if (model) notice.model = model;
    if (options) notice.options = options;
    if (settings.host.notificationMode === 'away' && type !== 'info') notice.ring = true;
    if (settings.mode === 'simulator') {
      if (canDisplay()) notice.delivery = 'sent-to-simulator';
      else notice.reason = 'no-window';
    } else {
      notice.reason = 'physical-delivery-unavailable';
    }

    notices.unshift(notice);
    if (notices.length > MAX_NOTICES) notices.length = MAX_NOTICES;
    if (type === 'approval' || type === 'question') pending.set(notice.id, { resolve: null, timer: null });
    saveHistory();
    if (notice.delivery === 'sent-to-simulator') onNotice({ ...notice });
    emit();
    return notice;
  }

  function settlePending(id, value) {
    const entry = pending.get(id);
    if (!entry) return;
    pending.delete(id);
    if (entry.timer) clearTimeout(entry.timer);
    if (typeof entry.resolve === 'function') entry.resolve(value);
  }

  function answerNotification(id, option) {
    const notice = notices.find((entry) => entry.id === id);
    if (!notice) throw new HostError(404, 'not-found');
    if (notice.type !== 'approval' && notice.type !== 'question') {
      throw new HostError(409, 'not-answerable');
    }
    if (typeof option !== 'string' || !notice.options?.includes(option)) {
      throw new HostError(400, 'invalid-option');
    }
    notice.answer = option;
    notice.acknowledged = true;
    notice.ring = false;
    saveHistory();
    settlePending(id, { notice, answer: option, timeout: false });
    emit();
    return snapshot();
  }

  function acknowledgeNotification(id) {
    const notice = notices.find((entry) => entry.id === id);
    if (!notice) throw new HostError(404, 'not-found');
    if (!notice.acknowledged) {
      notice.acknowledged = true;
      notice.ring = false;
      saveHistory();
      settlePending(id, { notice, answer: null, timeout: false });
    }
    emit();
    return snapshot();
  }

  function askNotification(input, source) {
    const notice = notify(input, source);
    if (notice.type !== 'approval' && notice.type !== 'question') {
      return Promise.resolve({ notice, answer: null, timeout: false });
    }
    return new Promise((resolve) => {
      const entry = pending.get(notice.id);
      if (!entry) {
        resolve({ notice, answer: null, timeout: false });
        return;
      }
      entry.resolve = resolve;
      entry.timer = setTimeout(() => {
        notice.acknowledged = true;
        notice.ring = false;
        saveHistory();
        settlePending(notice.id, { notice, answer: null, timeout: true });
        emit();
      }, ASK_TIMEOUT_MS);
    });
  }

  function setNotificationMode(mode) {
    if (mode !== 'desk' && mode !== 'away') {
      throw new HostError(400, 'invalid-notification-mode');
    }
    updateSettings((settings) => ({
      ...settings,
      host: { ...settings.host, notificationMode: mode },
    }));
    return snapshot();
  }

  function writeRuntimeFile() {
    fs.mkdirSync(path.dirname(runtimeFile), { recursive: true });
    const temporary = `${runtimeFile}.${process.pid}.${instanceId}.tmp`;
    const payload = JSON.stringify({
      version: 1,
      instanceId,
      pid: process.pid,
      baseUrl,
      token,
      createdAt: new Date().toISOString(),
    });
    fs.writeFileSync(temporary, payload, { encoding: 'utf8', mode: 0o600 });
    fs.chmodSync(temporary, 0o600);
    fs.renameSync(temporary, runtimeFile);
    fs.chmodSync(runtimeFile, 0o600);
  }

  function clearRuntimeFile() {
    try {
      const current = JSON.parse(fs.readFileSync(runtimeFile, 'utf8'));
      if (current.instanceId === instanceId) fs.unlinkSync(runtimeFile);
    } catch {
      /* no runtime file for this instance */
    }
  }

  function authenticated(req) {
    const address = server && server.address();
    const expectedHost = address && typeof address !== 'string'
      ? `127.0.0.1:${address.port}`
      : '';
    if (req.headers.host !== expectedHost) return false;
    if (req.socket.remoteAddress !== '127.0.0.1') return false;
    const header = req.headers.authorization || '';
    const supplied = header.startsWith('Bearer ') ? header.slice(7) : '';
    const expectedHash = crypto.createHash('sha256').update(token).digest();
    const suppliedHash = crypto.createHash('sha256').update(supplied).digest();
    return crypto.timingSafeEqual(expectedHash, suppliedHash);
  }

  function sendJson(res, status, payload) {
    if (res.writableEnded) return;
    const body = JSON.stringify(payload);
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': Buffer.byteLength(body),
      'Cache-Control': 'no-store',
    });
    res.end(body);
  }

  function readJson(req) {
    return new Promise((resolve, reject) => {
      let body = '';
      let settled = false;
      req.setEncoding('utf8');
      req.on('data', (chunk) => {
        if (settled) return;
        body += chunk;
        if (Buffer.byteLength(body) > MAX_BODY) {
          settled = true;
          reject(new HostError(413, 'body-too-large'));
        }
      });
      req.on('end', () => {
        if (settled) return;
        settled = true;
        try {
          const parsed = JSON.parse(body || '{}');
          if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object') {
            reject(new HostError(400, 'invalid-json'));
          } else resolve(parsed);
        } catch {
          reject(new HostError(400, 'invalid-json'));
        }
      });
      req.on('error', () => {
        if (!settled) reject(new HostError(400, 'invalid-request'));
      });
    });
  }

  async function handle(req, res) {
    try {
      if (!authenticated(req)) throw new HostError(401, 'unauthorized');
      lastMcpRequestAt = Date.now();

      const url = new URL(req.url, 'http://127.0.0.1');
      let result;
      if (url.pathname === '/v1/status') {
        if (req.method !== 'GET') throw new HostError(405, 'method-not-allowed');
        result = snapshot();
      } else if (url.pathname === '/v1/features') {
        if (req.method !== 'GET') throw new HostError(405, 'method-not-allowed');
        result = { features: snapshot().settings.features };
      } else if (url.pathname.startsWith('/v1/features/')) {
        if (req.method !== 'PATCH') throw new HostError(405, 'method-not-allowed');
        const id = decodeURIComponent(url.pathname.slice('/v1/features/'.length));
        const body = await readJson(req);
        if (Object.keys(body).some((key) => key !== 'enabled')) {
          throw new HostError(400, 'invalid-feature');
        }
        result = setFeature(id, body.enabled);
      } else if (url.pathname === '/v1/provider') {
        if (req.method !== 'POST') throw new HostError(405, 'method-not-allowed');
        const body = await readJson(req);
        if (Object.keys(body).some((key) => key !== 'provider')) {
          throw new HostError(400, 'provider-unconfigured');
        }
        result = selectProvider(body.provider);
      } else if (url.pathname.startsWith('/v1/providers/') && url.pathname.endsWith('/configure')) {
        if (req.method !== 'POST') throw new HostError(405, 'method-not-allowed');
        const id = decodeURIComponent(
          url.pathname.slice('/v1/providers/'.length, -'/configure'.length),
        );
        result = configureProvider(id);
      } else if (url.pathname === '/v1/model') {
        if (req.method !== 'POST') throw new HostError(405, 'method-not-allowed');
        const body = await readJson(req);
        if (Object.keys(body).some((key) => key !== 'model')) {
          throw new HostError(400, 'invalid-model');
        }
        result = setModel(body.model);
      } else if (url.pathname === '/v1/notifications') {
        if (req.method === 'GET') {
          result = { notices: snapshot().notices };
        } else if (req.method === 'POST') {
          const body = await readJson(req);
          const allowed = ['title', 'body', 'model', 'type', 'options', 'warning'];
          if (Object.keys(body).some((key) => !allowed.includes(key))) {
            throw new HostError(400, 'invalid-notification');
          }
          result = notify(body, 'mcp');
        } else {
          throw new HostError(405, 'method-not-allowed');
        }
      } else if (url.pathname === '/v1/notifications/ask') {
        if (req.method !== 'POST') throw new HostError(405, 'method-not-allowed');
        const body = await readJson(req);
        const allowed = ['title', 'body', 'model', 'type', 'options', 'warning'];
        if (Object.keys(body).some((key) => !allowed.includes(key))) {
          throw new HostError(400, 'invalid-notification');
        }
        result = await askNotification(body, 'mcp');
      } else if (
        url.pathname.startsWith('/v1/notifications/') &&
        url.pathname.endsWith('/answer')
      ) {
        if (req.method !== 'POST') throw new HostError(405, 'method-not-allowed');
        const id = decodeURIComponent(
          url.pathname.slice('/v1/notifications/'.length, -'/answer'.length),
        );
        const body = await readJson(req);
        if (Object.keys(body).some((key) => key !== 'option')) {
          throw new HostError(400, 'invalid-option');
        }
        result = answerNotification(id, body.option);
      } else if (
        url.pathname.startsWith('/v1/notifications/') &&
        url.pathname.endsWith('/acknowledge')
      ) {
        if (req.method !== 'POST') throw new HostError(405, 'method-not-allowed');
        const id = decodeURIComponent(
          url.pathname.slice('/v1/notifications/'.length, -'/acknowledge'.length),
        );
        result = acknowledgeNotification(id);
      } else if (url.pathname === '/v1/notification-mode') {
        if (req.method !== 'POST') throw new HostError(405, 'method-not-allowed');
        const body = await readJson(req);
        if (Object.keys(body).some((key) => key !== 'mode')) {
          throw new HostError(400, 'invalid-notification-mode');
        }
        result = setNotificationMode(body.mode);
      } else {
        throw new HostError(404, 'not-found');
      }
      emit();
      sendJson(res, 200, { ok: true, result });
    } catch (error) {
      const status = error instanceof HostError ? error.status : 500;
      const code = error instanceof HostError ? error.code : 'internal-error';
      sendJson(res, status, { ok: false, error: code });
    }
  }

  return {
    snapshot,
    start,
    stop,
    refresh,
    setEnabled,
    setFeature,
    selectProvider,
    setModel,
    setNotificationMode,
    configureProvider,
    notify,
    askNotification,
    answerNotification,
    acknowledgeNotification,
  };
}

module.exports = { createHostControl, FEATURE_IDS };
