export type PersonTitle = 'AABT' | 'ATT' | 'ATT_4_MODUL';

export function canTitleBeES(title: PersonTitle): boolean {
  return title === 'AABT' || title === 'ATT_4_MODUL';
}

export function formatPersonTitleLabel(title: PersonTitle): string {
  return title === 'ATT_4_MODUL' ? 'ATT (4 Modül)' : title;
}

export const WORKER_DRIVER_ID = '__worker_driver__';
export const WORKER_DRIVER_2_ID = '__worker_driver_2__';

export function isWorkerDriverId(personId: string): boolean {
  return personId === WORKER_DRIVER_ID || personId === WORKER_DRIVER_2_ID;
}

export type WorkerDriverMode = 'CLASSIC_8H' | 'DUAL_12H_MON_TUE_THU_FRI';

export type PrimaryPool = 'ES_YSP' | 'SRC';

export type RoleType = 'ES' | 'YSP' | 'SRC';

export type WorkModelType = '24' | '16' | '12' | '8' | 'SPLIT';

export type FixedShiftCode = 'DAY_12' | 'NIGHT_12' | 'NIGHT_16' | 'DAY_8' | 'FULL_24';

export interface FixedShiftSpec {
  code: FixedShiftCode;
  label: string;
  hours: 24 | 16 | 12 | 8;
  startTime: '09:00' | '17:00' | '21:00';
  endTime: '09:00' | '17:00' | '21:00';
}

export const FIXED_SHIFT_SPECS: Record<FixedShiftCode, FixedShiftSpec> = {
  FULL_24: {
    code: 'FULL_24',
    label: '24 Saat (09:00–09:00)',
    hours: 24,
    startTime: '09:00',
    endTime: '09:00',
  },
  DAY_12: {
    code: 'DAY_12',
    label: 'Gündüz 12 Saat (09:00–21:00)',
    hours: 12,
    startTime: '09:00',
    endTime: '21:00',
  },
  NIGHT_12: {
    code: 'NIGHT_12',
    label: 'Gece 12 Saat (21:00–09:00)',
    hours: 12,
    startTime: '21:00',
    endTime: '09:00',
  },
  DAY_8: {
    code: 'DAY_8',
    label: '8 Saat (09:00–17:00)',
    hours: 8,
    startTime: '09:00',
    endTime: '17:00',
  },
  NIGHT_16: {
    code: 'NIGHT_16',
    label: '16 Saat (17:00–09:00)',
    hours: 16,
    startTime: '17:00',
    endTime: '09:00',
  },
};

export function formatFixedShiftLabel(
  hours: 24 | 16 | 12 | 8,
  startTime?: string,
  endTime?: string
): string {
  if (hours === 24) return '24 Saat (09:00–09:00)';
  if (hours === 16) return '16 Saat (17:00–09:00)';
  if (hours === 8) return '8 Saat (09:00–17:00)';
  if (hours === 12 && startTime === '21:00') return 'Gece 12 Saat (21:00–09:00)';
  if (hours === 12) return 'Gündüz 12 Saat (09:00–21:00)';
  return `${hours} Saat (${startTime || '09:00'}–${endTime || '09:00'})`;
}

export type PreferenceType = 'WANT' | 'DONT_WANT';

export interface Person {
  id: string;
  name: string;
  title: PersonTitle;
  primaryPool: PrimaryPool;
  canES: boolean;
  canYSP: boolean;
  canSRC: boolean;
  wantsOvertime: boolean;
  overtimePriority: boolean;
  avoidEveryOtherDay: boolean;
  minimizeEveryOtherDay: boolean;
  wantsEveryOtherDay?: boolean; // Günaşırı istiyor / 3 günaşırıyı sorun etmiyor; liste döngüsü için günaşırı gerektiğinde öncelikle kullanılır
  wantsDriverSupport?: boolean; // Sürücü destek istiyor (E.S./YSP havuzundan SRC nöbeti almak istiyor)
  wantsHealthSupport?: boolean; // Sağlıkçı destek istiyor (SRC havuzundan E.S./YSP nöbeti almak istiyor)
  supportPriority?: boolean; // Destek isteyenler arasında öncelikli destek yazılacak kişi
  targetHours?: number | null; // Kişiye özel aylık hedef çalışma saati (örn: 88). Boşsa ay ayarından + izinden hesaplanır.
  targetOvertimeHours?: number | null; // Kişiye özel aylık hedef fazla mesai saati (örn: 16, 24, 32, 40). Girildiğinde bu değere en yakın fazla mesai verilir.
  max8HourTrimCount?: number | null; // İşçi Sürücü açıkken sürücüleri 24 saate tamamlamak için bu sağlıkçıdan ayda maksimum kaç kez 8 saat kesilebileceği (örn: 0, 1, 2, 3). Boşsa diğer yazılmayanlarla eşit dağıtılır.
  driverMin16Hours?: boolean; // Sürücüler için Min 16 Saat: Etkin olduğunda sürücüler arasında en az 16 saatlik nöbet bu sürücüye yazılır ve 16 saatlik nöbet eklenmemesi için fazla mesai yazılmaz.
}

/**
 * Ensures `avoidEveryOtherDay`, `minimizeEveryOtherDay`, and `wantsEveryOtherDay` are booleans
 * and NEVER active at the same time (mutually exclusive single selection).
 */
export function sanitizePersonEveryOtherFlags(
  person: Person,
  preferredChanged?: 'AVOID' | 'MINIMIZE' | 'WANT'
): Person {
  let avoid = Boolean(person.avoidEveryOtherDay);
  let minimize = Boolean(person.minimizeEveryOtherDay);
  let wants = Boolean(person.wantsEveryOtherDay);

  const activeCount = (avoid ? 1 : 0) + (minimize ? 1 : 0) + (wants ? 1 : 0);
  if (activeCount > 1) {
    if (preferredChanged === 'WANT' && wants) {
      avoid = false;
      minimize = false;
    } else if (preferredChanged === 'MINIMIZE' && minimize) {
      avoid = false;
      wants = false;
    } else if (preferredChanged === 'AVOID' && avoid) {
      minimize = false;
      wants = false;
    } else if (avoid) {
      minimize = false;
      wants = false;
    } else if (minimize) {
      wants = false;
    }
  }
  return {
    ...person,
    avoidEveryOtherDay: avoid,
    minimizeEveryOtherDay: minimize,
    wantsEveryOtherDay: wants,
  };
}

/**
 * Keeps cross-pool support preferences consistent with primaryPool and role competencies:
 * - ES_YSP personnel can only use `wantsDriverSupport` (requires `canSRC`)
 * - SRC personnel can only use `wantsHealthSupport` (requires `canES || canYSP`)
 * - `supportPriority` is only active when the corresponding support preference is enabled.
 */
export function sanitizePersonSupportFlags(person: Person): Person {
  const isSrcPool = person.primaryPool === 'SRC';
  let canES = !canTitleBeES(person.title) ? false : Boolean(person.canES);
  let canYSP = Boolean(person.canYSP);
  let canSRC = Boolean(person.canSRC);
  let wantsDriverSupport = !isSrcPool && Boolean(person.wantsDriverSupport);
  let wantsHealthSupport = isSrcPool && Boolean(person.wantsHealthSupport);

  if (wantsDriverSupport && !canSRC) {
    wantsDriverSupport = false;
  }
  if (wantsHealthSupport && !canES && !canYSP) {
    wantsHealthSupport = false;
  }

  const hasWantedSupport = wantsDriverSupport || wantsHealthSupport;
  const supportPriority = hasWantedSupport && Boolean(person.supportPriority);
  const driverMin16Hours = isSrcPool && Boolean(person.driverMin16Hours);

  return {
    ...person,
    canES,
    canYSP,
    canSRC,
    wantsDriverSupport,
    wantsHealthSupport,
    supportPriority,
    driverMin16Hours,
    ...(driverMin16Hours
      ? {
          wantsOvertime: false,
          overtimePriority: false,
        }
      : {}),
  };
}

export interface PreviousDuty {
  id: string;
  personId: string;
  date: string; // YYYY-MM-DD (in previous month, e.g., 2026-09-30)
  hours: 24 | 16 | 12 | 8;
  startTime?: string; // default '09:00' for 24/12/8, '17:00' for 16
}

export interface FixedSRC {
  id: string;
  personId: string;
  date: string; // YYYY-MM-DD
  hours: 24 | 16 | 12 | 8;
  startTime?: string; // '09:00' | '17:00' | '21:00'
  endTime?: string;   // '09:00' | '17:00' | '21:00'
}

export interface Leave {
  id: string;
  personId: string;
  startDate: string;  // YYYY-MM-DD (first day of leave)
  returnDate: string; // YYYY-MM-DD (day person returns to work and CAN work)
}

export interface Training {
  id: string;
  personId: string;
  startDate: string; // YYYY-MM-DD (inclusive)
  endDate: string;   // YYYY-MM-DD (inclusive)
  description?: string;
}

export interface Preference {
  id: string;
  personId: string;
  date: string; // YYYY-MM-DD
  type: PreferenceType;
  hours?: 24 | 16 | 12 | 8;
  startTime?: '09:00' | '17:00' | '21:00';
  endTime?: '09:00' | '17:00' | '21:00';
}

/**
 * Returns true if a DONT_WANT preference blocks the entire 24-hour duty day (09:00–09:00).
 * Legacy DONT_WANT entries without `hours` or with `hours === 24` are full-day blocks.
 */
export function isFullDayDontWant(
  pref: Pick<Preference, 'type' | 'hours'>
): boolean {
  if (pref.type !== 'DONT_WANT') return false;
  return !pref.hours || pref.hours === 24;
}

/**
 * Computes the [startOffset, endOffset) window within a 24-hour duty day (where 09:00 = 0,
 * 17:00 = 8, 21:00 = 12, next day 09:00 = 24) for a shift or preference specification.
 */
export function getIntraDayShiftWindow(spec: {
  hours?: 24 | 16 | 12 | 8;
  startTime?: string;
}): [number, number] {
  const hours = spec.hours ?? 24;
  if (hours === 24) return [0, 24];
  if (hours === 16) return [8, 24]; // 17:00–09:00
  if (hours === 8) return [0, 8];   // 09:00–17:00
  if (spec.startTime === '21:00' || spec.startTime === '20:00') {
    return [12, 24]; // 21:00–09:00
  }
  return [0, 12];    // 09:00–21:00
}

/**
 * Returns true if two shift specifications on the same duty day overlap in time.
 * For example:
 * - 8h (09:00–17:00) and 16h (17:00–09:00) do NOT overlap -> false
 * - 12h Day (09:00–21:00) and 12h Night (21:00–09:00) do NOT overlap -> false
 * - 12h Day (09:00–21:00) and 16h (17:00–09:00) DO overlap -> true
 * - 24h (09:00–09:00) and any shift DO overlap -> true
 */
export function doIntraDayShiftsOverlap(
  a: { hours?: 24 | 16 | 12 | 8; startTime?: string },
  b: { hours?: 24 | 16 | 12 | 8; startTime?: string }
): boolean {
  const [s1, e1] = getIntraDayShiftWindow(a);
  const [s2, e2] = getIntraDayShiftWindow(b);
  return Math.max(s1, s2) < Math.min(e1, e2);
}

/**
 * Returns true if the given shift segment overlaps the blocked time window of a `DONT_WANT` preference.
 * - Full-day DONT_WANT (`!pref.hours || pref.hours === 24`): overlaps ANY shift on that date.
 * - Partial-day DONT_WANT (e.g. `09:00–17:00` 8h): overlaps `24h`, `09:00–17:00` 8h, and `09:00–21:00` 12h,
 *   but does NOT overlap `17:00–09:00` 16h or `21:00–09:00` 12h.
 */
export function doesShiftOverlapDontWant(
  seg: { hours: 24 | 16 | 12 | 8; startTime?: string },
  pref: Pick<Preference, 'type' | 'hours' | 'startTime'>
): boolean {
  if (pref.type !== 'DONT_WANT') return false;
  if (!pref.hours || pref.hours === 24) return true;
  const [s1, e1] = getIntraDayShiftWindow(seg);
  const [s2, e2] = getIntraDayShiftWindow(pref);
  return Math.max(s1, s2) < Math.min(e1, e2);
}

/**
 * Formats a compact time-range badge for a partial-day DONT_WANT preference
 * (e.g. "09:00-17:00", "17:00-09:00", "09:00-21:00", "21:00-09:00").
 */
export function formatDontWantCompactSlot(
  pref: Pick<Preference, 'hours' | 'startTime' | 'endTime'>
): string {
  if (!pref.hours || pref.hours === 24) return '24s';
  if (pref.hours === 8) return '09:00-17:00';
  if (pref.hours === 16) return '17:00-09:00';
  if (pref.hours === 12 && pref.startTime === '21:00') return '21:00-09:00';
  return '09:00-21:00';
}

export interface WorkModel {
  id: string;
  personId: string;
  role: 'ES' | 'YSP';
  date: string; // YYYY-MM-DD
  hours: 24 | 16 | 12 | 8;
  startTime: '09:00' | '17:00' | '21:00';
  endTime: '09:00' | '17:00' | '21:00';
  // Legacy optional fields for backwards compatibility
  startDate?: string;
  endDate?: string;
  type?: WorkModelType;
}

export type ConflictPairMode = 'NEVER' | 'LIMITED';
export type ConflictPairMaxCount = 0 | 1 | 2 | 3;

export interface ConflictPair {
  id: string;
  person1: string; // personId
  person2: string; // personId
  mode?: ConflictPairMode; // 'NEVER' (Hiç olmasın - 0) | 'LIMITED' (Az olsun - 1, 2, 3)
  maxTogether?: ConflictPairMaxCount; // 0 for NEVER, 1 | 2 | 3 for LIMITED
  priority?: number; // 1-based priority rank (1 = highest priority)
}

export type OvertimeBalanceScope = 'WITHIN_POOL' | 'ALL_STATION';

export interface MonthlySettings {
  year: number;
  month: number; // 1 = Ocak ... 12 = Aralık
  requiredHours: number; // e.g., 176
  overtimeBalanceScope?: OvertimeBalanceScope; // 'WITHIN_POOL' = Sürücü/Sağlıkçı kendi aralarında eşit | 'ALL_STATION' = Tüm listede eşit
  workerDriverEnabled?: boolean; // İşçi Sürücü modu (Aktif / Pasif)
  workerDriverMode?: WorkerDriverMode; // 'CLASSIC_8H' = 1 işçi 09:00-17:00 (8s) | 'DUAL_12H_MON_TUE_THU_FRI' = 2 işçi Sal/Çar/Cum/Cmt (12s+12s)
  workerDriverName?: string; // Opsiyonel 1. İşçi Sürücü adı (varsayılan: "İşçi Sürücü" veya ikili modda "İşçi Sürücü 1")
  workerDriverName2?: string; // Opsiyonel 2. İşçi Sürücü adı (varsayılan: "İşçi Sürücü 2")
  workerDriverFirstDayShift?: 1 | 2; // İkili 12s modda Sal/Çar Gündüz 12 (09:00-21:00) tutacak işçi sürücü (1 veya 2; varsayılan: 1)
  workerDriverCompleteTo24?: boolean; // Klasik 8s modda sürücülerin 16s nöbetlerini sağlıkçılardan 8s keserek 24s'ye tamamla (varsayılan: true)
  workerDriverAllowedHolidays?: string[]; // YYYY-MM-DD — İşçi sürücülerin çalışmasına izin verilen resmi tatil/bayram günleri (varsayılan: boş = çalışmaz)
}

export function getWorkerDriverMode(
  settings?: Pick<MonthlySettings, 'workerDriverMode'>
): WorkerDriverMode {
  return settings?.workerDriverMode === 'DUAL_12H_MON_TUE_THU_FRI'
    ? 'DUAL_12H_MON_TUE_THU_FRI'
    : 'CLASSIC_8H';
}

export function isClassicWorkerDriverMode(
  settings?: Pick<MonthlySettings, 'workerDriverEnabled' | 'workerDriverMode'>
): boolean {
  return Boolean(settings?.workerDriverEnabled) && getWorkerDriverMode(settings) === 'CLASSIC_8H';
}

export function isDualWorkerDriverMode(
  settings?: Pick<MonthlySettings, 'workerDriverEnabled' | 'workerDriverMode'>
): boolean {
  return (
    Boolean(settings?.workerDriverEnabled) &&
    getWorkerDriverMode(settings) === 'DUAL_12H_MON_TUE_THU_FRI'
  );
}

export function getWorkerDriverDisplayName(
  settings?: Pick<MonthlySettings, 'workerDriverName' | 'workerDriverMode'>
): string {
  const trimmed = settings?.workerDriverName?.trim();
  if (trimmed && trimmed.length > 0) return trimmed;
  return getWorkerDriverMode(settings) === 'DUAL_12H_MON_TUE_THU_FRI'
    ? 'İşçi Sürücü 1'
    : 'İşçi Sürücü';
}

export function getWorkerDriver2DisplayName(
  settings?: Pick<MonthlySettings, 'workerDriverName2'>
): string {
  const trimmed = settings?.workerDriverName2?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : 'İşçi Sürücü 2';
}

export function getWorkerDriverDisplayNameById(
  personId: string,
  settings?: Pick<MonthlySettings, 'workerDriverName' | 'workerDriverName2' | 'workerDriverMode'>
): string {
  if (personId === WORKER_DRIVER_2_ID) {
    return getWorkerDriver2DisplayName(settings);
  }
  return getWorkerDriverDisplayName(settings);
}

export function isWorkerDriverCompleteTo24Enabled(
  settings?: Pick<MonthlySettings, 'workerDriverEnabled' | 'workerDriverCompleteTo24' | 'workerDriverMode'>
): boolean {
  return isClassicWorkerDriverMode(settings) && settings?.workerDriverCompleteTo24 !== false;
}

export interface AssignmentSegment {
  personId: string;
  role: RoleType;
  startTime: '09:00' | '17:00' | '21:00';
  endTime: '09:00' | '17:00' | '21:00';
  hours: 24 | 16 | 12 | 8;
  isSupport: boolean; // true if person came from the opposite pool as support
}

export interface DailyAssignment {
  date: string; // YYYY-MM-DD
  dayOfMonth: number; // 1..31
  es: AssignmentSegment[];
  ysp: AssignmentSegment[];
  src: AssignmentSegment[];
  splitModeES_YSP: '24' | '12+12' | '8+16';
  splitModeSRC: '24' | '12+12' | '8+16';
  usedSupportES_YSP: boolean;
  usedSupportSRC: boolean;
}

export type ValidationSeverity = 'ERROR' | 'WARNING';

export interface ValidationIssue {
  ruleId: string;
  severity: ValidationSeverity;
  personId?: string;
  person?: string;
  date?: string;
  role?: RoleType;
  message: string;
  details?: string;
}

export interface PersonMonthlySummary {
  personId: string;
  personName: string;
  title: PersonTitle;
  primaryPool: PrimaryPool;
  totalHours: number;
  normalHours: number;
  overtimeHours: number;
  targetHours?: number;
  targetOvertimeHours?: number | null;
  max8HourTrimCount?: number | null;
  driverMin16Hours?: boolean;
  leaveDeductedHours?: number;
  effectiveRequiredHours?: number;
  shift24Count: number;    // Sadece gerçekten 24 saatlik olarak tutulan nöbet sayısı
  day12Count?: number;     // 12 saatlik gündüz (09:00-21:00 / 08:00-20:00) nöbet sayısı
  night12Count?: number;   // 12 saatlik gece (21:00-09:00 / 20:00-08:00) nöbet sayısı
  shift16Count?: number;   // 16 saatlik nöbet sayısı
  shift8Count?: number;    // 8 saatlik nöbet sayısı
  missingHours: number;    // max(0, normalHours - totalHours)
  dutySummaryCode: string; // "[24 saatlik nöbet sayısı]n+[eksik saat]" örn: "7n+12", "8n+0"
  overtime12Count: number;
  overtime24Count: number;
  shiftCount: number;
  esCount: number;
  yspCount: number;
  srcCount: number;
  supportCount: number;
  everyOtherCount: number; // Günaşırı sayısı (max 3)
  maxGapDays: number;      // Maksimum boş gün sayısı (max 9)
  violationCount?: number; // Kişiye ait kural ihlali sayısı
  wantsOvertime: boolean;
  overtimePriority: boolean;
  avoidEveryOtherDay: boolean;
  minimizeEveryOtherDay: boolean;
  wantsEveryOtherDay?: boolean;
}

/**
 * Formats the personnel duty summary:
 * - Only 24h shifts: "[24s nöbet sayısı]n" (e.g. "8n", "7n")
 * - 24h shifts + partial shift hours (12s, 8s, 16s): "[24s nöbet sayısı]n+[kısmi nöbet saati]" (e.g. "7n+12", "6n+8")
 */
export function formatPersonDutySummary(
  shift24Count: number,
  normalHours: number,
  totalHours: number
): { missingHours: number; dutySummaryCode: string } {
  const missingHours = Math.max(0, normalHours - totalHours);
  const partialHours = Math.max(0, totalHours - shift24Count * 24);
  return {
    missingHours,
    dutySummaryCode: partialHours > 0 ? `${shift24Count}n+${partialHours}` : `${shift24Count}n`,
  };
}

export type OvertimeSplitCap = 0 | 1 | 2 | 3 | 4;

export interface OvertimeSplitDetail {
  date: string;
  dayOfMonth: number;
  role: RoleType;
  originalPersonId: string;
  originalPersonName: string;
  firstHalfPersonId: string;
  firstHalfPersonName: string;
  secondHalfPersonId: string;
  secondHalfPersonName: string;
}

export interface OvertimeBalanceResult {
  scheduleResult: ScheduleResult;
  maxAllowedSplits: OvertimeSplitCap;
  applied: boolean;
  rolledBack: boolean;
  strictViolationsCount: number;
  isValid: boolean;
  split12Count: number;
  splitDetails: OvertimeSplitDetail[];
  fullTransfersCount: number;
  unsplit24BlocksCount: number;
  isPerfectlyEqual: boolean;
  inequalityReason?: string;
  statusMessage: string;
  detailedMessage: string;
}

export interface WeekendBalancePersonStat {
  personId: string;
  name: string;
  primaryPool: PrimaryPool;
  beforeDays: number;
  afterDays: number;
  beforeHours: number;
  afterHours: number;
  saturdayCount: number;
  sundayCount: number;
}

export interface WeekendBalanceResult {
  scheduleResult: ScheduleResult;
  applied: boolean;
  swapsCount: number;
  strictViolationsCount: number;
  isValid: boolean;
  statusMessage: string;
  detailedMessage: string;
  personStats: WeekendBalancePersonStat[];
}

export type ScheduleSuggestionCategory =
  | 'SPLIT_PREVENTION'
  | 'REQUEST_IMPACT'
  | 'DRIVER_SUPPORT'
  | 'SUPPORT_PREVENTION'
  | 'OVERTIME_BALANCE'
  | 'LEAVE_OPTIMIZATION'
  | 'EVERY_OTHER_DAY'
  | 'CONFLICT_PAIR'
  | 'TRAINING_INFO';

export interface ScheduleSuggestion {
  id: string;
  category: ScheduleSuggestionCategory;
  severity: 'ACTIONABLE' | 'OPTIMIZATION' | 'HIGH' | 'MEDIUM' | 'INFO';
  title: string;
  message: string;
  personId?: string;
  personName?: string;
  date?: string;
}

export interface ScheduleResult {
  success: boolean;
  assignments: DailyAssignment[];
  summaries: PersonMonthlySummary[];
  validationIssues: ValidationIssue[];
  suggestions?: ScheduleSuggestion[];
  optimizationMetrics: {
    totalSupportShifts: number;
    totalSplitDays: number;
    conflictPairCoOccurrences: number;
    repeatedTeamCount: number;
    esSpreadDelta: number;
    everyOtherDayPreferenceViolations: number;
    avoidEveryOtherActiveCount: number;
    avoidEveryOtherViolationsCount: number;
    minimizeEveryOtherActiveCount: number;
    minimizeEveryOtherTotalAssigned: number;
    minimizeEveryOtherTheoreticalMin: number;
  };
  executionLog: string[];
}

export interface ScheduleAlternative {
  id: string;
  label: string;
  signature: string;
  result: ScheduleResult;
  diffDaysFromFirst: number;
  totalEveryOtherCount: number;
  maxOvertimeHours: number;
  minOvertimeHours: number;
  overtimeSpreadHours: number;
  totalSupportShifts: number;
  esSpreadDelta: number;
  isBestQuality?: boolean;
}

export interface StationWorkspaceData {
  settings: MonthlySettings;
  personnel: Person[];
  previousDuties: PreviousDuty[];
  fixedSRC: FixedSRC[];
  leaves: Leave[];
  trainings: Training[];
  preferences: Preference[];
  workModels: WorkModel[];
  conflictPairs: ConflictPair[];
}

export const TURKISH_MONTHS = [
  'Ocak',
  'Şubat',
  'Mart',
  'Nisan',
  'Mayıs',
  'Haziran',
  'Temmuz',
  'Ağustos',
  'Eylül',
  'Ekim',
  'Kasım',
  'Aralık',
];

export const TURKISH_DAYS_SHORT = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'];
export const TURKISH_DAYS_LONG = [
  'Pazar',
  'Pazartesi',
  'Salı',
  'Çarşamba',
  'Perşembe',
  'Cuma',
  'Cumartesi',
];

export function getDaysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

export function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

export function makeDateStr(year: number, month: number, day: number): string {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

export function parseDateStr(dateStr: string): { year: number; month: number; day: number } {
  const [y, m, d] = dateStr.split('-').map(Number);
  return { year: y, month: m, day: d };
}

export function getDayOfWeekTR(dateStr: string, long = false): string {
  const { year, month, day } = parseDateStr(dateStr);
  const dt = new Date(year, month - 1, day, 12, 0, 0);
  return long ? TURKISH_DAYS_LONG[dt.getDay()] : TURKISH_DAYS_SHORT[dt.getDay()];
}

export function formatDateTR(dateStr: string, includeDayName = false): string {
  if (!dateStr) return '';
  const { year, month, day } = parseDateStr(dateStr);
  const monthName = TURKISH_MONTHS[month - 1] || '';
  if (includeDayName) {
    return `${day} ${monthName} ${year} ${getDayOfWeekTR(dateStr, false)}`;
  }
  return `${day} ${monthName} ${year}`;
}

export function formatShortDateTR(dateStr: string): string {
  if (!dateStr) return '';
  const { month, day } = parseDateStr(dateStr);
  const monthName = TURKISH_MONTHS[month - 1] || '';
  return `${day} ${monthName}`;
}

export function formatMonthYearTR(year: number, month: number, uppercase = false): string {
  const name = `${TURKISH_MONTHS[month - 1]} ${year}`;
  return uppercase ? name.toLocaleUpperCase('tr-TR') : name;
}

export function getPreviousMonthInfo(year: number, month: number): {
  prevYear: number;
  prevMonth: number;
  daysInPrevMonth: number;
} {
  const prevMonth = month === 1 ? 12 : month - 1;
  const prevYear = month === 1 ? year - 1 : year;
  const daysInPrevMonth = getDaysInMonth(prevYear, prevMonth);
  return { prevYear, prevMonth, daysInPrevMonth };
}

export function getAllMonthDates(year: number, month: number): string[] {
  const count = getDaysInMonth(year, month);
  const dates: string[] = [];
  for (let d = 1; d <= count; d++) {
    dates.push(makeDateStr(year, month, d));
  }
  return dates;
}

export function formatRequiredHoursBreakdown(requiredHours: number): string {
  const fullShifts = Math.floor(requiredHours / 24);
  const remainder = requiredHours % 24;
  if (remainder === 0) {
    return `${fullShifts} x 24 saat (${fullShifts} nöbet)`;
  }
  return `${fullShifts} x 24 saat + ${remainder} saat (${fullShifts} nöbet + ${remainder} saat)`;
}

/**
 * Fixed official holidays in Turkey (MM-DD -> Holiday Name)
 */
const TURKISH_FIXED_OFFICIAL_HOLIDAYS: Record<string, string> = {
  '01-01': '1 Ocak Yılbaşı',
  '04-23': '23 Nisan Ulusal Egemenlik ve Çocuk Bayramı',
  '05-01': '1 Mayıs Emek ve Dayanışma Günü',
  '05-19': "19 Mayıs Atatürk'ü Anma, Gençlik ve Spor Bayramı",
  '07-15': '15 Temmuz Demokrasi ve Millî Birlik Günü',
  '08-30': '30 Ağustos Zafer Bayramı',
  '10-29': '29 Ekim Cumhuriyet Bayramı',
};

/**
 * Official Diyanet / Resmi Gazete religious holidays in Turkey (Ramazan Bayramı 1-3. Gün & Kurban Bayramı 1-4. Gün)
 * by Gregorian year, with automatic Islamic calendar fallback for any year outside the table.
 */
const TURKISH_RELIGIOUS_OFFICIAL_HOLIDAYS_BY_YEAR: Record<number, Record<string, string>> = {
  2024: {
    '2024-04-10': 'Ramazan Bayramı (1. Gün)',
    '2024-04-11': 'Ramazan Bayramı (2. Gün)',
    '2024-04-12': 'Ramazan Bayramı (3. Gün)',
    '2024-06-16': 'Kurban Bayramı (1. Gün)',
    '2024-06-17': 'Kurban Bayramı (2. Gün)',
    '2024-06-18': 'Kurban Bayramı (3. Gün)',
    '2024-06-19': 'Kurban Bayramı (4. Gün)',
  },
  2025: {
    '2025-03-30': 'Ramazan Bayramı (1. Gün)',
    '2025-03-31': 'Ramazan Bayramı (2. Gün)',
    '2025-04-01': 'Ramazan Bayramı (3. Gün)',
    '2025-06-06': 'Kurban Bayramı (1. Gün)',
    '2025-06-07': 'Kurban Bayramı (2. Gün)',
    '2025-06-08': 'Kurban Bayramı (3. Gün)',
    '2025-06-09': 'Kurban Bayramı (4. Gün)',
  },
  2026: {
    '2026-03-20': 'Ramazan Bayramı (1. Gün)',
    '2026-03-21': 'Ramazan Bayramı (2. Gün)',
    '2026-03-22': 'Ramazan Bayramı (3. Gün)',
    '2026-05-27': 'Kurban Bayramı (1. Gün)',
    '2026-05-28': 'Kurban Bayramı (2. Gün)',
    '2026-05-29': 'Kurban Bayramı (3. Gün)',
    '2026-05-30': 'Kurban Bayramı (4. Gün)',
  },
  2027: {
    '2027-03-09': 'Ramazan Bayramı (1. Gün)',
    '2027-03-10': 'Ramazan Bayramı (2. Gün)',
    '2027-03-11': 'Ramazan Bayramı (3. Gün)',
    '2027-05-16': 'Kurban Bayramı (1. Gün)',
    '2027-05-17': 'Kurban Bayramı (2. Gün)',
    '2027-05-18': 'Kurban Bayramı (3. Gün)',
    '2027-05-19': 'Kurban Bayramı (4. Gün)',
  },
  2028: {
    '2028-02-26': 'Ramazan Bayramı (1. Gün)',
    '2028-02-27': 'Ramazan Bayramı (2. Gün)',
    '2028-02-28': 'Ramazan Bayramı (3. Gün)',
    '2028-05-05': 'Kurban Bayramı (1. Gün)',
    '2028-05-06': 'Kurban Bayramı (2. Gün)',
    '2028-05-07': 'Kurban Bayramı (3. Gün)',
    '2028-05-08': 'Kurban Bayramı (4. Gün)',
  },
  2029: {
    '2029-02-14': 'Ramazan Bayramı (1. Gün)',
    '2029-02-15': 'Ramazan Bayramı (2. Gün)',
    '2029-02-16': 'Ramazan Bayramı (3. Gün)',
    '2029-04-24': 'Kurban Bayramı (1. Gün)',
    '2029-04-25': 'Kurban Bayramı (2. Gün)',
    '2029-04-26': 'Kurban Bayramı (3. Gün)',
    '2029-04-27': 'Kurban Bayramı (4. Gün)',
  },
  2030: {
    '2030-02-04': 'Ramazan Bayramı (1. Gün)',
    '2030-02-05': 'Ramazan Bayramı (2. Gün)',
    '2030-02-06': 'Ramazan Bayramı (3. Gün)',
    '2030-04-13': 'Kurban Bayramı (1. Gün)',
    '2030-04-14': 'Kurban Bayramı (2. Gün)',
    '2030-04-15': 'Kurban Bayramı (3. Gün)',
    '2030-04-16': 'Kurban Bayramı (4. Gün)',
  },
  2031: {
    '2031-01-24': 'Ramazan Bayramı (1. Gün)',
    '2031-01-25': 'Ramazan Bayramı (2. Gün)',
    '2031-01-26': 'Ramazan Bayramı (3. Gün)',
    '2031-04-02': 'Kurban Bayramı (1. Gün)',
    '2031-04-03': 'Kurban Bayramı (2. Gün)',
    '2031-04-04': 'Kurban Bayramı (3. Gün)',
    '2031-04-05': 'Kurban Bayramı (4. Gün)',
  },
  2032: {
    '2032-01-14': 'Ramazan Bayramı (1. Gün)',
    '2032-01-15': 'Ramazan Bayramı (2. Gün)',
    '2032-01-16': 'Ramazan Bayramı (3. Gün)',
    '2032-03-22': 'Kurban Bayramı (1. Gün)',
    '2032-03-23': 'Kurban Bayramı (2. Gün)',
    '2032-03-24': 'Kurban Bayramı (3. Gün)',
    '2032-03-25': 'Kurban Bayramı (4. Gün)',
  },
};

/**
 * Returns the Turkish official holiday name if `dateStr` (YYYY-MM-DD) is an official holiday in Turkey,
 * or `null` otherwise. Automatically adapts to the year and month of `dateStr`.
 */
export function getTurkishOfficialHolidayName(dateStr: string): string | null {
  if (!dateStr) return null;
  const { year, month, day } = parseDateStr(dateStr);
  const mmdd = `${pad2(month)}-${pad2(day)}`;

  if (TURKISH_FIXED_OFFICIAL_HOLIDAYS[mmdd]) {
    return TURKISH_FIXED_OFFICIAL_HOLIDAYS[mmdd];
  }

  const yearTable = TURKISH_RELIGIOUS_OFFICIAL_HOLIDAYS_BY_YEAR[year];
  if (yearTable) {
    return yearTable[dateStr] || null;
  }

  // Fallback for any year outside the precomputed table using Islamic Umm al-Qura calendar
  try {
    const dt = new Date(year, month - 1, day, 12, 0, 0);
    const parts = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', {
      month: 'numeric',
      day: 'numeric',
    }).formatToParts(dt);
    const iMonth = Number(parts.find((p) => p.type === 'month')?.value || 0);
    const iDay = Number(parts.find((p) => p.type === 'day')?.value || 0);
    if (iMonth === 10 && iDay >= 1 && iDay <= 3) {
      return `Ramazan Bayramı (${iDay}. Gün)`;
    }
    if (iMonth === 12 && iDay >= 10 && iDay <= 13) {
      return `Kurban Bayramı (${iDay - 9}. Gün)`;
    }
  } catch {
    // Ignore fallback errors
  }

  return null;
}

export function isTurkishOfficialHoliday(dateStr: string): boolean {
  return getTurkishOfficialHolidayName(dateStr) !== null;
}

export interface MonthOfficialHolidayInfo {
  date: string; // YYYY-MM-DD
  day: number; // 1..31
  name: string; // e.g., '1 Ocak Yılbaşı'
  weekdayName: string; // e.g., 'Cuma'
  shortDateLabel: string; // e.g., '1 Ocak'
  isSunday: boolean;
  isDualWorkerScheduleDay: boolean; // Salı(2), Çarşamba(3), Cuma(5), Cumartesi(6)
}

export function getTurkishOfficialHolidaysInMonth(
  year: number,
  month: number
): MonthOfficialHolidayInfo[] {
  const dates = getAllMonthDates(year, month);
  const result: MonthOfficialHolidayInfo[] = [];
  for (const dStr of dates) {
    const name = getTurkishOfficialHolidayName(dStr);
    if (!name) continue;
    const { year: y, month: m, day: d } = parseDateStr(dStr);
    const dow = new Date(y, m - 1, d, 12, 0, 0).getDay();
    result.push({
      date: dStr,
      day: d,
      name,
      weekdayName: TURKISH_DAYS_LONG[dow],
      shortDateLabel: `${d} ${TURKISH_MONTHS[m - 1]}`,
      isSunday: dow === 0,
      isDualWorkerScheduleDay: dow === 2 || dow === 3 || dow === 5 || dow === 6,
    });
  }
  return result;
}

export function isWorkerDriverAllowedOnHoliday(
  dateStr: string,
  settings?: Pick<MonthlySettings, 'workerDriverAllowedHolidays'>
): boolean {
  if (!dateStr || !Array.isArray(settings?.workerDriverAllowedHolidays)) return false;
  return settings.workerDriverAllowedHolidays.includes(dateStr);
}

/**
 * Returns true if the "İşçi Sürücü" works on `dateStr` (YYYY-MM-DD):
 * Works 8 hours (09:00–17:00) on every day EXCEPT Sundays (dow === 0) and
 * Turkish official holidays (unless explicitly allowed via `settings.workerDriverAllowedHolidays`).
 */
export function isWorkerDriverWorkday(
  dateStr: string,
  settings?: Pick<MonthlySettings, 'workerDriverAllowedHolidays'>
): boolean {
  if (!dateStr) return false;
  const { year, month, day } = parseDateStr(dateStr);
  const dt = new Date(year, month - 1, day, 12, 0, 0);
  const dow = dt.getDay(); // 0 = Pazar
  if (dow === 0) return false;
  if (isTurkishOfficialHoliday(dateStr)) {
    return isWorkerDriverAllowedOnHoliday(dateStr, settings);
  }
  return true;
}

export function getWorkerDriverMonthStats(
  year: number,
  month: number,
  settings?: Pick<MonthlySettings, 'workerDriverAllowedHolidays'>
): {
  totalDays: number;
  workdayCount: number;
  offDayCount: number;
  sundayCount: number;
  holidayOffCount: number;
  holidayWorkCount: number;
  totalHours: number;
} {
  const dates = getAllMonthDates(year, month);
  let workdayCount = 0;
  let sundayCount = 0;
  let holidayOffCount = 0;
  let holidayWorkCount = 0;
  for (const dStr of dates) {
    const { year: y, month: m, day: d } = parseDateStr(dStr);
    const dow = new Date(y, m - 1, d, 12, 0, 0).getDay();
    if (dow === 0) {
      sundayCount++;
    } else if (isTurkishOfficialHoliday(dStr)) {
      if (isWorkerDriverAllowedOnHoliday(dStr, settings)) {
        workdayCount++;
        holidayWorkCount++;
      } else {
        holidayOffCount++;
      }
    } else {
      workdayCount++;
    }
  }
  return {
    totalDays: dates.length,
    workdayCount,
    offDayCount: dates.length - workdayCount,
    sundayCount,
    holidayOffCount,
    holidayWorkCount,
    totalHours: workdayCount * 8,
  };
}

/**
 * Returns true if the dual 12h "İşçi Sürücü" mode works on `dateStr` (YYYY-MM-DD):
 * Strictly Tuesday (2), Wednesday (3), Friday (5), and Saturday (6), excluding Turkish official
 * holidays unless explicitly allowed via `settings.workerDriverAllowedHolidays`.
 * Sunday (0), Monday (1), Thursday (4), and disallowed holidays are covered by regular SRC drivers (24h).
 */
export function isDualWorkerDriverWorkday(
  dateStr: string,
  settings?: Pick<MonthlySettings, 'workerDriverAllowedHolidays'>
): boolean {
  if (!dateStr) return false;
  const { year, month, day } = parseDateStr(dateStr);
  const dow = new Date(year, month - 1, day, 12, 0, 0).getDay(); // 0=Paz, 1=Pzt, 2=Sal, 3=Çar, 4=Per, 5=Cum, 6=Cmt
  if (dow !== 2 && dow !== 3 && dow !== 5 && dow !== 6) return false;
  if (isTurkishOfficialHoliday(dateStr) && !isWorkerDriverAllowedOnHoliday(dateStr, settings)) {
    return false;
  }
  return true;
}

/**
 * Returns the exact Day 12h (09:00–21:00) and Night 12h (21:00–09:00) worker driver IDs
 * for `dateStr` in `DUAL_12H_MON_TUE_THU_FRI` mode:
 * - On Tuesday & Wednesday: `firstDayShift` works Day 12, the other works Night 12.
 * - On Friday & Saturday: roles swap so nobody ever works the same shift block or 24h continuously.
 * - On Sunday, Monday, Thursday, and disallowed official holidays: returns null.
 */
export function getDualWorkerDriverShiftPair(
  dateStr: string,
  settings?: Pick<MonthlySettings, 'workerDriverFirstDayShift' | 'workerDriverAllowedHolidays'>
): { day12PersonId: string; night12PersonId: string } | null {
  if (!dateStr) return null;
  if (isTurkishOfficialHoliday(dateStr) && !isWorkerDriverAllowedOnHoliday(dateStr, settings)) {
    return null;
  }
  const { year, month, day } = parseDateStr(dateStr);
  const dow = new Date(year, month - 1, day, 12, 0, 0).getDay();
  const firstIsWorker1 = settings?.workerDriverFirstDayShift !== 2;
  const firstId = firstIsWorker1 ? WORKER_DRIVER_ID : WORKER_DRIVER_2_ID;
  const secondId = firstIsWorker1 ? WORKER_DRIVER_2_ID : WORKER_DRIVER_ID;

  if (dow === 2 || dow === 3) {
    // Salı & Çarşamba
    return { day12PersonId: firstId, night12PersonId: secondId };
  }
  if (dow === 5 || dow === 6) {
    // Cuma & Cumartesi (ters vardiya)
    return { day12PersonId: secondId, night12PersonId: firstId };
  }
  return null;
}

export function getDualWorkerDriverMonthStats(
  year: number,
  month: number,
  settings?: Pick<MonthlySettings, 'workerDriverFirstDayShift' | 'workerDriverAllowedHolidays'>
): {
  totalDays: number;
  workdayCount: number;
  regularSrcDayCount: number;
  holidayOffCount: number;
  holidayWorkCount: number;
  monTueCount: number;
  thuFriCount: number;
  worker1Day12Count: number;
  worker1Night12Count: number;
  worker1TotalHours: number;
  worker2Day12Count: number;
  worker2Night12Count: number;
  worker2TotalHours: number;
  totalHours: number;
} {
  const dates = getAllMonthDates(year, month);
  let workdayCount = 0;
  let holidayOffCount = 0;
  let holidayWorkCount = 0;
  let monTueCount = 0;
  let thuFriCount = 0;
  let worker1Day12Count = 0;
  let worker1Night12Count = 0;
  let worker2Day12Count = 0;
  let worker2Night12Count = 0;

  for (const dStr of dates) {
    const { year: y, month: m, day: d } = parseDateStr(dStr);
    const dow = new Date(y, m - 1, d, 12, 0, 0).getDay();
    const isScheduleDay = dow === 2 || dow === 3 || dow === 5 || dow === 6;
    const isHoliday = isTurkishOfficialHoliday(dStr);

    if (isScheduleDay && isHoliday) {
      if (isWorkerDriverAllowedOnHoliday(dStr, settings)) {
        holidayWorkCount++;
      } else {
        holidayOffCount++;
      }
    }

    const pair = getDualWorkerDriverShiftPair(dStr, settings);
    if (!pair) continue;
    workdayCount++;
    if (dow === 2 || dow === 3) monTueCount++;
    else thuFriCount++;

    if (pair.day12PersonId === WORKER_DRIVER_ID) worker1Day12Count++;
    else worker2Day12Count++;

    if (pair.night12PersonId === WORKER_DRIVER_ID) worker1Night12Count++;
    else worker2Night12Count++;
  }

  const worker1TotalHours = (worker1Day12Count + worker1Night12Count) * 12;
  const worker2TotalHours = (worker2Day12Count + worker2Night12Count) * 12;

  return {
    totalDays: dates.length,
    workdayCount,
    regularSrcDayCount: dates.length - workdayCount,
    holidayOffCount,
    holidayWorkCount,
    monTueCount,
    thuFriCount,
    worker1Day12Count,
    worker1Night12Count,
    worker1TotalHours,
    worker2Day12Count,
    worker2Night12Count,
    worker2TotalHours,
    totalHours: worker1TotalHours + worker2TotalHours,
  };
}

/**
 * Evaluates a single annual leave date (`YYYY-MM-DD`):
 * - Weekend (Saturday–Sunday) -> NOT a workday, deducts 0 hours (`hoursDeducted: 0`)
 * - Weekday (Monday–Friday) that is a Turkish official holiday -> deducts 0 hours (`hoursDeducted: 0`)
 * - Weekday (Monday–Friday) AND not a Turkish official holiday -> deducts 8 hours (`hoursDeducted: 8`)
 */
export function evaluateLeaveDayDeduction(dateStr: string): {
  date: string;
  deductible: boolean;
   isWeekend: boolean;
  hoursDeducted: 0 | 8;
  reason: string;
  holidayName: string | null;
} {
  const { year, month, day } = parseDateStr(dateStr);
  const dt = new Date(year, month - 1, day, 12, 0, 0);
  const dow = dt.getDay(); // 0 = Pazar, 6 = Cumartesi
  const isWeekend = dow === 0 || dow === 6;
  const holidayName = getTurkishOfficialHolidayName(dateStr);

  if (isWeekend) {
    return {
      date: dateStr,
      deductible: false,
      isWeekend: true,
      hoursDeducted: 0,
      reason: 'Cumartesi/Pazar İş Günü Değil (0 saat)',
      holidayName,
    };
  }

  if (holidayName) {
    return {
      date: dateStr,
      deductible: false,
      isWeekend: false,
      hoursDeducted: 0,
      reason: `Resmi Tatil — ${holidayName} (0 saat)`,
      holidayName,
    };
  }

  return {
    date: dateStr,
    deductible: true,
    isWeekend: false,
    hoursDeducted: 8,
    reason: 'Hafta İçi İş Günü (-8 saat)',
    holidayName: null,
  };
}

/**
 * Single source of truth for calculating a person's monthly annual leave hour deduction
 * across Both StepLeavesAndTrainings and StepScheduleResult / RuleEngine / Scheduler:
 * - Saturday & Sunday: 0 hours deducted (not workdays)
 * - Weekday Turkish Official Holidays: 0 hours deducted
 * - Monday–Friday non-holiday workdays: 8 hours deducted per day
 */
export function computePersonMonthlyLeaveDeduction(
  personId: string,
  leaves: Leave[],
  year: number,
  month: number,
  requiredHours: number,
  customTargetHours?: number | null
): {
  leaveDeductedHours: number;
  effectiveRequiredHours: number;
  deductibleWeekdayCount: number;
  weekendLeaveDayCount: number;
  holidayLeaveDayCount: number;
  totalLeaveDaysInMonth: number;
} {
  const monthDates = getAllMonthDates(year, month);
  let leaveDeductedHours = 0;
  let deductibleWeekdayCount = 0;
  let weekendLeaveDayCount = 0;
  let holidayLeaveDayCount = 0;
  let totalLeaveDaysInMonth = 0;

  for (const dStr of monthDates) {
    const onLeave = leaves.some(
      (lv) => lv.personId === personId && dStr >= lv.startDate && dStr < lv.returnDate
    );
    if (!onLeave) continue;

    totalLeaveDaysInMonth++;
    const ev = evaluateLeaveDayDeduction(dStr);
    if (ev.isWeekend) {
      weekendLeaveDayCount++;
      // Saturday & Sunday deduct 0 hours
    } else if (ev.holidayName) {
      holidayLeaveDayCount++;
      // Official holiday deducts 0 hours
    } else if (ev.deductible) {
      deductibleWeekdayCount++;
      leaveDeductedHours += 8;
    }
  }

  const hasExplicitReducedTarget =
    typeof customTargetHours === 'number' &&
    customTargetHours > 0 &&
    customTargetHours < requiredHours;
  const baseRequired =
    typeof customTargetHours === 'number' && customTargetHours > 0
      ? customTargetHours
      : requiredHours;
  const effectiveRequiredHours = hasExplicitReducedTarget
    ? customTargetHours
    : Math.max(0, baseRequired - leaveDeductedHours);
  return {
    leaveDeductedHours,
    effectiveRequiredHours,
    deductibleWeekdayCount,
    weekendLeaveDayCount,
    holidayLeaveDayCount,
    totalLeaveDaysInMonth,
  };
}

