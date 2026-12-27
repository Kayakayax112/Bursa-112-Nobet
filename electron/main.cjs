const { app, BrowserWindow, shell, ipcMain, dialog, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

// Set Windows AppUserModelId so taskbar, shortcuts, and window header group and display the 112 icon properly
if (process.platform === 'win32') {
  app.setAppUserModelId('tr.gov.saglik.ulus112.nobet');
}

function resolveAppIconPath() {
  const preferredFiles =
    process.platform === 'win32'
      ? ['icon.ico', 'logo.png']
      : ['logo.png', 'icon.ico'];

  const searchDirs = [
    path.join(__dirname, '../assets'),
    path.join(__dirname, '../dist/assets'),
    path.join(__dirname, '../public/assets'),
    process.resourcesPath ? path.join(process.resourcesPath, 'assets') : null,
    process.resourcesPath ? path.join(process.resourcesPath, 'app.asar.unpacked/assets') : null,
  ].filter(Boolean);

  for (const fileName of preferredFiles) {
    for (const dir of searchDirs) {
      const candidate = path.join(dir, fileName);
      if (fs.existsSync(candidate)) {
        return candidate;
      }
    }
  }
  return undefined;
}

let cachedDeviceHash = null;

function readOsMachineId() {
  try {
    if (process.platform === 'win32') {
      const output = execFileSync(
        'reg',
        ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid'],
        { encoding: 'utf8', windowsHide: true, timeout: 3000 }
      );
      const match = output.match(/MachineGuid\s+REG_SZ\s+([^\r\n]+)/i);
      if (match && match[1]) return match[1].trim();
    } else if (process.platform === 'linux') {
      for (const idPath of ['/etc/machine-id', '/var/lib/dbus/machine-id']) {
        if (fs.existsSync(idPath)) {
          const val = fs.readFileSync(idPath, 'utf8').trim();
          if (val) return val;
        }
      }
    } else if (process.platform === 'darwin') {
      const output = execFileSync('ioreg', ['-rd1', '-c', 'IOPlatformExpertDevice'], {
        encoding: 'utf8',
        timeout: 3000,
      });
      const match = output.match(/"IOPlatformUUID"\s*=\s*"([^"]+)"/);
      if (match && match[1]) return match[1].trim();
    }
  } catch {
    // Fallback below if OS machine ID cannot be read
  }
  return '';
}

function getPersistentDeviceHash() {
  if (cachedDeviceHash) return cachedDeviceHash;

  const storeFile = path.join(app.getPath('userData'), 'device-hash.txt');
  try {
    if (fs.existsSync(storeFile)) {
      const saved = fs.readFileSync(storeFile, 'utf8').trim();
      if (saved) {
        cachedDeviceHash = saved;
        return saved;
      }
    }
  } catch {
    // Ignore read error and regenerate
  }

  const osMachineId = readOsMachineId();
  const rawIdentity = osMachineId
    ? `machine:${process.platform}:${osMachineId}`
    : `fallback:${process.platform}:${os.arch()}:${os.hostname()}:${crypto.randomUUID()}`;
  const hash = crypto.createHash('sha256').update(rawIdentity).digest('hex');

  try {
    fs.mkdirSync(path.dirname(storeFile), { recursive: true });
    fs.writeFileSync(storeFile, hash, 'utf8');
  } catch {
    // Ignore write error; keep in memory
  }

  cachedDeviceHash = hash;
  return hash;
}

ipcMain.handle('license:get-device-hash', async () => {
  return getPersistentDeviceHash();
});

// IPC Handlers for Safe Backup File Operations (no fs access in renderer)
ipcMain.handle('backup:save-file', async (_event, payload) => {
  try {
    const defaultFilename = (payload && payload.defaultFilename) || 'UlusNobet-Yedek.json';
    const contentString = (payload && payload.contentString) || '';
    const win = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0];

    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      title: 'Bursa 112 ASHİ Nöbet - Tam Yedek Dosyası Kaydet',
      defaultPath: defaultFilename,
      filters: [
        { name: 'JSON Yedek Dosyası (*.json)', extensions: ['json'] },
        { name: 'Tüm Dosyalar (*.*)', extensions: ['*'] },
      ],
    });

    if (canceled || !filePath) {
      return { success: false, canceled: true };
    }

    await fs.promises.writeFile(filePath, contentString, 'utf8');
    return { success: true, filePath, fileName: path.basename(filePath) };
  } catch (err) {
    return { success: false, error: (err && err.message) || 'Yedek dosyası kaydedilemedi' };
  }
});

ipcMain.handle('backup:read-file', async () => {
  try {
    const win = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0];
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      title: 'Bursa 112 ASHİ Nöbet - Yedek Dosyası Seç ve Geri Yükle',
      properties: ['openFile'],
      filters: [
        { name: 'JSON Yedek Dosyası (*.json)', extensions: ['json'] },
        { name: 'Tüm Dosyalar (*.*)', extensions: ['*'] },
      ],
    });

    if (canceled || !filePaths || filePaths.length === 0) {
      return { success: false, canceled: true };
    }

    const filePath = filePaths[0];
    const content = await fs.promises.readFile(filePath, 'utf8');
    return { success: true, content, filePath, fileName: path.basename(filePath) };
  } catch (err) {
    return { success: false, error: (err && err.message) || 'Yedek dosyası okunamadı' };
  }
});

function createMainWindow() {
  const iconPath = resolveAppIconPath();
  const appIcon = iconPath ? nativeImage.createFromPath(iconPath) : undefined;

  const mainWindow = new BrowserWindow({
    width: 1480,
    height: 920,
    minWidth: 1024,
    minHeight: 720,
    show: true,
    center: true,
    title: 'Bursa 112 ASHİ Nöbet - Ulus Nokta Katkılarıyla...',
    icon: appIcon && !appIcon.isEmpty() ? appIcon : iconPath,
    backgroundColor: '#0f172a',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  if (appIcon && !appIcon.isEmpty() && process.platform !== 'darwin') {
    try {
      mainWindow.setIcon(appIcon);
    } catch {
      // Ignore if platform does not support runtime setIcon
    }
  }

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    mainWindow.focus();
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  if (devServerUrl) {
    mainWindow.loadURL(devServerUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }
}

app.whenReady().then(() => {
  createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
