import { DEFAULT_SETTINGS } from './data';
import type {
  AiSoftwareId,
  HostFeatureId,
  HostNotice,
  HostNoticeType,
  HostNotificationMode,
  HostProvider,
  HostSnapshot,
  Settings,
} from './types';

export type FsStatusState = 'connecting' | 'connected' | 'disconnected' | 'error';

export interface FsStatus {
  state: FsStatusState;
  message?: string;
}

export type FsEvent = Record<string, string>;

export type FsCommandAction = 'answer' | 'transfer' | 'hangup';

export interface FsCommandResult {
  ok: boolean;
  reason?: string;
  reply?: string;
}

interface DesktopBridge {
  loadSettings(): Promise<Settings>;
  saveSettings(settings: Settings): Promise<Settings>;
  appInfo(): Promise<{ version: string; platform: string }>;
  fsConnect(config: { host: string; port: number; password: string }): Promise<FsCommandResult>;
  fsDisconnect(): Promise<FsCommandResult>;
  fsCommand(
    action: FsCommandAction,
    uuid: string,
    target?: string,
  ): Promise<FsCommandResult>;
  onFsEvent(listener: (event: FsEvent) => void): () => void;
  onFsStatus(listener: (status: FsStatus) => void): () => void;
  hostGetState(): Promise<HostSnapshot>;
  hostSetEnabled(enabled: boolean): Promise<HostSnapshot>;
  hostSetFeature(id: HostFeatureId, enabled: boolean): Promise<HostSnapshot>;
  hostSelectProvider(provider: HostProvider): Promise<HostSnapshot>;
  hostSetModel(model: string): Promise<HostSnapshot>;
  hostSetNotificationMode(mode: HostNotificationMode): Promise<HostSnapshot>;
  hostAnswerNotification(id: string, option: string): Promise<HostSnapshot>;
  hostAcknowledgeNotification(id: string): Promise<HostSnapshot>;
  hostConfigureProvider(provider: AiSoftwareId): Promise<{ snapshot: HostSnapshot; written?: string }>;
  hostNotify(input: {
    title: string;
    body: string;
    model?: string;
    type?: HostNoticeType;
    warning?: boolean;
    options?: string[];
  }): Promise<HostNotice>;
  onHostChanged(listener: (snapshot: HostSnapshot) => void): () => void;
  onHostNotice(listener: (notice: HostNotice) => void): () => void;
}

declare global {
  interface Window {
    relayDesktop?: DesktopBridge;
  }
}

const STORAGE_KEY = 'relay.settings.v1';

function merge(next?: Partial<Settings> | null): Settings {
  const base = next ?? {};
  return {
    ...DEFAULT_SETTINGS,
    ...base,
    mode: base.mode === 'sip' ? 'sip' : 'simulator',
    sip: { ...DEFAULT_SETTINGS.sip, ...(base.sip ?? {}) },
    routing: { ...DEFAULT_SETTINGS.routing, ...(base.routing ?? {}) },
    esl: { ...DEFAULT_SETTINGS.esl, ...(base.esl ?? {}) },
    host: {
      enabled: typeof base.host?.enabled === 'boolean'
        ? base.host.enabled
        : DEFAULT_SETTINGS.host.enabled,
      features: {
        notifications: typeof base.host?.features?.notifications === 'boolean'
          ? base.host.features.notifications
          : DEFAULT_SETTINGS.host.features.notifications,
        aiDirectory: typeof base.host?.features?.aiDirectory === 'boolean'
          ? base.host.features.aiDirectory
          : DEFAULT_SETTINGS.host.features.aiDirectory,
      },
      provider:
        base.host?.provider === 'trae' ||
        base.host?.provider === 'codex' ||
        base.host?.provider === 'gemini'
          ? base.host.provider
          : 'none',
      model:
        typeof base.host?.model === 'string' && base.host.model.trim()
          ? base.host.model.trim().slice(0, 64)
          : 'auto',
      notificationMode: base.host?.notificationMode === 'away' ? 'away' : 'desk',
    },
  };
}

const webHostListeners = new Set<(snapshot: HostSnapshot) => void>();
const webNoticeListeners = new Set<(notice: HostNotice) => void>();
const webNotices: HostNotice[] = [];
let webNoticeSeq = 0;

function readWebSettings(): Settings {
  try {
    return merge(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null'));
  } catch {
    return merge(null);
  }
}

function writeWebSettings(settings: Settings): Settings {
  const merged = merge(settings);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
  } catch {
    /* storage disabled — keep the in-memory value */
  }
  return merged;
}

function webHostSnapshot(): HostSnapshot {
  const host = readWebSettings().host;
  return {
    settings: { ...host, features: { ...host.features } },
    runtime: { kind: 'web', apiState: 'unavailable', lastMcpRequestAt: null },
    notices: webNotices.map((notice) => ({ ...notice })),
  };
}

function updateWebHost(mutator: (host: Settings['host']) => Settings['host']): HostSnapshot {
  const settings = readWebSettings();
  writeWebSettings({ ...settings, host: mutator(settings.host) });
  const snapshot = webHostSnapshot();
  webHostListeners.forEach((listener) => listener(snapshot));
  return snapshot;
}

/** Browser fallback so the renderer can run without Electron (design review, tests). */
const webBridge: DesktopBridge = {
  async loadSettings() {
    return readWebSettings();
  },
  async saveSettings(settings) {
    return writeWebSettings(settings);
  },
  async appInfo() {
    const ua = navigator.userAgent;
    const platform = ua.includes('Mac') ? 'darwin' : ua.includes('Win') ? 'win32' : 'web';
    return { version: '0.1.0', platform };
  },
  async fsConnect() {
    return { ok: false, reason: 'no-electron' };
  },
  async fsDisconnect() {
    return { ok: false, reason: 'no-electron' };
  },
  async fsCommand() {
    return { ok: false, reason: 'no-electron' };
  },
  onFsEvent() {
    return () => {};
  },
  onFsStatus() {
    return () => {};
  },
  async hostGetState() {
    return webHostSnapshot();
  },
  async hostSetEnabled(enabled) {
    return updateWebHost((host) => ({ ...host, enabled }));
  },
  async hostSetFeature(id, enabled) {
    return updateWebHost((host) => ({
      ...host,
      features: { ...host.features, [id]: enabled },
    }));
  },
  async hostSelectProvider(provider) {
    if (
      provider !== 'none' &&
      provider !== 'trae' &&
      provider !== 'codex' &&
      provider !== 'gemini'
    ) {
      throw new Error('provider-unsupported');
    }
    return updateWebHost((host) => ({ ...host, provider }));
  },
  async hostSetModel(model) {
    const next = typeof model === 'string' && model.trim() ? model.trim().slice(0, 64) : 'auto';
    return updateWebHost((host) => ({ ...host, model: next }));
  },
  async hostSetNotificationMode(mode) {
    const next = mode === 'away' ? 'away' : 'desk';
    return updateWebHost((host) => ({ ...host, notificationMode: next }));
  },
  async hostAnswerNotification(id, option) {
    const notice = webNotices.find((entry) => entry.id === id);
    if (!notice) throw new Error('not-found');
    if (notice.type !== 'approval' && notice.type !== 'question') throw new Error('not-answerable');
    if (!notice.options?.includes(option)) throw new Error('invalid-option');
    notice.answer = option;
    notice.acknowledged = true;
    notice.ring = false;
    const snapshot = webHostSnapshot();
    webHostListeners.forEach((listener) => listener(snapshot));
    return snapshot;
  },
  async hostAcknowledgeNotification(id) {
    const notice = webNotices.find((entry) => entry.id === id);
    if (!notice) throw new Error('not-found');
    notice.acknowledged = true;
    notice.ring = false;
    const snapshot = webHostSnapshot();
    webHostListeners.forEach((listener) => listener(snapshot));
    return snapshot;
  },
  async hostConfigureProvider() {
    throw new Error('web-unavailable');
  },
  async hostNotify(input) {
    const settings = readWebSettings();
    if (!settings.host.features.notifications) throw new Error('feature-disabled');
    const title = input.title.trim();
    const body = input.body.trim();
    if (!title || title.length > 80 || body.length > 2000) {
      throw new Error('invalid-notification');
    }
    const type: HostNoticeType =
      input.type === 'warning' || input.type === 'approval' || input.type === 'question'
        ? input.type
        : input.warning === true
          ? 'warning'
          : 'info';
    const options =
      (type === 'approval' || type === 'question') && Array.isArray(input.options)
        ? input.options.map((opt) => opt.trim()).slice(0, 4)
        : undefined;
    const notice: HostNotice = {
      id: `web-notice-${Date.now()}-${webNoticeSeq++}`,
      title,
      body,
      source: 'ui',
      createdAt: Date.now(),
      type,
      acknowledged: false,
      delivery: settings.mode === 'simulator' ? 'sent-to-simulator' : 'queued',
      reason: settings.mode === 'simulator' ? undefined : 'physical-delivery-unavailable',
    };
    if (typeof input.model === 'string' && input.model.trim()) notice.model = input.model.trim();
    if (options) notice.options = options;
    if (settings.host.notificationMode === 'away' && type !== 'info') notice.ring = true;
    webNotices.unshift(notice);
    if (webNotices.length > 50) webNotices.length = 50;
    if (notice.delivery === 'sent-to-simulator') {
      webNoticeListeners.forEach((listener) => listener({ ...notice }));
    }
    const snapshot = webHostSnapshot();
    webHostListeners.forEach((listener) => listener(snapshot));
    return notice;
  },
  onHostChanged(listener) {
    webHostListeners.add(listener);
    return () => webHostListeners.delete(listener);
  },
  onHostNotice(listener) {
    webNoticeListeners.add(listener);
    return () => webNoticeListeners.delete(listener);
  },
};

export const desktop: DesktopBridge = window.relayDesktop ?? webBridge;
