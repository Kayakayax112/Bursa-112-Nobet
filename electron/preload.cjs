const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  isDesktop: true,
  platform: process.platform,
  appName: 'Ulus Nöbet Listesi - Merkez 42 Nolu ASHİ',
  version: '1.0.0',
  saveBackupFile: (defaultFilename, contentString) =>
    ipcRenderer.invoke('backup:save-file', { defaultFilename, contentString }),
  openBackupFile: () => ipcRenderer.invoke('backup:read-file'),
  getDeviceHash: () => ipcRenderer.invoke('license:get-device-hash'),
});
