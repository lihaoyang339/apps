'use strict';

const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('hangnotes', {
  snapshot: () => ipcRenderer.invoke('state'),
  dispatch: command => ipcRenderer.invoke('command', command),
  view: (action, id) => ipcRenderer.send('view', action, id),
  onState: callback => ipcRenderer.on('state-changed', (_, state) => callback(state)),
  onAction: callback => ipcRenderer.on('action', (_, action) => callback(action))
});
