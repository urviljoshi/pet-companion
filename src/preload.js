'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('petApi', {
  init: () => ipcRenderer.invoke('pet:init'),
  move: (x, y) => ipcRenderer.send('pet:move', x, y),
  bounds: () => ipcRenderer.invoke('pet:bounds'),
  workArea: (x, y) => ipcRenderer.invoke('pet:work-area', x, y),
  cursor: () => ipcRenderer.invoke('pet:cursor'),
  idleSeconds: () => ipcRenderer.invoke('pet:idle-seconds'),
  ignoreMouse: (ignore) => ipcRenderer.send('pet:ignore-mouse', ignore),
});
