import {
  StationWorkspaceData,
  ScheduleResult,
  OvertimeBalanceResult,
} from './models';

export interface UlusNobetBackupSummary {
  year: number;
  month: number;
  monthNameTR: string;
  personnelCount: number;
  requiredHours: number;
  hasScheduleResult: boolean;
  hasOvertimeBalance: boolean;
  totalAssignmentsCount: number;
  leavesCount: number;
  trainingsCount: number;
  preferencesCount: number;
  fixedSRCCount: number;
  workModelsCount: number;
}

export interface UlusNobetBackupMetadata {
  app: 'ulus-nobet-listesi';
  stationName: string;
  version: string;
  schemaVersion: number;
  backupDate: string;
  backupDateFormatted: string;
  source: 'electron-desktop' | 'web-browser';
  summary: UlusNobetBackupSummary;
}

export interface UlusNobetBackupPayload {
  workspace: StationWorkspaceData;
  scheduleResult: ScheduleResult | null;
  baseScheduleResult: ScheduleResult | null;
  overtimeBalanceFeedback: OvertimeBalanceResult | null;
  currentStep: number;
  additionalStorage?: Record<string, string>;
}

export interface UlusNobetBackupFile {
  meta: UlusNobetBackupMetadata;
  payload: UlusNobetBackupPayload;
}

export interface BackupValidationResult {
  isValid: boolean;
  errorMessage?: string;
  parsedBackup?: UlusNobetBackupFile;
  summary?: UlusNobetBackupSummary;
  rawDate?: string;
}

export interface BackupOperationResult {
  success: boolean;
  canceled?: boolean;
  filePath?: string;
  fileName?: string;
  message?: string;
  error?: string;
}

export interface ElectronAPI {
  isDesktop?: boolean;
  platform?: string;
  appName?: string;
  version?: string;
  saveBackupFile?: (
    defaultFilename: string,
    content: string
  ) => Promise<{
    success: boolean;
    canceled?: boolean;
    filePath?: string;
    fileName?: string;
    error?: string;
  }>;
  openBackupFile?: () => Promise<{
    success: boolean;
    canceled?: boolean;
    content?: string;
    filePath?: string;
    fileName?: string;
    error?: string;
  }>;
  readBackupFile?: () => Promise<{
    success: boolean;
    canceled?: boolean;
    content?: string;
    filePath?: string;
    fileName?: string;
    error?: string;
  }>;
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}
