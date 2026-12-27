// RGC Demo — Electron portable (Windows x64)
// RG Studio · creator @ryanreynaldy
const { app, BrowserWindow, Menu, shell, session } = require('electron');
const path = require('path');
const { autoUpdater } = require('electron-updater');

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    title: 'RGC Demo — Web POS',
    backgroundColor: '#0b1220',
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });

  Menu.setApplicationMenu(null);
  win.loadFile(path.join(__dirname, 'app', 'index.html'));

  // Tautan eksternal (mis. WhatsApp) buka di browser bawaan, bukan di jendela app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
}

app.whenReady().then(() => {
  // Izin printer USB & Bluetooth: izinkan perangkat dan pilih perangkat pertama.
  session.defaultSession.setPermissionCheckHandler(() => true);
  session.defaultSession.setDevicePermissionHandler(() => true);
  session.defaultSession.on('select-usb-device', (event, details, callback) => {
    event.preventDefault();
    callback(details.deviceList[0]?.deviceId);
  });
  session.defaultSession.on('select-bluetooth-device', (event, deviceList, callback) => {
    event.preventDefault();
    callback(deviceList[0]?.deviceId);
  });
  app.on('web-contents-created', (_event, contents) => {
    contents.on('select-bluetooth-device', (event, deviceList, callback) => {
      event.preventDefault();
      callback(deviceList[0]?.deviceId);
    });
  });

  createWindow();

  // Auto-update dari GitHub Release (versi terinstal NSIS; portable dilewati).
  if (app.isPackaged && !process.env.PORTABLE_EXECUTABLE_DIR) {
    autoUpdater.allowPrerelease = true;
    autoUpdater.checkForUpdatesAndNotify().catch(() => {});
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
