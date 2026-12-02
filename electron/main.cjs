'use strict';

const { app, BrowserWindow, ipcMain, shell } = require('electron');
const path = require('node:path');
const { createEslClient } = require('./freeswitch.cjs');
const { createHostControl } = require('./host-control.cjs');
const { createSettingsStore } = require('./settings-store.cjs');

const isDev = Boolean(process.env.VITE_DEV_SERVER_URL);
const SETTINGS_FILE = () => path.join(app.getPath('userData'), 'settings.json');
const { readSettings, writeSettings } = createSettingsStore(SETTINGS_FILE);

let mainWindow = null;
let esl = null;
let hostControl = null;

function createWindow() {
  const win = new BrowserWindow({
    width: 1360,
    height: 900,
    minWidth: 1080,
    minHeight: 720,
    backgroundColor: '#f6f4ef',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    trafficLightPosition: { x: 18, y: 20 },
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  win.setMenuBarVisibility(false);
  mainWindow = win;
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null;
  });

  if (isDev) {
    win.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url);
    return { action: 'deny' };
  });
}

function sendToRenderer(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function teardownEsl() {
  if (esl) {
    esl.removeAllListeners();
    esl.disconnect();
    esl = null;
  }
}

function startEsl(config) {
  teardownEsl();
  esl = createEslClient(config);
  esl.on('status', (status) => sendToRenderer('fs:status', status));
  esl.on('event', (event) => sendToRenderer('fs:event', event));
  esl.connect();
}

app.whenReady().then(() => {
  const runtimeFile = isDev
    ? path.join(__dirname, '..', '.trae', 'relay-host.runtime.json')
    : path.join(app.getPath('userData'), 'relay-host.runtime.json');
  const serverPath = isDev
    ? path.join(__dirname, 'mcp-server.cjs')
    : path.join(process.resourcesPath, 'mcp', 'mcp-server.cjs');
  const projectRoot = app.getAppPath();

  hostControl = createHostControl({
    readSettings,
    writeSettings,
    runtimeFile,
    serverPath,
    projectRoot,
    canDisplay: () => Boolean(mainWindow && !mainWindow.isDestroyed()),
    onChange: (snapshot) => sendToRenderer('host:changed', snapshot),
    onNotice: (notice) => sendToRenderer('host:notice', notice),
  });

  ipcMain.handle('settings:load', () => readSettings());
  ipcMain.handle('settings:save', async (_event, next) => {
    const current = readSettings();
    const saved = writeSettings({ ...current, ...next, host: current.host });
    await hostControl.refresh();
    return saved;
  });
  ipcMain.handle('app:info', () => ({
    version: app.getVersion(),
    platform: process.platform,
  }));

  ipcMain.handle('fs:connect', (_event, config) => {
    try {
      startEsl(config || {});
      return { ok: true };
    } catch (err) {
      return { ok: false, reason: err && err.message ? err.message : String(err) };
    }
  });

  ipcMain.handle('fs:disconnect', () => {
    teardownEsl();
    return { ok: true };
  });

  ipcMain.handle('fs:command', async (_event, action, uuid, target) => {
    if (!esl) return { ok: false, reason: 'offline' };
    try {
      const result = await esl.command(action, uuid, target);
      return { ok: true, reply: result.reply };
    } catch (err) {
      return { ok: false, reason: err && err.message ? err.message : String(err) };
    }
  });

  ipcMain.handle('host:get', () => hostControl.snapshot());
  ipcMain.handle('host:set-enabled', (_event, enabled) => hostControl.setEnabled(enabled));
  ipcMain.handle('host:set-feature', (_event, id, enabled) =>
    hostControl.setFeature(id, enabled),
  );
  ipcMain.handle('host:select-provider', (_event, provider) =>
    hostControl.selectProvider(provider),
  );
  ipcMain.handle('host:set-model', (_event, model) => hostControl.setModel(model));
  ipcMain.handle('host:set-notification-mode', (_event, mode) =>
    hostControl.setNotificationMode(mode),
  );
  ipcMain.handle('host:answer-notification', (_event, id, option) =>
    hostControl.answerNotification(id, option),
  );
  ipcMain.handle('host:acknowledge-notification', (_event, id) =>
    hostControl.acknowledgeNotification(id),
  );
  ipcMain.handle('host:configure-provider', (_event, provider) =>
    hostControl.configureProvider(provider),
  );
  ipcMain.handle('host:notify', (_event, input) => hostControl.notify(input, 'ui'));

  createWindow();
  void hostControl.start();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', (event) => {
  if (!hostControl) return;
  event.preventDefault();
  const current = hostControl;
  hostControl = null;
  teardownEsl();
  void current.stop().finally(() => app.quit());
});
