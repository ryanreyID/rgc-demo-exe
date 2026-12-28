// RGC Demo — Electron portable (Windows x64)
// RG Studio · creator @ryanreynaldy
const { app, BrowserWindow, Menu, ipcMain, shell, session } = require('electron');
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
      preload: path.join(__dirname, 'preload.js'),
        nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });

  Menu.setApplicationMenu(null);
  // Zoom Ctrl +/-/0 (juga Ctrl+scroll bawaan Electron).
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || !(input.control || input.meta)) return;
    const wc = win.webContents;
    if (input.key === '+' || input.key === '=') { wc.setZoomLevel(Math.min(wc.getZoomLevel() + 0.5, 3)); event.preventDefault(); }
    else if (input.key === '-' || input.key === '_') { wc.setZoomLevel(Math.max(wc.getZoomLevel() - 0.5, -3)); event.preventDefault(); }
    else if (input.key === '0') { wc.setZoomLevel(0); event.preventDefault(); }
  });

  win.loadFile(path.join(__dirname, 'app', 'index.html'));

  // Tautan eksternal (mis. WhatsApp) buka di browser bawaan, bukan di jendela app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
}

// Cetak diam struk ke printer POS-58/micro, atau printer default bila tidak ditemukan.
ipcMain.handle('print-silent', async (event, html) => {
  let printWindow = null;
  try {
    const printers = await event.sender.getPrintersAsync();
    const target =
      printers.find((printer) => /pos-?58|micro/i.test(printer.name + ' ' + (printer.displayName || ''))) ||
      printers.find((printer) => printer.isDefault) ||
      null;
    printWindow = new BrowserWindow({
      show: false,
      webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true },
    });
    await printWindow.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(String(html || '')));
    return await new Promise((resolve) => {
      printWindow.webContents.print(
        {
          silent: true,
          deviceName: target ? target.name : undefined,
          printBackground: true, pageSize: { width: 58000, height: 297000 },
          margins: { marginType: 'none' },
        },
        (success, failureReason) => {
          resolve({
            success: success,
            failureReason: failureReason || null,
            printer: target ? target.name : null,
          });
        }
      );
    });
  } catch (error) {
    return { success: false, failureReason: String((error && error.message) || error), printer: null };
  } finally {
    if (printWindow && !printWindow.isDestroyed()) printWindow.close();
  }
});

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

  // Auto-update tanpa keluar manual: unduh di latar belakang, lalu restart sendiri.
  try {
    if (app.isPackaged && !process.env.PORTABLE_EXECUTABLE_DIR) {
      const { autoUpdater } = require('electron-updater');
      autoUpdater.allowPrerelease = true;
      autoUpdater.autoDownload = true;
      autoUpdater.autoInstallOnAppQuit = true;
      autoUpdater.on('update-downloaded', () => {
        setTimeout(() => autoUpdater.quitAndInstall(true, true), 3000);
      });
      setTimeout(() => { try { autoUpdater.checkForUpdates().catch(() => {}); } catch (_) {} }, 5000);
      setInterval(() => { try { autoUpdater.checkForUpdates().catch(() => {}); } catch (_) {} }, 30 * 60 * 1000);
    }
  } catch (_) {}

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

ipcMain.handle('printer-info', async (event) => {
  try {
    const printers = await event.sender.getPrintersAsync();
    if (!printers || !printers.length) return null;
    const cocok = printers.find((p) => /pos-?58|micro|epson|tm-?t8/i.test(p.name || ''));
    const dipilih = cocok || printers.find((p) => p.isDefault) || null;
    if (!dipilih) return null;
    const name = dipilih.name || '';
    const paper = /80|82|tm-?t8/i.test(name) ? '80' : /58|micro/i.test(name) ? '58' : null;
    return { name, paper };
  } catch {
    return null;
  }
});

ipcMain.handle('app-version', () => app.getVersion());

ipcMain.handle('check-update', async () => {
  const current = app.getVersion();
  if (!app.isPackaged || process.env.PORTABLE_EXECUTABLE_DIR) {
    return { ok: false, current, latest: null, updateAvailable: false, message: 'Cek pembaruan hanya tersedia pada aplikasi terinstal (NSIS), bukan mode pengembangan/portable.' };
  }
  try {
    autoUpdater.allowPrerelease = true;
    const result = await autoUpdater.checkForUpdates();
    const latest = result && result.updateInfo ? result.updateInfo.version : null;
    const updateAvailable = result && typeof result.isUpdateAvailable === 'boolean' ? result.isUpdateAvailable : !!(latest && latest !== current);
    return { ok: true, current, latest, updateAvailable, message: updateAvailable ? 'Pembaruan versi ' + latest + ' tersedia dan sedang diunduh di latar belakang.' : 'Aplikasi sudah versi terbaru (' + current + ').' };
  } catch (err) {
    return { ok: false, current, latest: null, updateAvailable: false, message: 'Gagal memeriksa pembaruan: ' + (err && err.message ? err.message : String(err)) };
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
