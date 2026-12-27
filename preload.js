const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('rgcNative', {
  printSilent: (html) => ipcRenderer.invoke('print-silent', html),
});
