'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktopApp', {
  getInfo: () => ipcRenderer.invoke('desktop:get-info'),
  minimize: () => ipcRenderer.invoke('desktop:window-action', 'minimize'),
  toggleMaximize: () => ipcRenderer.invoke('desktop:window-action', 'maximize'),
  close: () => ipcRenderer.invoke('desktop:window-action', 'close'),
});
