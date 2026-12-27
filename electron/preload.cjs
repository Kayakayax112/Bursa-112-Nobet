const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  isDesktop: true,
  platform: process.platform,
  appName: 'Bursa 112 ASHİ Nöbet - Ulus Nokta Katkılarıyla...',
  version: '1.0.0',
  saveBackupFile: (defaultFilename, contentString) =>
    ipcRenderer.invoke('backup:save-file', { defaultFilename, contentString }),
  openBackupFile: () => ipcRenderer.invoke('backup:read-file'),
  getDeviceHash: () => ipcRenderer.invoke('license:get-device-hash'),
});
