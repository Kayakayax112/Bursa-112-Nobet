import {
  canTitleBeES,
  formatMonthYearTR,
  OvertimeBalanceResult,
  Person,
  sanitizePersonEveryOtherFlags,
  sanitizePersonSupportFlags,
  ScheduleAlternative,
  ScheduleResult,
  StationWorkspaceData,
  TURKISH_MONTHS,
} from '../types/models';

export const BACKUP_SCHEMA = 'ulus-nobet-listesi-backup-v1';
export const BACKUP_VERSION = 1;
export const APP_NAME = 'Bursa 112 ASHİ Nöbet';
export const STATION_NAME = 'Ulus Nokta Katkılarıyla...';

export const STORAGE_KEY = 'ulus_nobet_listesi_merkez42_v1';
export const SCHEDULE_STORAGE_KEY = 'ulus_nobet_listesi_merkez42_schedule_v1';
export const SAFETY_BACKUP_STORAGE_KEY = 'ulus_nobet_safety_backup_before_restore';
export const LAST_BACKUP_META_KEY = 'ulus_nobet_last_backup_meta';

export interface BackupMetadata {
  year: number;
  month: number;
  monthName: string;
  requiredHours: number;
  personnelCount: number;
  aabtCount: number;
  attCount: number;
  srcCount: number;
  previousDutiesCount: number;
  fixedSrcCount: number;
  leavesCount: number;
  trainingsCount: number;
  preferencesCount: number;
  workModelsCount: number;
  conflictPairsCount: number;
  hasSchedule: boolean;
  assignmentCount: number;
}

export interface BackupPackage {
  $schema: string;
  app: string;
  station: string;
  version: string;
  backupVersion: number;
  exportedAt: string;
  exportedAtFormatted: string;
  environment: 'Electron Desktop' | 'Web Browser';
  meta: BackupMetadata;
  data: {
    workspace: StationWorkspaceData;
    scheduleResult?: ScheduleResult | null;
    baseScheduleResult?: ScheduleResult | null;
    overtimeBalanceFeedback?: OvertimeBalanceResult | null;
    currentStep?: number;
  };
}

export interface SafetyBackupRecord {
  timestamp: string;
  formattedDate: string;
  reason: string;
  pkg: BackupPackage;
}

export interface LastBackupInfo {
  timestamp: string;
  formattedDate: string;
  fileName?: string;
  environment?: string;
}

export interface ValidationSummary {
  source: 'FULL_PACKAGE' | 'DIRECT_WORKSPACE';
  exportedAtFormatted?: string;
  year: number;
  month: number;
  monthName: string;
  requiredHours: number;
  personnelCount: number;
  aabtCount: number;
  attCount: number;
  srcCount: number;
  hasSchedule: boolean;
  assignmentCount: number;
  previousDutiesCount: number;
  fixedSrcCount: number;
  leavesCount: number;
  trainingsCount: number;
  preferencesCount: number;
  workModelsCount: number;
  conflictPairsCount: number;
}

export interface ValidationResult {
  valid: boolean;
  errorMessage?: string;
  parsedPackage?: BackupPackage;
  summary?: ValidationSummary;
}

/**
 * Format date in Turkish style: "22 Ekim 2026, 15:30:45"
 */
export function formatTurkishDateTime(date: Date = new Date()): string {
  const day = date.getDate();
  const monthName = TURKISH_MONTHS[date.getMonth()] || '';
  const year = date.getFullYear();
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  const seconds = String(date.getSeconds()).padStart(2, '0');
  return `${day} ${monthName} ${year}, ${hours}:${minutes}:${seconds}`;
}

/**
 * Generate standard backup filename: UlusNobet-Yedek-YYYY-MM-DD.json
 */
export function generateBackupFilename(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `UlusNobet-Yedek-${year}-${month}-${day}.json`;
}

function normalizeScheduleResultCandidate(candidate: any): ScheduleResult | null {
  if (!candidate || typeof candidate !== 'object' || !Array.isArray(candidate.assignments)) {
    return null;
  }
  return {
    ...candidate,
    success: Boolean(candidate.success),
    assignments: candidate.assignments.map((d: any) => ({
      ...d,
      date: String(d.date || ''),
      dayOfMonth: Number(d.dayOfMonth || 1),
      es: Array.isArray(d.es) ? d.es : [],
      ysp: Array.isArray(d.ysp) ? d.ysp : [],
      src: Array.isArray(d.src) ? d.src : [],
      splitModeES_YSP: d.splitModeES_YSP || '24',
      splitModeSRC: d.splitModeSRC || '24',
      usedSupportES_YSP: Boolean(d.usedSupportES_YSP),
      usedSupportSRC: Boolean(d.usedSupportSRC),
    })),
    summaries: Array.isArray(candidate.summaries) ? candidate.summaries : [],
    validationIssues: Array.isArray(candidate.validationIssues) ? candidate.validationIssues : [],
    optimizationMetrics: candidate.optimizationMetrics || {
      totalSupportShifts: 0,
      totalSplitDays: 0,
      conflictPairCoOccurrences: 0,
      repeatedTeamCount: 0,
      esSpreadDelta: 0,
      everyOtherDayPreferenceViolations: 0,
      avoidEveryOtherActiveCount: 0,
      avoidEveryOtherViolationsCount: 0,
      minimizeEveryOtherActiveCount: 0,
      minimizeEveryOtherTotalAssigned: 0,
      minimizeEveryOtherTheoreticalMin: 0,
    },
    executionLog: Array.isArray(candidate.executionLog) ? candidate.executionLog : [],
  };
}

/**
 * Creates a complete, self-contained backup package ready for export
 */
export function createBackupPackage(
  workspace: StationWorkspaceData,
  scheduleResult: ScheduleResult | null = null,
  baseScheduleResult: ScheduleResult | null = null,
  overtimeBalanceFeedback: OvertimeBalanceResult | null = null,
  currentStep = 0
): BackupPackage {
  const now = new Date();
  const isDesktop = Boolean(
    typeof window !== 'undefined' && window.electronAPI && window.electronAPI.isDesktop
  );

  const aabtCount = workspace.personnel.filter((p) => p.title === 'AABT').length;
  const attCount = workspace.personnel.filter(
    (p) => p.title === 'ATT' || p.title === 'ATT_4_MODUL'
  ).length;
  const srcCount = workspace.personnel.filter((p) => p.primaryPool === 'SRC').length;

  const hasSchedule = Boolean(scheduleResult && scheduleResult.assignments && scheduleResult.assignments.length > 0);
  const assignmentCount = hasSchedule && scheduleResult ? scheduleResult.assignments.length : 0;

  const meta: BackupMetadata = {
    year: workspace.settings.year,
    month: workspace.settings.month,
    monthName: formatMonthYearTR(workspace.settings.year, workspace.settings.month, true),
    requiredHours: workspace.settings.requiredHours,
    personnelCount: workspace.personnel.length,
    aabtCount,
    attCount,
    srcCount,
    previousDutiesCount: Array.isArray(workspace.previousDuties) ? workspace.previousDuties.length : 0,
    fixedSrcCount: Array.isArray(workspace.fixedSRC) ? workspace.fixedSRC.length : 0,
    leavesCount: Array.isArray(workspace.leaves) ? workspace.leaves.length : 0,
    trainingsCount: Array.isArray(workspace.trainings) ? workspace.trainings.length : 0,
    preferencesCount: Array.isArray(workspace.preferences) ? workspace.preferences.length : 0,
    workModelsCount: Array.isArray(workspace.workModels) ? workspace.workModels.length : 0,
    conflictPairsCount: Array.isArray(workspace.conflictPairs) ? workspace.conflictPairs.length : 0,
    hasSchedule,
    assignmentCount,
  };

  return {
    $schema: BACKUP_SCHEMA,
    app: APP_NAME,
    station: STATION_NAME,
    version: '1.0.0',
    backupVersion: BACKUP_VERSION,
    exportedAt: now.toISOString(),
    exportedAtFormatted: formatTurkishDateTime(now),
    environment: isDesktop ? 'Electron Desktop' : 'Web Browser',
    meta,
    data: {
      workspace: {
        ...workspace,
        personnel: workspace.personnel.map((p) =>
          sanitizePersonSupportFlags(
            sanitizePersonEveryOtherFlags({
              ...p,
              avoidEveryOtherDay: Boolean(p.avoidEveryOtherDay),
              minimizeEveryOtherDay: Boolean(p.minimizeEveryOtherDay),
              wantsEveryOtherDay: Boolean(p.wantsEveryOtherDay),
              wantsDriverSupport: Boolean(p.wantsDriverSupport),
              wantsHealthSupport: Boolean(p.wantsHealthSupport),
              supportPriority: Boolean(p.supportPriority),
              targetHours:
                typeof p.targetHours === 'number' && !isNaN(p.targetHours) && p.targetHours > 0
                  ? p.targetHours
                  : null,
              targetOvertimeHours:
                typeof p.targetOvertimeHours === 'number' &&
                !isNaN(p.targetOvertimeHours) &&
                p.targetOvertimeHours >= 0
                  ? p.targetOvertimeHours
                  : null,
              max8HourTrimCount:
                typeof p.max8HourTrimCount === 'number' &&
                !isNaN(p.max8HourTrimCount) &&
                p.max8HourTrimCount >= 0
                  ? Math.floor(p.max8HourTrimCount)
                  : null,
              driverMin16Hours: Boolean(p.driverMin16Hours),
            })
          )
        ),
        previousDuties: Array.isArray(workspace.previousDuties) ? [...workspace.previousDuties] : [],
        fixedSRC: Array.isArray(workspace.fixedSRC) ? [...workspace.fixedSRC] : [],
        leaves: Array.isArray(workspace.leaves) ? [...workspace.leaves] : [],
        trainings: Array.isArray(workspace.trainings) ? [...workspace.trainings] : [],
        preferences: Array.isArray(workspace.preferences) ? [...workspace.preferences] : [],
        workModels: Array.isArray(workspace.workModels) ? [...workspace.workModels] : [],
        conflictPairs: Array.isArray(workspace.conflictPairs) ? [...workspace.conflictPairs] : [],
      },
      scheduleResult: scheduleResult || null,
      baseScheduleResult: baseScheduleResult || null,
      overtimeBalanceFeedback: overtimeBalanceFeedback || null,
      currentStep,
    },
  };
}

/**
 * Validates any JSON string or object to ensure it is a safe and authentic Ulus Nöbet Listesi backup
 */
export function validateBackupContent(rawContent: string): ValidationResult {
  if (!rawContent || typeof rawContent !== 'string' || !rawContent.trim()) {
    return {
      valid: false,
      errorMessage: 'Seçilen dosya boş veya okunamadı.',
    };
  }

  let parsed: any;
  try {
    parsed = JSON.parse(rawContent);
  } catch (err: any) {
    return {
      valid: false,
      errorMessage: `Geçersiz JSON formatı: Dosya geçerli bir JSON belgesi değil (${err?.message || 'Ayrıştırma hatası'}).`,
    };
  }

  if (!parsed || typeof parsed !== 'object') {
    return {
      valid: false,
      errorMessage: 'Yedek dosyası kök öğesi bir nesne olmalıdır.',
    };
  }

  let workspaceCandidate: any = null;
  let scheduleResultCandidate: any = null;
  let baseScheduleResultCandidate: any = null;
  let overtimeBalanceFeedbackCandidate: any = null;
  let currentStepCandidate = 0;
  let exportedAtFormatted: string | undefined = undefined;
  let source: 'FULL_PACKAGE' | 'DIRECT_WORKSPACE' = 'FULL_PACKAGE';

  // Check if it's a full BackupPackage
  if (parsed.data && typeof parsed.data === 'object' && parsed.data.workspace) {
    workspaceCandidate = parsed.data.workspace;
    scheduleResultCandidate = parsed.data.scheduleResult || null;
    baseScheduleResultCandidate = parsed.data.baseScheduleResult || null;
    overtimeBalanceFeedbackCandidate = parsed.data.overtimeBalanceFeedback || null;
    currentStepCandidate = typeof parsed.data.currentStep === 'number' ? parsed.data.currentStep : 0;
    exportedAtFormatted =
      parsed.exportedAtFormatted ||
      (parsed.exportedAt ? formatTurkishDateTime(new Date(parsed.exportedAt)) : undefined);
    source = 'FULL_PACKAGE';
  } else if (parsed.settings && Array.isArray(parsed.personnel)) {
    // Direct StationWorkspaceData export
    workspaceCandidate = parsed;
    source = 'DIRECT_WORKSPACE';
  } else {
    return {
      valid: false,
      errorMessage:
        'Uyumsuz yedek dosyası: "settings" (ayarlar) ve "personnel" (personel havuzu) verisi bulunamadı.',
    };
  }

  // Validate settings
  const settings = workspaceCandidate.settings;
  if (!settings || typeof settings !== 'object') {
    return {
      valid: false,
      errorMessage: 'Yedek dosyasında geçerli bir "settings" nesnesi bulunamadı.',
    };
  }

  const year = Number(settings.year);
  const month = Number(settings.month);
  const requiredHours = Number(settings.requiredHours);

  if (isNaN(year) || year < 2020 || year > 2040) {
    return {
      valid: false,
      errorMessage: `Geçersiz yıl değeri (${settings.year}). Yıl 2020 ile 2040 arasında olmalıdır.`,
    };
  }

  if (isNaN(month) || month < 1 || month > 12) {
    return {
      valid: false,
      errorMessage: `Geçersiz ay değeri (${settings.month}). Ay 1 ile 12 arasında olmalıdır.`,
    };
  }

  if (isNaN(requiredHours) || requiredHours <= 0 || requiredHours > 400) {
    return {
      valid: false,
      errorMessage: `Geçersiz çalışma saati (${settings.requiredHours}). Hedef saat 1 ile 400 arasında olmalıdır.`,
    };
  }

  // Validate personnel array
  const rawPersonnel = workspaceCandidate.personnel;
  if (!Array.isArray(rawPersonnel) || rawPersonnel.length === 0) {
    return {
      valid: false,
      errorMessage: 'Yedek dosyasındaki personel havuzu boş veya geçerli bir liste değil.',
    };
  }

  const validPersonnel: Person[] = [];
  for (let i = 0; i < rawPersonnel.length; i++) {
    const p = rawPersonnel[i];
    if (!p || typeof p !== 'object' || !p.id || !p.name) {
      return {
        valid: false,
        errorMessage: `Personel listesinde ${i + 1}. kaydın "id" veya "name" alanı eksik.`,
      };
    }

    const title =
      p.title === 'ATT' ? 'ATT' : p.title === 'ATT_4_MODUL' ? 'ATT_4_MODUL' : 'AABT';
    const primaryPool = p.primaryPool === 'SRC' ? 'SRC' : 'ES_YSP';
    const canES =
      typeof p.canES === 'boolean' ? p.canES : canTitleBeES(title) && primaryPool !== 'SRC';
    const canYSP = typeof p.canYSP === 'boolean' ? p.canYSP : primaryPool !== 'SRC';
    const canSRC = typeof p.canSRC === 'boolean' ? p.canSRC : primaryPool === 'SRC';
    const targetHours =
      typeof p.targetHours === 'number' && !isNaN(p.targetHours) && p.targetHours > 0
        ? p.targetHours
        : null;
    const targetOvertimeHours =
      typeof p.targetOvertimeHours === 'number' &&
      !isNaN(p.targetOvertimeHours) &&
      p.targetOvertimeHours >= 0
        ? p.targetOvertimeHours
        : null;
    const max8HourTrimCount =
      typeof p.max8HourTrimCount === 'number' &&
      !isNaN(p.max8HourTrimCount) &&
      p.max8HourTrimCount >= 0
        ? Math.floor(p.max8HourTrimCount)
        : null;

    validPersonnel.push(
      sanitizePersonSupportFlags(
        sanitizePersonEveryOtherFlags({
          ...p,
          id: String(p.id),
          name: String(p.name).trim(),
          title,
          primaryPool,
          canES,
          canYSP,
          canSRC,
          wantsOvertime: Boolean(p.wantsOvertime),
          overtimePriority: Boolean(p.overtimePriority),
          avoidEveryOtherDay: Boolean(p.avoidEveryOtherDay),
          minimizeEveryOtherDay: Boolean(p.minimizeEveryOtherDay),
          wantsEveryOtherDay: Boolean(p.wantsEveryOtherDay),
          wantsDriverSupport: Boolean(p.wantsDriverSupport),
          wantsHealthSupport: Boolean(p.wantsHealthSupport),
          supportPriority: Boolean(p.supportPriority),
          targetHours,
          targetOvertimeHours,
          max8HourTrimCount,
          driverMin16Hours: Boolean(p.driverMin16Hours),
        })
      )
    );
  }

  // Sanitize and preserve all remaining arrays completely
  const previousDuties = Array.isArray(workspaceCandidate.previousDuties)
    ? workspaceCandidate.previousDuties
        .filter((pd: any) => pd && pd.personId && pd.date)
        .map((pd: any, idx: number) => {
          const hrs = Number(pd.hours);
          const hours = (hrs === 16 || hrs === 12 || hrs === 8 ? hrs : 24) as 24 | 16 | 12 | 8;
          return {
            ...pd,
            id: String(pd.id || `prev-${idx}`),
            personId: String(pd.personId),
            date: String(pd.date),
            hours,
            startTime: pd.startTime ? String(pd.startTime) : hours === 16 ? '17:00' : '09:00',
          };
        })
    : [];

  const fixedSRC = Array.isArray(workspaceCandidate.fixedSRC)
    ? workspaceCandidate.fixedSRC
        .filter((f: any) => f && f.personId && f.date)
        .map((f: any, idx: number) => {
          const hrs = Number(f.hours);
          const hours = (hrs === 16 || hrs === 12 || hrs === 8 ? hrs : 24) as 24 | 16 | 12 | 8;
          const startTime = f.startTime
            ? String(f.startTime)
            : hours === 16
            ? '17:00'
            : '09:00';
          const endTime = f.endTime
            ? String(f.endTime)
            : hours === 8
            ? '17:00'
            : hours === 12 && startTime === '09:00'
            ? '21:00'
            : '09:00';
          return {
            ...f,
            id: String(f.id || `fsrc-${idx}`),
            personId: String(f.personId),
            date: String(f.date),
            hours,
            startTime,
            endTime,
          };
        })
    : [];

  const leaves = Array.isArray(workspaceCandidate.leaves)
    ? workspaceCandidate.leaves
        .filter((l: any) => l && l.personId && l.startDate && (l.returnDate || l.endDate))
        .map((l: any, idx: number) => ({
          ...l,
          id: String(l.id || `lv-${idx}`),
          personId: String(l.personId),
          startDate: String(l.startDate),
          returnDate: String(l.returnDate || l.endDate),
        }))
    : [];

  const trainings = Array.isArray(workspaceCandidate.trainings)
    ? workspaceCandidate.trainings
        .filter((t: any) => t && t.personId && t.startDate)
        .map((t: any, idx: number) => ({
          ...t,
          id: String(t.id || `tr-${idx}`),
          personId: String(t.personId),
          startDate: String(t.startDate),
          endDate: String(t.endDate || t.returnDate || t.startDate),
          description: t.description ? String(t.description) : 'Hizmet İçi Eğitim',
        }))
    : [];

  const preferences = Array.isArray(workspaceCandidate.preferences)
    ? workspaceCandidate.preferences
        .filter((pr: any) => pr && pr.personId && pr.date && pr.type)
        .map((pr: any, idx: number) => {
          const hrs = Number(pr.hours);
          const validHours =
            hrs === 24 || hrs === 16 || hrs === 12 || hrs === 8
              ? (hrs as 24 | 16 | 12 | 8)
              : undefined;
          return {
            ...pr,
            id: String(pr.id || `pref-${idx}`),
            personId: String(pr.personId),
            date: String(pr.date),
            type: (pr.type === 'DONT_WANT' ? 'DONT_WANT' : 'WANT') as 'WANT' | 'DONT_WANT',
            ...(validHours ? { hours: validHours } : {}),
            ...(pr.startTime ? { startTime: pr.startTime } : {}),
            ...(pr.endTime ? { endTime: pr.endTime } : {}),
          };
        })
    : [];

  const workModels = Array.isArray(workspaceCandidate.workModels)
    ? workspaceCandidate.workModels
        .filter((wm: any) => wm && wm.personId && (wm.date || wm.startDate))
        .map((wm: any, idx: number) => {
          const hrs = Number(wm.hours);
          const hours = (hrs === 16 || hrs === 12 || hrs === 8 ? hrs : 24) as 24 | 16 | 12 | 8;
          const startTime = (wm.startTime || (hours === 16 ? '17:00' : '09:00')) as
            | '09:00'
            | '17:00'
            | '21:00';
          const endTime = (wm.endTime ||
            (hours === 8
              ? '17:00'
              : hours === 12 && startTime === '09:00'
              ? '21:00'
              : '09:00')) as '09:00' | '17:00' | '21:00';
          return {
            ...wm,
            id: String(wm.id || `wm-${idx}`),
            personId: String(wm.personId),
            role: (wm.role === 'YSP' ? 'YSP' : 'ES') as 'ES' | 'YSP',
            date: String(wm.date || wm.startDate),
            hours,
            startTime,
            endTime,
          };
        })
    : [];

  const conflictPairs = Array.isArray(workspaceCandidate.conflictPairs)
    ? workspaceCandidate.conflictPairs
        .filter((cp: any) => cp && ((cp.person1 && cp.person2) || (cp.personIdA && cp.personIdB)))
        .map((cp: any, idx: number) => {
          const isNever = cp.mode === 'NEVER' || cp.maxTogether === 0;
          const mode: 'NEVER' | 'LIMITED' = isNever ? 'NEVER' : 'LIMITED';
          const maxTogether: 0 | 1 | 2 | 3 = isNever
            ? 0
            : cp.maxTogether === 1 || cp.maxTogether === 2 || cp.maxTogether === 3
            ? cp.maxTogether
            : 1;
          const priority =
            typeof cp.priority === 'number' && Number.isFinite(cp.priority) && cp.priority >= 1
              ? Math.round(cp.priority)
              : idx + 1;
          return {
            ...cp,
            id: String(cp.id || `cp-${idx}`),
            person1: String(cp.person1 || cp.personIdA),
            person2: String(cp.person2 || cp.personIdB),
            mode,
            maxTogether,
            priority,
          };
        })
    : [];

  const overtimeBalanceScope =
    settings.overtimeBalanceScope === 'ALL_STATION' ? 'ALL_STATION' : 'WITHIN_POOL';

  const cleanWorkspace: StationWorkspaceData = {
    settings: {
      ...settings,
      year,
      month,
      requiredHours,
      overtimeBalanceScope,
      workerDriverEnabled: Boolean(settings.workerDriverEnabled),
      workerDriverMode:
        settings.workerDriverMode === 'DUAL_12H_MON_TUE_THU_FRI'
          ? 'DUAL_12H_MON_TUE_THU_FRI'
          : 'CLASSIC_8H',
      workerDriverCompleteTo24: settings.workerDriverCompleteTo24 !== false,
      workerDriverName:
        typeof settings.workerDriverName === 'string' && settings.workerDriverName.trim()
          ? settings.workerDriverName.trim()
          : undefined,
      workerDriverName2:
        typeof settings.workerDriverName2 === 'string' && settings.workerDriverName2.trim()
          ? settings.workerDriverName2.trim()
          : undefined,
      workerDriverFirstDayShift: settings.workerDriverFirstDayShift === 2 ? 2 : 1,
      workerDriverAllowedHolidays: Array.isArray(settings.workerDriverAllowedHolidays)
        ? Array.from(
            new Set(
              settings.workerDriverAllowedHolidays
                .filter((d: unknown): d is string => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.trim()))
                .map((d: string) => d.trim())
            )
          )
        : [],
    },
    personnel: validPersonnel,
    previousDuties,
    fixedSRC,
    leaves,
    trainings,
    preferences,
    workModels,
    conflictPairs,
  };

  // Validate scheduleResult & baseScheduleResult if present
  const validScheduleResult = normalizeScheduleResultCandidate(scheduleResultCandidate);
  const validBaseScheduleResult =
    normalizeScheduleResultCandidate(baseScheduleResultCandidate) || validScheduleResult;

  const aabtCount = validPersonnel.filter((p) => p.title === 'AABT').length;
  const attCount = validPersonnel.filter(
    (p) => p.title === 'ATT' || p.title === 'ATT_4_MODUL'
  ).length;
  const srcCount = validPersonnel.filter((p) => p.primaryPool === 'SRC').length;
  const hasSchedule = Boolean(validScheduleResult && validScheduleResult.assignments.length > 0);
  const assignmentCount = hasSchedule && validScheduleResult ? validScheduleResult.assignments.length : 0;

  const normalizedPackage: BackupPackage = {
    $schema: BACKUP_SCHEMA,
    app: APP_NAME,
    station: STATION_NAME,
    version: '1.0.0',
    backupVersion: BACKUP_VERSION,
    exportedAt: parsed.exportedAt || new Date().toISOString(),
    exportedAtFormatted: exportedAtFormatted || formatTurkishDateTime(),
    environment: parsed.environment || 'Web Browser',
    meta: {
      year,
      month,
      monthName: formatMonthYearTR(year, month, true),
      requiredHours,
      personnelCount: validPersonnel.length,
      aabtCount,
      attCount,
      srcCount,
      previousDutiesCount: previousDuties.length,
      fixedSrcCount: fixedSRC.length,
      leavesCount: leaves.length,
      trainingsCount: trainings.length,
      preferencesCount: preferences.length,
      workModelsCount: workModels.length,
      conflictPairsCount: conflictPairs.length,
      hasSchedule,
      assignmentCount,
    },
    data: {
      workspace: cleanWorkspace,
      scheduleResult: validScheduleResult,
      baseScheduleResult: validBaseScheduleResult,
      overtimeBalanceFeedback: overtimeBalanceFeedbackCandidate || null,
      currentStep: currentStepCandidate || (hasSchedule ? 6 : 0),
    },
  };

  const summary: ValidationSummary = {
    source,
    exportedAtFormatted: normalizedPackage.exportedAtFormatted,
    year,
    month,
    monthName: normalizedPackage.meta.monthName,
    requiredHours,
    personnelCount: validPersonnel.length,
    aabtCount,
    attCount,
    srcCount,
    hasSchedule,
    assignmentCount,
    previousDutiesCount: previousDuties.length,
    fixedSrcCount: fixedSRC.length,
    leavesCount: leaves.length,
    trainingsCount: trainings.length,
    preferencesCount: preferences.length,
    workModelsCount: workModels.length,
    conflictPairsCount: conflictPairs.length,
  };

  return {
    valid: true,
    parsedPackage: normalizedPackage,
    summary,
  };
}

/**
 * Saves a backup package to a JSON file.
 * Automatically delegates to Electron IPC native dialog when running in desktop portable EXE,
 * or standard UTF-8 Blob download when running in browser.
 */
export async function exportBackupToFile(
  pkg: BackupPackage
): Promise<{ success: boolean; canceled?: boolean; fileName?: string; filePath?: string; error?: string }> {
  const jsonContent = JSON.stringify(pkg, null, 2);
  const defaultFilename = generateBackupFilename();

  try {
    // 1. Check if running inside Electron desktop app
    if (
      typeof window !== 'undefined' &&
      window.electronAPI &&
      typeof window.electronAPI.saveBackupFile === 'function'
    ) {
      const res = await window.electronAPI.saveBackupFile(defaultFilename, jsonContent);
      if (res.canceled) {
        return { success: false, canceled: true };
      }
      if (!res.success) {
        return { success: false, error: res.error || 'Electron dosya kaydetme hatası.' };
      }

      saveLastBackupMeta(defaultFilename, 'Electron Desktop');
      return {
        success: true,
        fileName: res.fileName || defaultFilename,
        filePath: res.filePath,
      };
    }

    // 2. Web Browser Fallback (UTF-8 formatted Blob Download)
    const blob = new Blob([jsonContent], { type: 'application/json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', defaultFilename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    saveLastBackupMeta(defaultFilename, 'Web Browser');
    return {
      success: true,
      fileName: defaultFilename,
    };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Yedek dosyası dışa aktarılırken beklenmeyen bir hata oluştu.',
    };
  }
}

/**
 * Opens and reads a backup file.
 * Uses Electron native open file dialog if available, or HTML file input picker in browser.
 */
export async function importBackupFromFile(): Promise<{
  success: boolean;
  canceled?: boolean;
  content?: string;
  fileName?: string;
  error?: string;
}> {
  try {
    // 1. Check if running inside Electron desktop app
    if (
      typeof window !== 'undefined' &&
      window.electronAPI &&
      typeof window.electronAPI.openBackupFile === 'function'
    ) {
      const res = await window.electronAPI.openBackupFile();
      if (res.canceled) {
        return { success: false, canceled: true };
      }
      if (!res.success || !res.content) {
        return { success: false, error: res.error || 'Yedek dosyası okunamadı.' };
      }
      return {
        success: true,
        content: res.content,
        fileName: res.fileName,
      };
    }

    // 2. Web Browser Fallback (HTML5 File Input)
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.json,application/json';
      input.style.display = 'none';

      let isResolved = false;

      input.onchange = (e: Event) => {
        const target = e.target as HTMLInputElement;
        const file = target.files && target.files[0];
        if (!file) {
          isResolved = true;
          resolve({ success: false, canceled: true });
          return;
        }

        const reader = new FileReader();
        reader.onload = (event) => {
          isResolved = true;
          const content = event.target?.result as string;
          resolve({
            success: true,
            content,
            fileName: file.name,
          });
        };
        reader.onerror = () => {
          isResolved = true;
          resolve({
            success: false,
            error: 'Dosya okunurken tarayıcı hatası oluştu.',
          });
        };
        reader.readAsText(file, 'UTF-8');
      };

      // Handle user cancellation if dialog is closed without selection
      window.addEventListener(
        'focus',
        () => {
          setTimeout(() => {
            if (!isResolved && (!input.files || input.files.length === 0)) {
              // Dialog was likely canceled
            }
          }, 600);
        },
        { once: true }
      );

      document.body.appendChild(input);
      input.click();
      document.body.removeChild(input);
    });
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Yedek dosyası seçilirken bir hata oluştu.',
    };
  }
}

/**
 * Creates an automatic safety backup of current workspace and schedule
 * before overwriting during a restore operation.
 */
export function createSafetyBackup(
  workspace: StationWorkspaceData,
  scheduleResult: ScheduleResult | null,
  baseScheduleResult: ScheduleResult | null,
  overtimeBalanceFeedback: OvertimeBalanceResult | null,
  reason = 'Geri yükleme öncesi otomatik güvenlik yedeği'
): SafetyBackupRecord | null {
  try {
    const pkg = createBackupPackage(
      workspace,
      scheduleResult,
      baseScheduleResult,
      overtimeBalanceFeedback
    );
    const record: SafetyBackupRecord = {
      timestamp: new Date().toISOString(),
      formattedDate: formatTurkishDateTime(),
      reason,
      pkg,
    };
    localStorage.setItem(SAFETY_BACKUP_STORAGE_KEY, JSON.stringify(record));
    return record;
  } catch {
    return null;
  }
}

/**
 * Gets the latest safety backup record if one exists
 */
export function getLatestSafetyBackup(): SafetyBackupRecord | null {
  try {
    const raw = localStorage.getItem(SAFETY_BACKUP_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SafetyBackupRecord;
    if (parsed && parsed.pkg && parsed.pkg.data && parsed.pkg.data.workspace) {
      return parsed;
    }
  } catch {
    // Ignore
  }
  return null;
}

/**
 * Records metadata about the most recent backup taken
 */
function saveLastBackupMeta(fileName: string, environment: string) {
  try {
    const now = new Date();
    const info: LastBackupInfo = {
      timestamp: now.toISOString(),
      formattedDate: formatTurkishDateTime(now),
      fileName,
      environment,
    };
    localStorage.setItem(LAST_BACKUP_META_KEY, JSON.stringify(info));
  } catch {
    // Ignore
  }
}

/**
 * Retrieves the last backup metadata
 */
export function getLastBackupMeta(): LastBackupInfo | null {
  try {
    const raw = localStorage.getItem(LAST_BACKUP_META_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as LastBackupInfo;
  } catch {
    return null;
  }
}

/**
 * Saves schedule state to localStorage for persistence across reloads/restarts
 */
export function saveScheduleToStorage(
  scheduleResult: ScheduleResult | null,
  baseScheduleResult: ScheduleResult | null,
  overtimeBalanceFeedback: OvertimeBalanceResult | null,
  scheduleAlternatives?: ScheduleAlternative[],
  activeAlternativeIndex?: number
) {
  try {
    if (!scheduleResult) {
      localStorage.removeItem(SCHEDULE_STORAGE_KEY);
      return;
    }
    const payload = {
      scheduleResult,
      baseScheduleResult: baseScheduleResult || scheduleResult,
      overtimeBalanceFeedback: overtimeBalanceFeedback || null,
      scheduleAlternatives:
        Array.isArray(scheduleAlternatives) && scheduleAlternatives.length > 0
          ? scheduleAlternatives
          : undefined,
      activeAlternativeIndex:
        typeof activeAlternativeIndex === 'number' && activeAlternativeIndex >= 0
          ? activeAlternativeIndex
          : 0,
      savedAt: new Date().toISOString(),
    };
    localStorage.setItem(SCHEDULE_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Fallback without alternatives if localStorage quota is tight
    try {
      if (!scheduleResult) return;
      const minimalPayload = {
        scheduleResult,
        baseScheduleResult: baseScheduleResult || scheduleResult,
        overtimeBalanceFeedback: overtimeBalanceFeedback || null,
        savedAt: new Date().toISOString(),
      };
      localStorage.setItem(SCHEDULE_STORAGE_KEY, JSON.stringify(minimalPayload));
    } catch {
      // Ignore storage quota
    }
  }
}

/**
 * Loads schedule state from localStorage
 */
export function loadScheduleFromStorage(): {
  scheduleResult: ScheduleResult | null;
  baseScheduleResult: ScheduleResult | null;
  overtimeBalanceFeedback: OvertimeBalanceResult | null;
  scheduleAlternatives: ScheduleAlternative[];
  activeAlternativeIndex: number;
} {
  try {
    const raw = localStorage.getItem(SCHEDULE_STORAGE_KEY);
    if (!raw) {
      return {
        scheduleResult: null,
        baseScheduleResult: null,
        overtimeBalanceFeedback: null,
        scheduleAlternatives: [],
        activeAlternativeIndex: 0,
      };
    }
    const parsed = JSON.parse(raw);
    if (parsed && parsed.scheduleResult && Array.isArray(parsed.scheduleResult.assignments)) {
      const alts: ScheduleAlternative[] = Array.isArray(parsed.scheduleAlternatives)
        ? parsed.scheduleAlternatives
        : [];
      const rawIdx =
        typeof parsed.activeAlternativeIndex === 'number' ? parsed.activeAlternativeIndex : 0;
      const activeIdx =
        alts.length > 0 ? Math.max(0, Math.min(alts.length - 1, rawIdx)) : 0;
      return {
        scheduleResult: parsed.scheduleResult,
        baseScheduleResult: parsed.baseScheduleResult || parsed.scheduleResult,
        overtimeBalanceFeedback: parsed.overtimeBalanceFeedback || null,
        scheduleAlternatives: alts,
        activeAlternativeIndex: activeIdx,
      };
    }
  } catch {
    // Ignore
  }
  return {
    scheduleResult: null,
    baseScheduleResult: null,
    overtimeBalanceFeedback: null,
    scheduleAlternatives: [],
    activeAlternativeIndex: 0,
  };
}
