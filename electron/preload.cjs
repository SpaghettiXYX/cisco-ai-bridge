'use strict';

const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, listener) {
  const handler = (_event, payload) => listener(payload);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

contextBridge.exposeInMainWorld('relayDesktop', {
  loadSettings: () => ipcRenderer.invoke('settings:load'),
  saveSettings: (settings) => ipcRenderer.invoke('settings:save', settings),
  appInfo: () => ipcRenderer.invoke('app:info'),

  fsConnect: (config) => ipcRenderer.invoke('fs:connect', config),
  fsDisconnect: () => ipcRenderer.invoke('fs:disconnect'),
  fsCommand: (action, uuid, target) => ipcRenderer.invoke('fs:command', action, uuid, target),
  onFsEvent: (listener) => subscribe('fs:event', listener),
  onFsStatus: (listener) => subscribe('fs:status', listener),

  hostGetState: () => ipcRenderer.invoke('host:get'),
  hostSetEnabled: (enabled) => ipcRenderer.invoke('host:set-enabled', enabled),
  hostSetFeature: (id, enabled) => ipcRenderer.invoke('host:set-feature', id, enabled),
  hostSelectProvider: (provider) => ipcRenderer.invoke('host:select-provider', provider),
  hostSetModel: (model) => ipcRenderer.invoke('host:set-model', model),
  hostSetNotificationMode: (mode) => ipcRenderer.invoke('host:set-notification-mode', mode),
  hostAnswerNotification: (id, option) =>
    ipcRenderer.invoke('host:answer-notification', id, option),
  hostAcknowledgeNotification: (id) =>
    ipcRenderer.invoke('host:acknowledge-notification', id),
  hostConfigureProvider: (provider) => ipcRenderer.invoke('host:configure-provider', provider),
  hostNotify: (input) => ipcRenderer.invoke('host:notify', input),
  onHostChanged: (listener) => subscribe('host:changed', listener),
  onHostNotice: (listener) => subscribe('host:notice', listener),
});
