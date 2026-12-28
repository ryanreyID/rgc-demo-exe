const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('rgcNative', {
  printSilent: (html) => ipcRenderer.invoke('print-silent', html),
  printerInfo: () => ipcRenderer.invoke('printer-info'),
  checkUpdate: () => ipcRenderer.invoke('check-update'),
  appVersion: () => ipcRenderer.invoke('app-version'),
});
