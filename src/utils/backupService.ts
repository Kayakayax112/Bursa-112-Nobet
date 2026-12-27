import {
  StationWorkspaceData,
  ScheduleResult,
  OvertimeBalanceResult,
  TURKISH_MONTHS,
  sanitizePersonEveryOtherFlags,
  Person,
} from '../types/models';
import {
  UlusNobetBackupFile,
  UlusNobetBackupMetadata,
  UlusNobetBackupPayload,
  UlusNobetBackupSummary,
  BackupValidationResult,
  BackupOperationResult,
} from '../types/backup';

export const BACKUP_STORAGE_KEYS = {
  LAST_BACKUP_DATE: 'ulus_nobet_last_backup_date',
  AUTO_SAFETY_BACKUP: 'ulus_nobet_auto_safety_backup_v1',
  AUTO_SAFETY_DATE: 'ulus_nobet_auto_safety_backup_date',
  WORKSPACE: 'ulus_nobet_listesi_merkez42_v1',
  SCHEDULE_RESULT: 'ulus_nobet_schedule_result_v1',
  BASE_SCHEDULE_RESULT: 'ulus_nobet_base_schedule_result_v1',
  FEEDBACK: 'ulus_nobet_feedback_v1',
  CURRENT_STEP: 'ulus_nobet_current_step_v1',
};

/**
 * Formats a Date or ISO string into Turkish readable date-time string
 * e.g., "22 Ekim 2026, 14:30"
 */
export function formatDateTimeTR(dateInput: Date | string | number): string {
  try {
    const d = new Date(dateInput);
    if (isNaN(d.getTime())) return '';
    const day = d.getDate().toString().padStart(2, '0');
    const monthName = TURKISH_MONTHS[d.getMonth()] || `${d.getMonth() + 1}`;
    const year = d.getFullYear();
    const hours = d.getHours().toString().padStart(2, '0');
    const minutes = d.getMinutes().toString().padStart(2, '0');
    return `${day} ${monthName} ${year}, ${hours}:${minutes}`;
  } catch {
    return '';
  }
}

/**
 * Generates the standard default backup filename:
 * e.g., "UlusNobet-Yedek-2026-10-22.json"
 */
export function generateDefaultBackupFilename(year?: number, month?: number): string {
  const now = new Date();
  const y = year || now.getFullYear();
  const m = month ? month.toString().padStart(2, '0') : (now.getMonth() + 1).toString().padStart(2, '0');
  const d = now.getDate().toString().padStart(2, '0');
  return `UlusNobet-Yedek-${y}-${m}-${d}.json`;
}

/**
 * Creates the complete structured backup object from the active application state
 */
export function createBackupFile(
  workspace: StationWorkspaceData,
  scheduleResult: ScheduleResult | null,
  baseScheduleResult: ScheduleResult | null,
  overtimeBalanceFeedback: OvertimeBalanceResult | null,
  currentStep: number
): UlusNobetBackupFile {
  const now = new Date();
  const monthName = TURKISH_MONTHS[workspace.settings.month - 1] || `${workspace.settings.month}. Ay`;

  // Collect any other localStorage keys starting with ulus_nobet_
  const additionalStorage: Record<string, string> = {};
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith('ulus_nobet_') && !key.includes('auto_safety')) {
          const val = localStorage.getItem(key);
          if (val) additionalStorage[key] = val;
        }
      }
    }
  } catch {
    // Ignore localStorage access restrictions
  }

  const totalAssignmentsCount = scheduleResult?.assignments
    ? scheduleResult.assignments.reduce(
        (acc, day) => acc + day.es.length + day.ysp.length + day.src.length,
        0
      )
    : 0;

  const summary: UlusNobetBackupSummary = {
    year: workspace.settings.year,
    month: workspace.settings.month,
    monthNameTR: monthName,
    personnelCount: workspace.personnel.length,
    requiredHours: workspace.settings.requiredHours,
    hasScheduleResult: Boolean(scheduleResult?.success && scheduleResult.assignments.length > 0),
    hasOvertimeBalance: Boolean(overtimeBalanceFeedback?.applied),
    totalAssignmentsCount,
    leavesCount: workspace.leaves.length,
    trainingsCount: workspace.trainings.length,
    preferencesCount: workspace.preferences.length,
    fixedSRCCount: workspace.fixedSRC.length,
    workModelsCount: workspace.workModels.length,
  };

  const isDesktop = Boolean(
    typeof window !== 'undefined' && window.electronAPI && window.electronAPI.isDesktop
  );

  const meta: UlusNobetBackupMetadata = {
    app: 'ulus-nobet-listesi',
    stationName: 'Merkez 42 Nolu Acil Sağlık Hizmetleri İstasyonu',
    version: '1.0.0',
    schemaVersion: 1,
    backupDate: now.toISOString(),
    backupDateFormatted: formatDateTimeTR(now),
    source: isDesktop ? 'electron-desktop' : 'web-browser',
    summary,
  };

  const payload: UlusNobetBackupPayload = {
    workspace,
    scheduleResult,
    baseScheduleResult,
    overtimeBalanceFeedback,
    currentStep,
    additionalStorage,
  };

  return { meta, payload };
}

/**
 * Exports backup file to user disk:
 * - Uses native Electron Save Dialog if running inside Electron desktop app.
 * - Uses clean UTF-8 Blob download if running in standard web browser.
 */
export async function exportBackupToFile(
  backupFile: UlusNobetBackupFile
): Promise<BackupOperationResult> {
  const defaultFilename = generateDefaultBackupFilename(
    backupFile.meta.summary.year,
    backupFile.meta.summary.month
  );
  const jsonContent = JSON.stringify(backupFile, null, 2);

  // 1. Electron Desktop Environment
  if (
    typeof window !== 'undefined' &&
    window.electronAPI &&
    typeof window.electronAPI.saveBackupFile === 'function'
  ) {
    try {
      const result = await window.electronAPI.saveBackupFile(defaultFilename, jsonContent);
      if (result.canceled) {
        return { success: false, canceled: true };
      }
      if (result.success && result.filePath) {
        saveLastBackupTimestamp(backupFile.meta.backupDate);
        return {
          success: true,
          filePath: result.filePath,
          fileName: defaultFilename,
          message: `Yedek dosyası başarıyla kaydedildi:\n${result.filePath}`,
        };
      }
      return {
        success: false,
        error: result.error || 'Dosya kaydedilirken bir hata oluştu.',
      };
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      return { success: false, error: errMsg };
    }
  }

  // 2. Web Browser Fallback
  try {
    const blob = new Blob([jsonContent], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = defaultFilename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    saveLastBackupTimestamp(backupFile.meta.backupDate);

    return {
      success: true,
      fileName: defaultFilename,
      message: `Yedek dosyası "${defaultFilename}" olarak tarayıcınızın İndirilenler klasörüne kaydedildi.`,
    };
  } catch (err: unknown) {
    const errMsg = err instanceof Error ? err.message : String(err);
    return { success: false, error: `Tarayıcı indirmesi başarısız oldu: ${errMsg}` };
  }
}

/**
 * Triggers file picker to import backup:
 * - Uses Electron Open Dialog if available.
 * - Uses HTML file input if in browser.
 */
export async function selectBackupFile(): Promise<{
  canceled?: boolean;
  content?: string;
  fileName?: string;
  error?: string;
}> {
  // 1. Electron Desktop
  if (
    typeof window !== 'undefined' &&
    window.electronAPI &&
    typeof window.electronAPI.readBackupFile === 'function'
  ) {
    try {
      const res = await window.electronAPI.readBackupFile();
      if (res.canceled) {
        return { canceled: true };
      }
      if (res.success && res.content) {
        return { content: res.content, fileName: res.fileName };
      }
      return { error: res.error || 'Dosya okunamadı.' };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return { error: msg };
    }
  }

  // 2. Web Browser
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.style.display = 'none';

    input.onchange = (e) => {
      const target = e.target as HTMLInputElement;
      const file = target.files?.[0];
      if (!file) {
        resolve({ canceled: true });
        return;
      }

      const reader = new FileReader();
      reader.onload = (event) => {
        const text = event.target?.result as string;
        resolve({ content: text, fileName: file.name });
      };
      reader.onerror = () => {
        resolve({ error: 'Dosya okunurken bir tarayıcı hatası oluştu.' });
      };
      reader.readAsText(file, 'UTF-8');
    };

    input.oncancel = () => {
      resolve({ canceled: true });
    };

    document.body.appendChild(input);
    input.click();
    setTimeout(() => {
      document.body.removeChild(input);
    }, 1000);
  });
}

/**
 * Validates and parses raw JSON string into a verified UlusNobetBackupFile.
 * Protects against corrupted, malformed, or malicious files.
 */
export function validateAndParseBackup(rawText: string): BackupValidationResult {
  if (!rawText || typeof rawText !== 'string' || rawText.trim().length === 0) {
    return {
      isValid: false,
      errorMessage: 'Seçilen dosya boş veya okunamadı.',
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Sözdizimi hatası';
    return {
      isValid: false,
      errorMessage: `Geçersiz JSON formatı: ${msg}. Lütfen doğru bir Ulus Nöbet yedek dosyası (.json) seçtiğinizden emin olun.`,
    };
  }

  if (!parsed || typeof parsed !== 'object') {
    return {
      isValid: false,
      errorMessage: 'Dosya içeriği geçerli bir JSON nesnesi içermiyor.',
    };
  }

  const obj = parsed as Record<string, unknown>;

  // Check if standard Ulus Nöbet Backup File format: { meta, payload }
  let workspace: StationWorkspaceData | null = null;
  let scheduleResult: ScheduleResult | null = null;
  let baseScheduleResult: ScheduleResult | null = null;
  let overtimeBalanceFeedback: OvertimeBalanceResult | null = null;
  let currentStep = 0;
  let rawDate: string | undefined;

  if (obj.meta && typeof obj.meta === 'object' && obj.payload && typeof obj.payload === 'object') {
    const meta = obj.meta as Record<string, unknown>;
    const payload = obj.payload as Record<string, unknown>;

    if (meta.app && meta.app !== 'ulus-nobet-listesi') {
      return {
        isValid: false,
        errorMessage: `Uyumsuz uygulama yedeği: Bu dosya "${meta.app}" uygulamasına ait. Yalnızca Ulus Nöbet Listesi yedekleri yüklenebilir.`,
      };
    }

    rawDate = typeof meta.backupDate === 'string' ? meta.backupDate : undefined;

    if (payload.workspace && typeof payload.workspace === 'object') {
      workspace = payload.workspace as StationWorkspaceData;
    }
    if (payload.scheduleResult && typeof payload.scheduleResult === 'object') {
      scheduleResult = payload.scheduleResult as ScheduleResult;
    }
    if (payload.baseScheduleResult && typeof payload.baseScheduleResult === 'object') {
      baseScheduleResult = payload.baseScheduleResult as ScheduleResult;
    }
    if (payload.overtimeBalanceFeedback && typeof payload.overtimeBalanceFeedback === 'object') {
      overtimeBalanceFeedback = payload.overtimeBalanceFeedback as OvertimeBalanceResult;
    }
    if (typeof payload.currentStep === 'number' && payload.currentStep >= 0 && payload.currentStep <= 6) {
      currentStep = payload.currentStep;
    }
  } else if (obj.settings && obj.personnel) {
    // Direct StationWorkspaceData export support
    workspace = obj as unknown as StationWorkspaceData;
    rawDate = new Date().toISOString();
  }

  if (!workspace || !workspace.settings || !Array.isArray(workspace.personnel)) {
    return {
      isValid: false,
      errorMessage: 'Yedek dosyasında geçerli bir çalışma alanı verisi (ayarlar ve personel listesi) bulunamadı.',
    };
  }

  // Validate settings
  const { year, month, requiredHours } = workspace.settings;
  if (typeof year !== 'number' || year < 2020 || year > 2040) {
    return {
      isValid: false,
      errorMessage: `Geçersiz yıl verisi (${year}). Yıl 2020 ile 2040 arasında olmalıdır.`,
    };
  }
  if (typeof month !== 'number' || month < 1 || month > 12) {
    return {
      isValid: false,
      errorMessage: `Geçersiz ay verisi (${month}). Ay 1 ile 12 arasında olmalıdır.`,
    };
  }
  if (typeof requiredHours !== 'number' || requiredHours <= 0) {
    return {
      isValid: false,
      errorMessage: `Geçersiz zorunlu çalışma saati (${requiredHours}).`,
    };
  }

  // Validate personnel list
  if (workspace.personnel.length === 0) {
    return {
      isValid: false,
      errorMessage: 'Personel listesi boş olamaz. En az 1 personel bulunmalıdır.',
    };
  }

  for (let i = 0; i < workspace.personnel.length; i++) {
    const p = workspace.personnel[i];
    if (!p || typeof p !== 'object' || !p.id || !p.name) {
      return {
        isValid: false,
        errorMessage: `${i + 1}. personel kaydı eksik veya hatalı (ID veya İsim bulunamadı).`,
      };
    }
  }

  // Sanitize personnel flags and ensure clean arrays
  const sanitizedPersonnel: Person[] = workspace.personnel.map((p) =>
    sanitizePersonEveryOtherFlags({
      ...p,
      title: p.title || 'ATT',
      primaryPool: p.primaryPool === 'SRC' ? 'SRC' : 'ES_YSP',
      avoidEveryOtherDay: Boolean(p.avoidEveryOtherDay),
      minimizeEveryOtherDay: Boolean(p.minimizeEveryOtherDay),
      wantsOvertime: Boolean(p.wantsOvertime ?? true),
      overtimePriority: Boolean(p.overtimePriority),
    })
  );

  const sanitizedWorkspace: StationWorkspaceData = {
    settings: {
      year: workspace.settings.year,
      month: workspace.settings.month,
      requiredHours: workspace.settings.requiredHours,
    },
    personnel: sanitizedPersonnel,
    previousDuties: Array.isArray(workspace.previousDuties) ? workspace.previousDuties : [],
    fixedSRC: Array.isArray(workspace.fixedSRC) ? workspace.fixedSRC : [],
    leaves: Array.isArray(workspace.leaves) ? workspace.leaves : [],
    trainings: Array.isArray(workspace.trainings) ? workspace.trainings : [],
    preferences: Array.isArray(workspace.preferences) ? workspace.preferences : [],
    workModels: Array.isArray(workspace.workModels)
      ? workspace.workModels.filter((wm) => Boolean(wm && wm.date && wm.role && wm.hours))
      : [],
    conflictPairs: Array.isArray(workspace.conflictPairs) ? workspace.conflictPairs : [],
  };

  // Validate scheduleResult if present
  let sanitizedScheduleResult: ScheduleResult | null = null;
  if (scheduleResult && Array.isArray(scheduleResult.assignments) && Array.isArray(scheduleResult.summaries)) {
    sanitizedScheduleResult = {
      success: Boolean(scheduleResult.success),
      assignments: scheduleResult.assignments,
      summaries: scheduleResult.summaries,
      validationIssues: Array.isArray(scheduleResult.validationIssues) ? scheduleResult.validationIssues : [],
      optimizationMetrics: scheduleResult.optimizationMetrics || {
        totalSupportShifts: 0,
        totalSplitDays: 0,
        conflictPairCoOccurrences: 0,
        repeatedTeamCount: 0,
      },
      executionLog: Array.isArray(scheduleResult.executionLog) ? scheduleResult.executionLog : [],
    };
  }

  const finalBackup = createBackupFile(
    sanitizedWorkspace,
    sanitizedScheduleResult,
    baseScheduleResult || sanitizedScheduleResult,
    overtimeBalanceFeedback,
    currentStep
  );

  if (rawDate) {
    finalBackup.meta.backupDate = rawDate;
    finalBackup.meta.backupDateFormatted = formatDateTimeTR(rawDate);
  }

  return {
    isValid: true,
    parsedBackup: finalBackup,
    summary: finalBackup.meta.summary,
    rawDate,
  };
}

/**
 * Saves current application state as an automatic safety backup in localStorage
 * before any destructive restore operation takes place.
 */
export function saveAutoSafetyBackup(
  workspace: StationWorkspaceData,
  scheduleResult: ScheduleResult | null,
  baseScheduleResult: ScheduleResult | null,
  overtimeBalanceFeedback: OvertimeBalanceResult | null,
  currentStep: number
): boolean {
  try {
    const backup = createBackupFile(
      workspace,
      scheduleResult,
      baseScheduleResult,
      overtimeBalanceFeedback,
      currentStep
    );
    localStorage.setItem(BACKUP_STORAGE_KEYS.AUTO_SAFETY_BACKUP, JSON.stringify(backup));
    localStorage.setItem(BACKUP_STORAGE_KEYS.AUTO_SAFETY_DATE, new Date().toISOString());
    return true;
  } catch (err) {
    console.error('Otomatik güvenlik yedeği kaydedilemedi:', err);
    return false;
  }
}

/**
 * Checks if an automatic safety backup exists
 */
export function hasAutoSafetyBackup(): boolean {
  try {
    const raw = localStorage.getItem(BACKUP_STORAGE_KEYS.AUTO_SAFETY_BACKUP);
    return Boolean(raw && raw.length > 50);
  } catch {
    return false;
  }
}

/**
 * Gets the date of the last auto safety backup
 */
export function getAutoSafetyBackupDate(): string | null {
  try {
    return localStorage.getItem(BACKUP_STORAGE_KEYS.AUTO_SAFETY_DATE);
  } catch {
    return null;
  }
}

/**
 * Loads the auto safety backup from localStorage
 */
export function loadAutoSafetyBackup(): BackupValidationResult {
  try {
    const raw = localStorage.getItem(BACKUP_STORAGE_KEYS.AUTO_SAFETY_BACKUP);
    if (!raw) {
      return { isValid: false, errorMessage: 'Kayıtlı otomatik güvenlik yedeği bulunamadı.' };
    }
    return validateAndParseBackup(raw);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return { isValid: false, errorMessage: `Güvenlik yedeği yüklenemedi: ${msg}` };
  }
}

/**
 * Saves the timestamp of the last manual backup
 */
export function saveLastBackupTimestamp(isoString: string): void {
  try {
    localStorage.setItem(BACKUP_STORAGE_KEYS.LAST_BACKUP_DATE, isoString);
  } catch {
    // Ignore storage errors
  }
}

/**
 * Retrieves the date string of the last manual backup
 */
export function getLastBackupTimestamp(): string | null {
  try {
    return localStorage.getItem(BACKUP_STORAGE_KEYS.LAST_BACKUP_DATE);
  } catch {
    return null;
  }
}
