export interface ElectronBackupSaveResult {
  success: boolean;
  canceled?: boolean;
  filePath?: string;
  fileName?: string;
  error?: string;
}

export interface ElectronBackupOpenResult {
  success: boolean;
  canceled?: boolean;
  content?: string;
  filePath?: string;
  fileName?: string;
  error?: string;
}

export interface ElectronAPI {
  isDesktop: boolean;
  platform: string;
  appName: string;
  version: string;
  saveBackupFile?: (
    defaultFilename: string,
    contentString: string
  ) => Promise<ElectronBackupSaveResult>;
  openBackupFile?: () => Promise<ElectronBackupOpenResult>;
  getDeviceHash?: () => Promise<string>;
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}
