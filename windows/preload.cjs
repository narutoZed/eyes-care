'use strict';
const {contextBridge, ipcRenderer} = require('electron');
if (process.isMainFrame) contextBridge.exposeInMainWorld('focusApp', {
  state:() => ipcRenderer.invoke('state'),
  act:(action, value) => ipcRenderer.invoke('act', action, value),
  onState:fn => ipcRenderer.on('state', (_event, value) => fn(value))
});
