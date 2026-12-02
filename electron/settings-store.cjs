'use strict';

const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_SETTINGS = {
  locale: 'zh-Hant',
  mode: 'simulator',
  sip: {
    registrar: 'sip.relay.local',
    port: 5060,
    user: '4101',
    secret: '',
    transport: 'UDP',
    did: '+852 3000 8800',
  },
  routing: { prefix: '88', timeout: 12, fallback: 'handset' },
  esl: { host: '127.0.0.1', port: 8021, password: 'ClueCon' },
  host: {
    enabled: true,
    features: { notifications: true, aiDirectory: true },
    provider: 'none',
    model: 'auto',
    notificationMode: 'desk',
  },
};

const MODEL_MAX = 64;

function normalizeModel(value) {
  if (typeof value !== 'string') return 'auto';
  const trimmed = value.trim();
  if (!trimmed) return 'auto';
  return trimmed.slice(0, MODEL_MAX);
}

function normalizeNotificationMode(value) {
  return value === 'away' ? 'away' : 'desk';
}

function normalize(next) {
  const base = next && typeof next === 'object' ? next : {};
  const host = base.host && typeof base.host === 'object' ? base.host : {};
  const features = host.features && typeof host.features === 'object' ? host.features : {};
  return {
    ...DEFAULT_SETTINGS,
    ...base,
    mode: base.mode === 'sip' ? 'sip' : 'simulator',
    sip: { ...DEFAULT_SETTINGS.sip, ...(base.sip || {}) },
    routing: { ...DEFAULT_SETTINGS.routing, ...(base.routing || {}) },
    esl: { ...DEFAULT_SETTINGS.esl, ...(base.esl || {}) },
    host: {
      enabled: typeof host.enabled === 'boolean' ? host.enabled : DEFAULT_SETTINGS.host.enabled,
      features: {
        notifications: typeof features.notifications === 'boolean'
          ? features.notifications
          : DEFAULT_SETTINGS.host.features.notifications,
        aiDirectory: typeof features.aiDirectory === 'boolean'
          ? features.aiDirectory
          : DEFAULT_SETTINGS.host.features.aiDirectory,
      },
      provider:
        host.provider === 'trae' ||
        host.provider === 'codex' ||
        host.provider === 'gemini'
          ? host.provider
          : 'none',
      model: normalizeModel(host.model),
      notificationMode: normalizeNotificationMode(host.notificationMode),
    },
  };
}

function createSettingsStore(file) {
  const filename = () => typeof file === 'function' ? file() : file;
  return {
    readSettings() {
      try {
        return normalize(JSON.parse(fs.readFileSync(filename(), 'utf8')));
      } catch {
        return normalize(null);
      }
    },
    writeSettings(next) {
      const merged = normalize(next);
      const target = filename();
      fs.mkdirSync(path.dirname(target), { recursive: true });
      const temporary = `${target}.${process.pid}.tmp`;
      fs.writeFileSync(temporary, JSON.stringify(merged, null, 2), {
        encoding: 'utf8',
        mode: 0o600,
      });
      fs.renameSync(temporary, target);
      fs.chmodSync(target, 0o600);
      return merged;
    },
  };
}

module.exports = { DEFAULT_SETTINGS, normalize, createSettingsStore };
