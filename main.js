// RGC POS beta 2.1.8 — Electron (Windows x64)
// RG Studio · creator @ryanreynaldy
const { app, BrowserWindow, Menu, shell, session, ipcMain } = require('electron');
const path = require('path');

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    title: 'RGC POS — Web POS Toko Sembako & Grosir beta 2.1.8',
    icon: path.join(__dirname, 'app', 'icon.png'),
    backgroundColor: '#0b1220',
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true, preload: path.join(__dirname, 'preload.js'),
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

ipcMain.handle('check-update', async () => { try { const { autoUpdater } = require('electron-updater'); autoUpdater.allowPrerelease = true; const r = await autoUpdater.checkForUpdates(); return { version: app.getVersion(), update: r && r.updateInfo ? r.updateInfo.version : null }; } catch (e) { return { version: app.getVersion(), error: String(e && e.message || e) }; } });
ipcMain.handle('app-version', () => app.getVersion());
// Ambil fokus jendela sendiri sesudah Keluar (Ryan 30 Des): layar login
// tampil tetapi tidak bisa diklik/diketik sampai tombol Windows dipencet.
ipcMain.handle('focus-window', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (win && !win.isFocused()) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); win.webContents.focus(); }
  return true;
});
// Deteksi printer Windows untuk ukuran kertas otomatis: POS-58/micro = 58mm, Epson 80/82 = 80mm.
// Pilih printer thermal eksplisit: Epson TM-T82 / POS-58 / RPP02N / micro,
// walau bukan printer default Windows. Default hanya cadangan terakhir.
const BUKAN_PRINTER = /pdf|xps|onenote|fax|send to|microsoft print|adobe|virtual|anydesk|teamviewer/i;
function pilihPrinter(printers) {
  const cocok = (p, re) => re.test(p.name + ' ' + (p.displayName || ''));
  const nyata = printers.filter(p => !cocok(p, BUKAN_PRINTER));
  return nyata.find(p => cocok(p, /epson|tm-?t8/i))
      || nyata.find(p => cocok(p, /pos-?58|rpp02|micro/i))
      || nyata.find(p => cocok(p, /thermal|receipt|printer/i))
      || nyata.find(p => p.isDefault)
      || nyata[0]
      || null;
}
function kertasPrinter(p) {
  if (!p) return null;
  const name = p.name + ' ' + (p.displayName || '');
  return /80|82|tm-?t8/i.test(name) ? '80' : /58|rpp02|micro/i.test(name) ? '58' : null;
}
ipcMain.handle('printer-info', async (event) => {
  try {
    const main = BrowserWindow.fromWebContents(event.sender);
    const target = pilihPrinter(await main.webContents.getPrintersAsync());
    if (!target) return null;
    return { name: target.displayName || target.name, paper: kertasPrinter(target) };
  } catch (e) { return null; }
});
// Cetak ESC/POS asli (RAW) lewat spooler Windows, sama seperti Android.
// Tanpa modul native: PowerShell + winspool.drv OpenPrinter/WritePrinter
// datatype RAW. Bytes dikirim base64 lewat file sementara.
ipcMain.handle('print-raw', async (event, base64, paper) => {
  const main = BrowserWindow.fromWebContents(event.sender);
  const target = pilihPrinter(await main.webContents.getPrintersAsync());
  if (!target) return { success: false, reason: 'Tidak ada printer Windows terpasang', printer: null };
  const fs = require('fs'); const os = require('os');
  const tmp = path.join(os.tmpdir(), 'rgc-struk-' + Date.now() + '.bin');
  try {
    fs.writeFileSync(tmp, Buffer.from(String(base64 || ''), 'base64'));
    const ps = [
      "$ErrorActionPreference='Stop'",
      "$src=@'",
      "using System;using System.Runtime.InteropServices;",
      "public class RgcRaw{",
      " [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)] public struct DOCINFO{public string pDocName;public string pOutputFile;public string pDataType;}",
      " [DllImport(\"winspool.drv\",CharSet=CharSet.Unicode,SetLastError=true)] public static extern bool OpenPrinter(string n,out IntPtr h,IntPtr d);",
      " [DllImport(\"winspool.drv\",CharSet=CharSet.Unicode,SetLastError=true)] public static extern bool StartDocPrinter(IntPtr h,int lvl,ref DOCINFO di);",
      " [DllImport(\"winspool.drv\",SetLastError=true)] public static extern bool StartPagePrinter(IntPtr h);",
      " [DllImport(\"winspool.drv\",SetLastError=true)] public static extern bool WritePrinter(IntPtr h,byte[] buf,int count,out int written);",
      " [DllImport(\"winspool.drv\",SetLastError=true)] public static extern bool EndPagePrinter(IntPtr h);",
      " [DllImport(\"winspool.drv\",SetLastError=true)] public static extern bool EndDocPrinter(IntPtr h);",
      " [DllImport(\"winspool.drv\",SetLastError=true)] public static extern bool ClosePrinter(IntPtr h);",
      "}",
      "'@",
      "Add-Type -TypeDefinition $src",
      "$h=[IntPtr]::Zero",
      "if(-not [RgcRaw]::OpenPrinter($env:RGC_PRINTER,[ref]$h,[IntPtr]::Zero)){throw \"OpenPrinter gagal: $([Runtime.InteropServices.Marshal]::GetLastWin32Error())\"}",
      "try{",
      " $di=New-Object RgcRaw+DOCINFO; $di.pDocName='RGC POS struk'; $di.pDataType='RAW'",
      " if(-not [RgcRaw]::StartDocPrinter($h,1,[ref]$di)){throw \"StartDocPrinter gagal: $([Runtime.InteropServices.Marshal]::GetLastWin32Error())\"}",
      " [void][RgcRaw]::StartPagePrinter($h)",
      " $bytes=[IO.File]::ReadAllBytes($env:RGC_FILE); $w=0",
      " if(-not [RgcRaw]::WritePrinter($h,$bytes,$bytes.Length,[ref]$w)){throw \"WritePrinter gagal: $([Runtime.InteropServices.Marshal]::GetLastWin32Error())\"}",
      " [void][RgcRaw]::EndPagePrinter($h); [void][RgcRaw]::EndDocPrinter($h)",
      "}finally{[void][RgcRaw]::ClosePrinter($h)}",
    ].join("\n");
    const { execFile } = require('child_process');
    await new Promise((resolve, reject) => {
      execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', ps],
        { env: Object.assign({}, process.env, { RGC_PRINTER: target.name, RGC_FILE: tmp }), timeout: 30000, windowsHide: true },
        (err, stdout, stderr) => err ? reject(new Error(String(stderr || err.message).trim().slice(0, 300))) : resolve());
    });
    return { success: true, printer: target.name };
  } catch (e) {
    return { success: false, reason: String(e && e.message || e), printer: target.name };
  } finally { try { fs.unlinkSync(tmp); } catch (e) {} }
});
// Cadangan HTML hanya bila RAW ditolak Windows (disebut jujur di aplikasi).
ipcMain.handle('print-silent', async (event, html) => {
  const main = BrowserWindow.fromWebContents(event.sender);
  const target = pilihPrinter(await main.webContents.getPrintersAsync());
  const win = new BrowserWindow({ show: false, width: 400, height: 900, webPreferences: { sandbox: true } });
  try {
    await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html || ''));
    return await new Promise(resolve => {
      win.webContents.print({ silent: true, printBackground: false, deviceName: target ? target.name : undefined, margins: { marginType: 'none' }, pageSize: { width: kertasPrinter(target) === '80' ? 80000 : 58000, height: 297000 } }, (success, reason) => resolve({ success, reason, printer: target ? target.name : null }));
    });
  } finally { win.close(); }
});
app.whenReady().then(() => {
  session.defaultSession.setPermissionCheckHandler(() => true);
  session.defaultSession.setDevicePermissionHandler(() => true);
  session.defaultSession.on('select-usb-device', (event, details, callback) => { event.preventDefault(); callback(details.deviceList[0] ? details.deviceList[0].deviceId : undefined); });
  session.defaultSession.on('select-bluetooth-device', (event, deviceList, callback) => { event.preventDefault(); callback(deviceList[0] ? deviceList[0].deviceId : ''); });
  createWindow();
  // Auto-update: cek saat buka + tiap 30 menit, unduh di belakang.
  // Sesudah terunduh TANYA DULU (popup Update sekarang / Nanti) —
  // jangan restart tiba-tiba, takut lagi transaksi (Ryan, 28 Des 2026).
  try {
    const { autoUpdater } = require('electron-updater');
    autoUpdater.allowPrerelease = true;
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;
    let updateDitanya = false;
    // Bar progres unduhan di taskbar Windows + judul jendela.
    autoUpdater.on('download-progress', (pr) => {
      const win = BrowserWindow.getAllWindows()[0];
      if (!win) return;
      const persen = Math.max(0, Math.min(100, Math.round(pr.percent || 0)));
      try { win.setProgressBar(persen / 100); } catch (e) {}
      try { win.setTitle('RGC POS — mengunduh pembaruan ' + persen + '%'); } catch (e) {}
    });
    autoUpdater.on('update-downloaded', (info) => {
      const winBar = BrowserWindow.getAllWindows()[0];
      if (winBar) { try { winBar.setProgressBar(-1); } catch (e) {} }
      if (updateDitanya) return;
      updateDitanya = true;
      const { dialog } = require('electron');
      const win = BrowserWindow.getAllWindows()[0];
      dialog.showMessageBox(win, {
        type: 'info',
        title: 'Pembaruan RGC POS',
        message: 'Versi baru ' + (info && info.version ? info.version : '') + ' sudah terunduh.',
        detail: 'Update sekarang? Aplikasi akan restart sebentar. Pilih Nanti kalau lagi transaksi — update tetap terpasang saat aplikasi ditutup.',
        buttons: ['Update sekarang', 'Nanti'],
        defaultId: 1,
        cancelId: 1
      }).then((r) => {
        if (win) { win.focus(); win.webContents.focus(); }
        if (r.response === 0) { try { autoUpdater.quitAndInstall(true, true); } catch (e) {} }
      }).catch(() => {});
    });
    const cek = () => { autoUpdater.checkForUpdates().catch(() => {}); };
    setTimeout(cek, 5000);
    setInterval(cek, 30 * 60 * 1000);
  } catch (e) {}
  const wc = BrowserWindow.getAllWindows()[0].webContents; wc.on('before-input-event', (e, input) => { if (!input.control || input.type !== 'keyDown') return; const z = wc.getZoomFactor(); if (input.key === '=' || input.key === '+') { wc.setZoomFactor(Math.min(2, z + 0.1)); e.preventDefault(); } else if (input.key === '-') { wc.setZoomFactor(Math.max(0.5, z - 0.1)); e.preventDefault(); } else if (input.key === '0') { wc.setZoomFactor(1); e.preventDefault(); } });
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow(); const wc = BrowserWindow.getAllWindows()[0].webContents; wc.on('before-input-event', (e, input) => { if (!input.control || input.type !== 'keyDown') return; const z = wc.getZoomFactor(); if (input.key === '=' || input.key === '+') { wc.setZoomFactor(Math.min(2, z + 0.1)); e.preventDefault(); } else if (input.key === '-') { wc.setZoomFactor(Math.max(0.5, z - 0.1)); e.preventDefault(); } else if (input.key === '0') { wc.setZoomFactor(1); e.preventDefault(); } });
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
