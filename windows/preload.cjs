'use strict';
const {contextBridge, ipcRenderer} = require('electron');
if (process.isMainFrame) contextBridge.exposeInMainWorld('focusApp', {
  onDisplay:fn => ipcRenderer.on('rest-display', (_event,value) => fn(value)),
  state:() => ipcRenderer.invoke('state'),
  act:(action, value) => ipcRenderer.invoke('act', action, value),
  onState:fn => ipcRenderer.on('state', (_event, value) => fn(value))
});
