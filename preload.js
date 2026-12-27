const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('rgcNative', {
  printSilent: (html) => ipcRenderer.invoke('print-silent', html),
  checkUpdate: () => ipcRenderer.invoke('check-update'),
  appVersion: () => ipcRenderer.invoke('app-version'),
});
