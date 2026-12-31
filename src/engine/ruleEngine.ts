import {
  AssignmentSegment,
  canTitleBeES,
  computePersonMonthlyLeaveDeduction,
  ConflictPair,
  ConflictPairMaxCount,
  ConflictPairMode,
  DailyAssignment,
  doesShiftOverlapDontWant,
  doIntraDayShiftsOverlap,
  formatDateTR,
  formatDontWantCompactSlot,
  formatFixedShiftLabel,
  formatPersonDutySummary,
  getAllMonthDates,
  getDaysInMonth,
  getDualWorkerDriverMonthStats,
  getDualWorkerDriverShiftPair,
  getWorkerDriverDisplayName,
  getWorkerDriverDisplayNameById,
  getWorkerDriverMonthStats,
  isClassicWorkerDriverMode,
  isDualWorkerDriverMode,
  isDualWorkerDriverWorkday,
  isFullDayDontWant,
  isWorkerDriverCompleteTo24Enabled,
  isWorkerDriverId,
  isWorkerDriverWorkday,
  makeDateStr,
  parseDateStr,
  Person,
  PersonMonthlySummary,
  StationWorkspaceData,
  ValidationIssue,
  WORKER_DRIVER_ID,
  WorkModel,
} from '../types/models';

export interface ShiftInterval {
  personId: string;
  date: string;
  dayIndex: number; // 1..daysInMonth for current month, <= 0 for previous month
  role: 'ES' | 'YSP' | 'SRC' | 'PREV';
  hours: 24 | 16 | 12 | 8;
  startTime: string;
  endTime: string;
  startHour: number; // continuous hour relative to Day 1 09:00 = 0
  endHour: number;
  isSupport: boolean;
}

/**
 * Returns required minimum rest hours after a shift of given duration (Section 7):
 * - 24h work -> min 24h rest
 * - 16h work -> min 24h rest
 * - 12h work -> min 12h rest
 * - 8h work  -> min 16h rest
 */
export function getRequiredRestHours(workHours: 24 | 16 | 12 | 8): number {
  switch (workHours) {
    case 24:
      return 24;
    case 16:
      return 24;
    case 12:
      return 12;
    case 8:
      return 16;
    default:
      return 24;
  }
}

/**
 * Converts a date (YYYY-MM-DD) into a 1-based dayIndex relative to the selected (year, month).
 * E.g. if selected month is October 2026 (2026-10):
 * - 2026-10-01 -> 1
 * - 2026-10-31 -> 31
 * - 2026-09-30 -> 0
 * - 2026-09-29 -> -1
 */
export function getDayIndexRelative(dateStr: string, year: number, month: number): number {
  const target = parseDateStr(dateStr);
  const utcTarget = Date.UTC(target.year, target.month - 1, target.day);
  const utcMonthStart = Date.UTC(year, month - 1, 1);
  const diffDays = Math.round((utcTarget - utcMonthStart) / (1000 * 60 * 60 * 24));
  return diffDays + 1;
}

export function computeShiftStartEndHours(
  dayIndex: number,
  hours: 24 | 16 | 12 | 8,
  startTime?: string
): { startHour: number; endHour: number; normalizedStartTime: string; normalizedEndTime: string } {
  const base = (dayIndex - 1) * 24; // Day 1 09:00 = 0
  if (hours === 24) {
    return {
      startHour: base,
      endHour: base + 24,
      normalizedStartTime: '09:00',
      normalizedEndTime: '09:00',
    };
  }
  if (hours === 16) {
    return {
      startHour: base + 8, // 17:00
      endHour: base + 24,  // 09:00 next day
      normalizedStartTime: '17:00',
      normalizedEndTime: '09:00',
    };
  }
  if (hours === 8) {
    return {
      startHour: base,     // 09:00
      endHour: base + 8,   // 17:00
      normalizedStartTime: '09:00',
      normalizedEndTime: '17:00',
    };
  }
  // hours === 12
  if (startTime === '21:00' || startTime === '20:00') {
    return {
      startHour: base + 12, // 21:00 (night 12h)
      endHour: base + 24,   // 09:00 next day
      normalizedStartTime: '21:00',
      normalizedEndTime: '09:00',
    };
  }
  return {
    startHour: base,      // 09:00 (day 12h)
    endHour: base + 12,   // 21:00
    normalizedStartTime: '09:00',
    normalizedEndTime: '21:00',
  };
}

/**
 * Returns true if a shift starting on `dayIndex` extends past midnight (00:00) into the next day.
 * Since day 1 09:00 = 0, midnight (00:00 ending day 1) is hour 15.
 * - 24h (09:00–09:00): endHour 24 > 15 -> true (forbidden before leave/training)
 * - 16h night (17:00–09:00): endHour 24 > 15 -> true (forbidden before leave/training)
 * - 12h night (21:00–09:00): endHour 24 > 15 -> true (forbidden before leave/training)
 * - 12h day (09:00–21:00): endHour 12 <= 15 -> false (allowed before leave/training)
 * - 8h day (09:00–17:00): endHour 8 <= 15 -> false (allowed before leave/training)
 */
export function doesShiftCrossMidnight(
  hours: 24 | 16 | 12 | 8,
  startTime?: string
): boolean {
  const { endHour } = computeShiftStartEndHours(1, hours, startTime);
  return endHour > 15;
}

/**
 * Central Function 1: calculateShiftDuration
 * Computes the real duration (in hours) of a shift from its interval or start/end time specification.
 */
export function calculateShiftDuration(shift: {
  hours?: 24 | 16 | 12 | 8;
  startHour?: number;
  endHour?: number;
  startTime?: string;
  endTime?: string;
}): number {
  if (typeof shift.startHour === 'number' && typeof shift.endHour === 'number') {
    return Math.max(0, shift.endHour - shift.startHour);
  }
  if (typeof shift.hours === 'number') {
    return shift.hours;
  }
  if (shift.startTime && shift.endTime) {
    const [sh] = shift.startTime.split(':').map(Number);
    const [eh] = shift.endTime.split(':').map(Number);
    if (!Number.isNaN(sh) && !Number.isNaN(eh)) {
      const diff = eh - sh;
      return diff <= 0 ? diff + 24 : diff;
    }
  }
  return 24;
}

/**
 * Central Function 2: calculateRestPeriod
 * Computes the exact continuous rest time in hours between the end of `prevShift` and start of `nextShift`.
 */
export function calculateRestPeriod(
  prevShift: { endHour: number },
  nextShift: { startHour: number }
): number {
  return nextShift.startHour - prevShift.endHour;
}

/**
 * Central Function 3: checkShiftConflict
 * Checks whether two shifts for the same person overlap in real continuous time.
 * Note: Two different personnel working Day 12h and Night 12h on the same calendar date do NOT conflict.
 */
export function checkShiftConflict(
  shiftA: { startHour: number; endHour: number; personId?: string },
  shiftB: { startHour: number; endHour: number; personId?: string }
): boolean {
  if (shiftA.personId && shiftB.personId && shiftA.personId !== shiftB.personId) {
    return false;
  }
  return shiftA.startHour < shiftB.endHour && shiftB.startHour < shiftA.endHour;
}

/**
 * Central Function 4: checkRestViolation
 * Evaluates whether the real rest period between two shifts violates minimum rest requirements:
 * - After 24h shift -> 24h rest
 * - After 16h shift -> 24h rest
 * - After 12h shift (Day or Night) -> 12h rest
 *   (e.g., Day 12h [09:00–21:00] on Day D has 12h rest [21:00–09:00] and CAN work at 09:00 on Day D+1!)
 * - After 8h shift -> 16h rest
 */
export function checkRestViolation(
  prevShift: { hours: 24 | 16 | 12 | 8; endHour: number },
  nextShift: { startHour: number }
): {
  violated: boolean;
  requiredRestHours: number;
  actualRestHours: number;
} {
  const requiredRestHours = getRequiredRestHours(prevShift.hours);
  const actualRestHours = calculateRestPeriod(prevShift, nextShift);
  return {
    violated: actualRestHours < requiredRestHours,
    requiredRestHours,
    actualRestHours,
  };
}

/**
 * Central Function 5: calculateEveryOtherDay
 * Real-time & duration-aware "Günaşırı" calculation:
 * - Does NOT naively compare calendar dates alone.
 * - Evaluates consecutive shift intervals `(prev, curr)` in chronological order:
 *   1. `prev` must be a long shift ending at 09:00 (`prev.hours >= 16`, i.e., 16h or 24h).
 *      A 12h night shift on Oct 20 followed by a 24h shift on Oct 22 has 24h rest after a 12h shift and is NOT günaşırı.
 *   2. `curr` must be a 24h shift (`curr.hours === 24`, starting at 09:00 on `prev.dayIndex + 2`).
 *      - If `prev` is 24h on Day 10 and `curr` is 16h (17:00–09:00) on Day 12, the rest is 32 hours and it is NOT günaşırı ("24 saatten 1 gün sonra 16 tutulursa günaşırı değildir").
 *      - If `prev` is 16h on Day 12 and `curr` is 24h (09:00–09:00) on Day 14, the rest is 24 hours and it IS günaşırı ("24 saatten 1 gün önce 16 tutulduysa günaşırıdır").
 *   3. The real rest between `prev.endHour` and `curr.startHour` is 24 hours (`curr.dayIndex === prev.dayIndex + 2`) with no shift in between.
 */
export function isEveryOtherDayPair(prev: ShiftInterval, curr: ShiftInterval): boolean {
  if (curr.dayIndex < 1) return false;
  if (prev.hours < 16 || curr.hours !== 24) return false;
  const restHours = calculateRestPeriod(prev, curr);
  return curr.dayIndex === prev.dayIndex + 2 && restHours === 24;
}

/**
 * Merges contiguous same-day shift segments held by the same person (e.g., 09:00–17:00 8h YSP
 * immediately followed by 17:00–09:00 16h SRC = 1 contiguous 24h shift 09:00–09:00).
 * Used by rest validation, günaşırı calculation, and monthly shift counting.
 */
export function mergeContiguousSameDayIntervals(intervals: ShiftInterval[]): ShiftInterval[] {
  const sorted = [...intervals].sort((a, b) => a.startHour - b.startHour);
  const merged: ShiftInterval[] = [];
  for (const curr of sorted) {
    const prev = merged[merged.length - 1];
    if (
      prev &&
      prev.personId === curr.personId &&
      prev.dayIndex === curr.dayIndex &&
      prev.endHour === curr.startHour &&
      prev.hours + curr.hours === 24
    ) {
      merged[merged.length - 1] = {
        ...prev,
        role: curr.role === 'SRC' ? 'SRC' : prev.role,
        hours: 24,
        endTime: curr.endTime,
        endHour: curr.endHour,
        isSupport: prev.isSupport && curr.isSupport,
      };
    } else {
      merged.push({ ...curr });
    }
  }
  return merged;
}

export function calculateEveryOtherDay(intervals: ShiftInterval[]): {
  count: number;
  pairs: Array<{ first: ShiftInterval; second: ShiftInterval; restHours: number }>;
  hasConsecutiveEveryOther: boolean;
  consecutiveDates: string[];
} {
  const sorted = mergeContiguousSameDayIntervals(intervals);
  const pairs: Array<{ first: ShiftInterval; second: ShiftInterval; restHours: number }> = [];
  const consecutiveDates: string[] = [];

  for (let i = 0; i < sorted.length - 1; i++) {
    const prev = sorted[i];
    const curr = sorted[i + 1];
    if (isEveryOtherDayPair(prev, curr)) {
      pairs.push({
        first: prev,
        second: curr,
        restHours: calculateRestPeriod(prev, curr),
      });
    }
  }

  // Check if two günaşırı pairs are immediately consecutive (e.g., D -> D+2 -> D+4 with >=16h shifts)
  for (let i = 0; i < pairs.length - 1; i++) {
    const p1 = pairs[i];
    const p2 = pairs[i + 1];
    if (p1.second.dayIndex === p2.first.dayIndex && p1.second.startHour === p2.first.startHour) {
      consecutiveDates.push(p2.second.date);
    }
  }

  return {
    count: pairs.length,
    pairs,
    hasConsecutiveEveryOther: consecutiveDates.length > 0,
    consecutiveDates,
  };
}

/**
 * Central Function 6: calculateMonthlyHours
 * Computes total assigned monthly hours for a person across all roles (ES, YSP, SRC).
 */
export function calculateMonthlyHours(
  personId: string,
  assignments: DailyAssignment[]
): number {
  let total = 0;
  for (const day of assignments) {
    for (const seg of day.es) {
      if (seg.personId === personId) total += calculateShiftDuration(seg);
    }
    for (const seg of day.ysp) {
      if (seg.personId === personId) total += calculateShiftDuration(seg);
    }
    for (const seg of day.src) {
      if (seg.personId === personId) total += calculateShiftDuration(seg);
    }
  }
  return total;
}

/**
 * Central Function 7: calculateOvertime
 * Computes normal hours, overtime hours, and missing hours relative to a person's monthly target hours.
 */
export function calculateOvertime(
  totalHours: number,
  targetHours: number
): {
  targetHours: number;
  normalHours: number;
  overtimeHours: number;
  missingHours: number;
} {
  const cleanTarget = Math.max(0, targetHours);
  return {
    targetHours: cleanTarget,
    normalHours: cleanTarget,
    overtimeHours: Math.max(0, totalHours - cleanTarget),
    missingHours: Math.max(0, cleanTarget - totalHours),
  };
}

/**
 * Checks if a person is on annual leave on a given YYYY-MM-DD date.
 * Leave rule (Section 10): startDate <= date < returnDate is leave; returnDate is working day.
 */
export function isPersonOnLeave(personId: string, dateStr: string, data: StationWorkspaceData): boolean {
  return data.leaves.some(
    (lv) => lv.personId === personId && dateStr >= lv.startDate && dateStr < lv.returnDate
  );
}

/**
 * Checks if `dateStr` is the day immediately before a person's annual leave starts (`startDate - 1`).
 * Rule: On the day before annual leave, a person CAN work daytime shifts ending by 00:00 (e.g. 12h day 09:00–21:00, 8h day 09:00–17:00),
 * but CANNOT work shifts extending past 00:00 (24h, 16h night, 12h night).
 * (The old 3-day pre-leave empty buffer rule has been removed.)
 */
export function isDayBeforeLeaveStart(
  personId: string,
  dateStr: string,
  data: StationWorkspaceData
): { isBeforeLeave: boolean; leaveStartDate?: string } {
  const { year, month } = data.settings;
  const dIdx = getDayIndexRelative(dateStr, year, month);
  for (const lv of data.leaves) {
    if (lv.personId !== personId) continue;
    const lvStartIdx = getDayIndexRelative(lv.startDate, year, month);
    if (dIdx === lvStartIdx - 1) {
      return { isBeforeLeave: true, leaveStartDate: lv.startDate };
    }
  }
  return { isBeforeLeave: false };
}

export function getPersonLeaveMandatoryDutyInfo(
  personId: string,
  dateStr: string,
  data: StationWorkspaceData
): {
  isMandatoryPreLeaveDuty: boolean;
  isMandatoryReturnDuty: boolean;
  leaveStartDate?: string;
  leaveReturnDate?: string;
} {
  const { year, month } = data.settings;
  const dIdx = getDayIndexRelative(dateStr, year, month);
  for (const lv of data.leaves) {
    if (lv.personId !== personId) continue;
    const lvReturnIdx = getDayIndexRelative(lv.returnDate, year, month);
    if (
      dIdx === lvReturnIdx &&
      !isPersonOnLeave(personId, dateStr, data) &&
      !isPersonInTraining(personId, dateStr, data)
    ) {
      return {
        isMandatoryPreLeaveDuty: false,
        isMandatoryReturnDuty: true,
        leaveStartDate: lv.startDate,
        leaveReturnDate: lv.returnDate,
      };
    }
  }
  return { isMandatoryPreLeaveDuty: false, isMandatoryReturnDuty: false };
}

/**
 * Checks if a person is in training on a given YYYY-MM-DD date.
 * Training rule (Section 11): startDate <= date <= endDate (inclusive).
 */
export function isPersonInTraining(personId: string, dateStr: string, data: StationWorkspaceData): boolean {
  return data.trainings.some(
    (tr) => tr.personId === personId && dateStr >= tr.startDate && dateStr <= tr.endDate
  );
}

/**
 * Checks if `dateStr` is the day immediately before a person's training starts (`startDate - 1`).
 * Rule: On the day before training, a person CAN work daytime shifts ending by 00:00 (e.g. 12h day 09:00–21:00, 8h day 09:00–17:00),
 * but CANNOT work shifts extending past 00:00 (24h, 16h night, 12h night).
 */
export function isDayBeforeTrainingStart(
  personId: string,
  dateStr: string,
  data: StationWorkspaceData
): boolean {
  const { year, month } = data.settings;
  const dIdx = getDayIndexRelative(dateStr, year, month);
  return data.trainings.some((tr) => {
    if (tr.personId !== personId) return false;
    const trStartIdx = getDayIndexRelative(tr.startDate, year, month);
    return dIdx === trStartIdx - 1;
  });
}

/**
 * Builds chronological shift intervals for a person across previousMonth + currentMonth assignments.
 */
export function getPersonShiftIntervals(
  personId: string,
  assignments: DailyAssignment[],
  data: StationWorkspaceData
): ShiftInterval[] {
  const { year, month } = data.settings;
  const intervals: ShiftInterval[] = [];

  // Previous month duties
  for (const prev of data.previousDuties) {
    if (prev.personId !== personId) continue;
    const dayIndex = getDayIndexRelative(prev.date, year, month);
    const { startHour, endHour, normalizedStartTime, normalizedEndTime } = computeShiftStartEndHours(
      dayIndex,
      prev.hours,
      prev.startTime
    );
    intervals.push({
      personId,
      date: prev.date,
      dayIndex,
      role: 'PREV',
      hours: prev.hours,
      startTime: normalizedStartTime,
      endTime: normalizedEndTime,
      startHour,
      endHour,
      isSupport: false,
    });
  }

  // Current month assignments
  for (const day of assignments) {
    const dayIndex = getDayIndexRelative(day.date, year, month);
    const allSegs: AssignmentSegment[] = [...day.es, ...day.ysp, ...day.src];
    for (const seg of allSegs) {
      if (seg.personId !== personId) continue;
      const { startHour, endHour, normalizedStartTime, normalizedEndTime } = computeShiftStartEndHours(
        dayIndex,
        seg.hours,
        seg.startTime
      );
      intervals.push({
        personId,
        date: day.date,
        dayIndex,
        role: seg.role,
        hours: seg.hours,
        startTime: normalizedStartTime,
        endTime: normalizedEndTime,
        startHour,
        endHour,
        isSupport: seg.isSupport,
      });
    }
  }

  intervals.sort((a, b) => a.startHour - b.startHour);
  return intervals;
}

/**
 * Returns true if `seg` is an 8-hour daytime YSP or E.S. segment (09:00–17:00) assigned to an SRC driver
 * specifically to complete their own same-day 16-hour SRC night shift (17:00–09:00) into a continuous 24h shift
 * on an "İşçi Sürücü" workday.
 * - `YSP` 8h completion is allowed for any SRC driver.
 * - `ES` 8h completion is allowed ONLY when the driver has an E.S.-eligible title (`AABT` or `ATT_4_MODUL`).
 */
export function isDriver24hCompletionSegment(
  seg: AssignmentSegment,
  day: DailyAssignment,
  data: StationWorkspaceData
): boolean {
  if (!isClassicWorkerDriverMode(data.settings)) return false;
  if ((seg.role !== 'YSP' && seg.role !== 'ES') || seg.hours !== 8 || seg.startTime !== '09:00') {
    return false;
  }
  if (!isWorkerDriverWorkday(day.date, data.settings)) return false;
  if (seg.role === 'ES') {
    const p = data.personnel.find((x) => x.id === seg.personId);
    if (!p || !canTitleBeES(p.title)) return false;
  }
  const hasWorkerDriver = day.src.some((s) => isWorkerDriverId(s.personId) && s.hours === 8);
  const samePersonHas16hSrc = day.src.some(
    (s) => s.personId === seg.personId && s.hours === 16 && s.startTime === '17:00'
  );
  return hasWorkerDriver && samePersonHas16hSrc;
}

/**
 * Returns true if `seg` matches a user-specified Fixed SRC (`data.fixedSRC`) or Fixed E.S./YSP (`data.workModels`)
 * assignment on `dateStr`. When a user explicitly fixes an 8-hour segment on a day, it is exempt from `SUPPORT_MIN_12H`.
 */
export function isUserFixedSegmentOnDate(
  seg: AssignmentSegment,
  dateStr: string,
  data: StationWorkspaceData
): boolean {
  if (seg.role === 'SRC') {
    const adaptWorker =
      isClassicWorkerDriverMode(data.settings) && isWorkerDriverWorkday(dateStr, data.settings);
    return data.fixedSRC.some((f) => {
      if (f.personId !== seg.personId || f.date !== dateStr) return false;
      const effHours = adaptWorker && f.hours === 24 ? 16 : f.hours;
      const effStart = adaptWorker && f.hours === 24 ? '17:00' : f.startTime;
      return seg.hours === effHours && (!effStart || seg.startTime === effStart);
    });
  }
  return data.workModels.some(
    (wm) =>
      wm.personId === seg.personId &&
      wm.date === dateStr &&
      wm.role === seg.role &&
      wm.hours === seg.hours &&
      (!wm.startTime || wm.startTime === seg.startTime)
  );
}

/**
 * 1. validateEligibility:
 * - Plain ATT (without 4-module certification) cannot be E.S. under any condition (AABT & ATT_4_MODUL can be E.S.)
 * - Role competency (canES, canYSP, canSRC)
 * - Support shifts from opposite pool must be >= 12 hours and have competency
 * - İşçi Sürücü (when enabled) works 09:00-17:00 (8h) SRC on non-Sunday, non-holiday workdays
 */
export function validateEligibility(
  assignments: DailyAssignment[],
  data: StationWorkspaceData
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const personMap = new Map<string, Person>(data.personnel.map((p) => [p.id, p]));
  const classicWorkerEnabled = isClassicWorkerDriverMode(data.settings);
  const dualWorkerEnabled = isDualWorkerDriverMode(data.settings);

  for (const day of assignments) {
    for (const seg of day.es) {
      const p = personMap.get(seg.personId);
      if (!p) {
        issues.push({
          ruleId: 'ELIGIBILITY_UNKNOWN_PERSON',
          severity: 'ERROR',
          date: day.date,
          role: 'ES',
          message: `${formatDateTR(day.date)} tarihinde E.S. görevine tanımsız personel atandı.`,
        });
        continue;
      }
      const isDriverCompletion = isDriver24hCompletionSegment(seg, day, data);
      const isUserFixed = isUserFixedSegmentOnDate(seg, day.date, data);
      if (!canTitleBeES(p.title)) {
        issues.push({
          ruleId: 'ATT_CANNOT_BE_ES',
          severity: 'ERROR',
          personId: p.id,
          person: p.name,
          date: day.date,
          role: 'ES',
          message: `${formatDateTR(day.date)} tarihinde ATT unvanlı ${p.name} E.S. olarak atanmış. ATT (4 modül eğitimsiz) personel hiçbir koşulda E.S. olamaz.`,
        });
      }
      if (!p.canES && !isDriverCompletion) {
        issues.push({
          ruleId: 'ELIGIBILITY_ES',
          severity: 'ERROR',
          personId: p.id,
          person: p.name,
          date: day.date,
          role: 'ES',
          message: `${formatDateTR(day.date)} tarihinde ${p.name} personeline E.S. görevi verildi ancak E.S. yetkinliği bulunmuyor.`,
        });
      }
      if (seg.isSupport && seg.hours < 12 && !isDriverCompletion && !isUserFixed) {
        issues.push({
          ruleId: 'SUPPORT_MIN_12H',
          severity: 'ERROR',
          personId: p.id,
          person: p.name,
          date: day.date,
          role: 'ES',
          message: `${formatDateTR(day.date)} tarihinde destek personeli ${p.name} için ${seg.hours} saat görev verildi. Destek personelinin çalışma süresi minimum 12 saat olmalıdır.`,
        });
      }
    }

    for (const seg of day.ysp) {
      const p = personMap.get(seg.personId);
      if (!p) continue;
      const isDriverCompletion = isDriver24hCompletionSegment(seg, day, data);
      const isUserFixed = isUserFixedSegmentOnDate(seg, day.date, data);
      if (!p.canYSP && !isDriverCompletion) {
        issues.push({
          ruleId: 'ELIGIBILITY_YSP',
          severity: 'ERROR',
          personId: p.id,
          person: p.name,
          date: day.date,
          role: 'YSP',
          message: `${formatDateTR(day.date)} tarihinde ${p.name} personeline YSP görevi verildi ancak YSP yetkinliği bulunmuyor.`,
        });
      }
      if (seg.isSupport && seg.hours < 12 && !isDriverCompletion && !isUserFixed) {
        issues.push({
          ruleId: 'SUPPORT_MIN_12H',
          severity: 'ERROR',
          personId: p.id,
          person: p.name,
          date: day.date,
          role: 'YSP',
          message: `${formatDateTR(day.date)} tarihinde SRC havuzundan destek veren ${p.name} için ${seg.hours} saat YSP görevi verildi. Destek süresi minimum 12 saat olmalıdır.`,
        });
      }
    }

    for (const seg of day.src) {
      if (isWorkerDriverId(seg.personId)) {
        const wName = getWorkerDriverDisplayNameById(seg.personId, data.settings);
        if (dualWorkerEnabled) {
          const pair = getDualWorkerDriverShiftPair(day.date, data.settings);
          const isValidSlot =
            Boolean(pair) &&
            seg.hours === 12 &&
            (seg.startTime === '09:00' || seg.startTime === '21:00');
          if (!isValidSlot) {
            const expectedText = !pair
              ? 'bu günde çalışamaz (Perşembe, Pazar, Pazartesi ve izin verilmeyen resmi tatiller kadrolu sürücülerindir)'
              : 'yalnızca 09:00–21:00 (Gündüz 12 saat) veya 21:00–09:00 (Gece 12 saat) çalışabilir';
            issues.push({
              ruleId: 'WORKER_DRIVER_SCHEDULE_RULE',
              severity: 'ERROR',
              personId: seg.personId,
              person: wName,
              date: day.date,
              role: 'SRC',
              message: `${formatDateTR(day.date)} tarihinde ${wName} ${expectedText}. İşçi sürücü kesintisiz 24 saat tutamaz.`,
            });
          }
        } else if (
          !classicWorkerEnabled ||
          seg.personId !== WORKER_DRIVER_ID ||
          !isWorkerDriverWorkday(day.date, data.settings) ||
          seg.hours !== 8 ||
          seg.startTime !== '09:00'
        ) {
          issues.push({
            ruleId: 'WORKER_DRIVER_SCHEDULE_RULE',
            severity: 'ERROR',
            personId: seg.personId,
            person: wName,
            date: day.date,
            role: 'SRC',
            message: `${formatDateTR(day.date)} tarihinde ${wName} yalnızca Pazar ve izin verilmeyen resmi tatiller hariç 09:00–17:00 (8 saat) çalışabilir.`,
          });
        }
        continue;
      }
      const p = personMap.get(seg.personId);
      if (!p) continue;
      const isUserFixed = isUserFixedSegmentOnDate(seg, day.date, data);
      if (!p.canSRC) {
        issues.push({
          ruleId: 'ELIGIBILITY_SRC',
          severity: 'ERROR',
          personId: p.id,
          person: p.name,
          date: day.date,
          role: 'SRC',
          message: `${formatDateTR(day.date)} tarihinde ${p.name} personeline SRC görevi verildi ancak SRC yetkinliği bulunmuyor.`,
        });
      }
      if (seg.isSupport && seg.hours < 12 && !isUserFixed) {
        issues.push({
          ruleId: 'SUPPORT_MIN_12H',
          severity: 'ERROR',
          personId: p.id,
          person: p.name,
          date: day.date,
          role: 'SRC',
          message: `${formatDateTR(day.date)} tarihinde E.S./YSP havuzundan destek veren ${p.name} için ${seg.hours} saat SRC görevi verildi. Destek süresi minimum 12 saat olmalıdır.`,
        });
      }
    }
  }

  return issues;
}

/**
 * 2. validateRoleAssignments:
 * - Every day of the month has 24h coverage for ES, YSP, and SRC
 * - Same person cannot work two roles in overlapping time intervals
 */
export function validateRoleAssignments(
  assignments: DailyAssignment[],
  data: StationWorkspaceData
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const { year, month } = data.settings;
  const daysCount = getDaysInMonth(year, month);
  const personMap = new Map<string, Person>(data.personnel.map((p) => [p.id, p]));

  if (assignments.length !== daysCount) {
    issues.push({
      ruleId: 'DAILY_COVERAGE_COUNT',
      severity: 'ERROR',
      message: `Seçilen ay ${daysCount} gün olmasına rağmen listede ${assignments.length} gün bulunuyor.`,
    });
  }

  const dayByIndex = new Map<number, DailyAssignment>(
    assignments.map((d) => [getDayIndexRelative(d.date, year, month), d])
  );

  for (const day of assignments) {
    const dayIndex = getDayIndexRelative(day.date, year, month);
    const checkRoleCoverage = (segs: AssignmentSegment[], roleName: 'ES' | 'YSP' | 'SRC') => {
      const totalHours = segs.reduce((acc, s) => acc + s.hours, 0);
      if (totalHours !== 24 || segs.length === 0) {
        issues.push({
          ruleId: `ROLE_COVERAGE_${roleName}`,
          severity: 'ERROR',
          date: day.date,
          role: roleName,
          message: `${formatDateTR(day.date)} tarihinde ${roleName} görevi 24 saati tamamlamıyor (Toplam: ${totalHours} saat).`,
        });
      }
    };

    checkRoleCoverage(day.es, 'ES');
    checkRoleCoverage(day.ysp, 'YSP');
    checkRoleCoverage(day.src, 'SRC');

    if (isClassicWorkerDriverMode(data.settings)) {
      const isWorkday = isWorkerDriverWorkday(day.date, data.settings);
      const hasWorkerSeg = day.src.some(
        (s) => s.personId === WORKER_DRIVER_ID && s.hours === 8 && s.startTime === '09:00'
      );
      if (isWorkday && !hasWorkerSeg) {
        issues.push({
          ruleId: 'WORKER_DRIVER_MISSING_WORKDAY',
          severity: 'ERROR',
          date: day.date,
          role: 'SRC',
          message: `${formatDateTR(day.date)} tarihinde ${getWorkerDriverDisplayName(data.settings)} 09:00–17:00 (8 saat) görevinde yer almalıdır.`,
        });
      }
    } else if (isDualWorkerDriverMode(data.settings)) {
      const pair = getDualWorkerDriverShiftPair(day.date, data.settings);
      if (pair) {
        const day12Seg = day.src.find(
          (s) => isWorkerDriverId(s.personId) && s.hours === 12 && s.startTime === '09:00'
        );
        const night12Seg = day.src.find(
          (s) => isWorkerDriverId(s.personId) && s.hours === 12 && s.startTime === '21:00'
        );
        if (!day12Seg) {
          issues.push({
            ruleId: 'WORKER_DRIVER_MISSING_WORKDAY',
            severity: 'ERROR',
            date: day.date,
            role: 'SRC',
            message: `${formatDateTR(day.date)} tarihinde 09:00–21:00 (Gündüz 12 saat) görevinde bir işçi sürücü yer almalıdır.`,
          });
        }
        if (!night12Seg) {
          issues.push({
            ruleId: 'WORKER_DRIVER_MISSING_WORKDAY',
            severity: 'ERROR',
            date: day.date,
            role: 'SRC',
            message: `${formatDateTR(day.date)} tarihinde 21:00–09:00 (Gece 12 saat) görevinde bir işçi sürücü yer almalıdır.`,
          });
        }
        if (day12Seg && night12Seg && day12Seg.personId === night12Seg.personId) {
          const wName = getWorkerDriverDisplayNameById(day12Seg.personId, data.settings);
          issues.push({
            ruleId: 'WORKER_DRIVER_CONTINUOUS_24H',
            severity: 'ERROR',
            personId: day12Seg.personId,
            person: wName,
            date: day.date,
            role: 'SRC',
            message: `${formatDateTR(day.date)} tarihinde ${wName} aynı gün hem Gündüz 12 hem Gece 12 (kesintisiz 24 saat) çalışamaz.`,
          });
        }
        if (day12Seg) {
          const prevDay = dayByIndex.get(dayIndex - 1);
          const workedPrevNight12 = prevDay?.src.some(
            (s) =>
              s.personId === day12Seg.personId &&
              s.hours === 12 &&
              s.startTime === '21:00'
          );
          if (workedPrevNight12 && prevDay) {
            const wName = getWorkerDriverDisplayNameById(day12Seg.personId, data.settings);
            issues.push({
              ruleId: 'WORKER_DRIVER_CONTINUOUS_24H',
              severity: 'ERROR',
              personId: day12Seg.personId,
              person: wName,
              date: day.date,
              role: 'SRC',
              message: `${wName}: ${formatDateTR(prevDay.date)} Gece 12 (21:00–09:00) nöbetinin ardından ${formatDateTR(day.date)} Gündüz 12 (09:00–21:00) çalışamaz (kesintisiz 24 saat yasaktır).`,
            });
          }
        }
      }
    }

    // Check overlapping intervals for same person on the same day across roles
    const allSegs = [...day.es, ...day.ysp, ...day.src];
    const intervals = allSegs.map((s) => ({
      seg: s,
      ...computeShiftStartEndHours(dayIndex, s.hours, s.startTime),
    }));

    for (let i = 0; i < intervals.length; i++) {
      for (let j = i + 1; j < intervals.length; j++) {
        const a = intervals[i];
        const b = intervals[j];
        if (
          checkShiftConflict(
            { startHour: a.startHour, endHour: a.endHour, personId: a.seg.personId },
            { startHour: b.startHour, endHour: b.endHour, personId: b.seg.personId }
          )
        ) {
          const pName = isWorkerDriverId(a.seg.personId)
            ? getWorkerDriverDisplayNameById(a.seg.personId, data.settings)
            : personMap.get(a.seg.personId)?.name || a.seg.personId;
          issues.push({
            ruleId: 'SAME_TIME_DUAL_ROLE',
            severity: 'ERROR',
            personId: a.seg.personId,
            person: pName,
            date: day.date,
            message: `${formatDateTR(day.date)} tarihinde ${pName} aynı zaman diliminde birden fazla görevde (${a.seg.role} ve ${b.seg.role}) yer alıyor.`,
          });
        }
      }
    }
  }

  return issues;
}

/**
 * 3. validateRest (Section 7):
 * Real-time shift interval rest check:
 * - 24h work -> min 24h rest
 * - 16h work -> min 24h rest
 * - 12h work (Day or Night) -> min 12h rest
 * - 8h work  -> min 16h rest
 */
export function validateRest(
  assignments: DailyAssignment[],
  data: StationWorkspaceData
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  for (const person of data.personnel) {
    const intervals = mergeContiguousSameDayIntervals(
      getPersonShiftIntervals(person.id, assignments, data)
    );
    for (let i = 0; i < intervals.length - 1; i++) {
      const prev = intervals[i];
      const next = intervals[i + 1];
      const restCheck = checkRestViolation(prev, next);
      if (restCheck.violated) {
        issues.push({
          ruleId: `REST_${prev.hours}H`,
          severity: 'ERROR',
          personId: person.id,
          person: person.name,
          date: next.date,
          message: `${formatDateTR(next.date)} tarihinde ${person.name}'ya nöbet verilemiyor. ${formatDateTR(prev.date)} tarihindeki ${prev.hours} saatlik (${prev.startTime}–${prev.endTime}) nöbet nedeniyle gerekli minimum ${restCheck.requiredRestHours} saatlik dinlenme süresi tamamlanmıyor (Mevcut dinlenme: ${Math.max(0, restCheck.actualRestHours)} saat).`,
        });
      }
    }
  }

  return issues;
}

/**
 * 4. validateEveryOther & validateMaxEveryOther (Section 8):
 * Real-time & duration-aware günaşırı validation:
 * - Uses `calculateEveryOtherDay(intervals)`:
 *   - 20 Ekim 16s + 21 Ekim dinlenme + 22 Ekim 24s = 1 günaşırı.
 *   - 20 Ekim Gece 12s + 21 Ekim dinlenme + 22 Ekim 24s = 0 günaşırı (yeterli dinlenme var, ilk vardiya 12 saat).
 *   - 21 Ekim 24s + 22 Ekim dinlenme + 23 Ekim Gündüz 12s + 24 Ekim 24s (Mehmet Çelik) = 0 günaşırı ve 0 ihlal.
 * - Maximum 3 günaşırı per person per month.
 * - Consecutive günaşırı (D -> D+2 -> D+4 with >=16h shifts) is forbidden.
 */
export function validateEveryOther(
  assignments: DailyAssignment[],
  data: StationWorkspaceData
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  for (const person of data.personnel) {
    if (person.avoidEveryOtherDay && person.minimizeEveryOtherDay) {
      issues.push({
        ruleId: 'EVERY_OTHER_MUTUAL_EXCLUSION',
        severity: 'ERROR',
        personId: person.id,
        person: person.name,
        message: `${person.name} için ‘Günaşırı Çalışmasın’ ve ‘Minimum Günaşırı Çalışsın’ seçenekleri aynı anda aktif olamaz (veri modeli hatası).`,
      });
    }

    const intervals = getPersonShiftIntervals(person.id, assignments, data);
    const eoResult = calculateEveryOtherDay(intervals);

    for (const pair of eoResult.pairs) {
      const { first, second } = pair;
      if (person.avoidEveryOtherDay) {
        issues.push({
          ruleId: 'AVOID_EVERY_OTHER_VIOLATION',
          severity: 'ERROR',
          personId: person.id,
          person: person.name,
          date: second.date,
          message: `${person.name} için ‘Günaşırı Çalışmasın’ kesin kısıtı aktif olmasına rağmen ${formatDateTR(first.date)} (${first.hours}s) ve ${formatDateTR(second.date)} (${second.hours}s) tarihlerinde günaşırı nöbet tespit edildi.`,
        });
      }
    }

    if (eoResult.hasConsecutiveEveryOther) {
      for (const cDate of eoResult.consecutiveDates) {
        issues.push({
          ruleId: 'EVERY_OTHER_POST_REST',
          severity: 'ERROR',
          personId: person.id,
          person: person.name,
          date: cDate,
          message: `${person.name} personeli üst üste (zincirleme) günaşırı nöbet tutamaz (${formatDateTR(cDate)} tarihinde ardışık günaşırı ihlali tespit edildi).`,
        });
      }
    }
  }

  return issues;
}

export function validateMaxEveryOther(
  assignments: DailyAssignment[],
  data: StationWorkspaceData
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  for (const person of data.personnel) {
    const intervals = getPersonShiftIntervals(person.id, assignments, data);
    const eoResult = calculateEveryOtherDay(intervals);

    if (eoResult.count > 3) {
      const lastPair = eoResult.pairs[eoResult.pairs.length - 1];
      issues.push({
        ruleId: 'MAX_EVERY_OTHER_3',
        severity: 'ERROR',
        personId: person.id,
        person: person.name,
        date: lastPair ? lastPair.second.date : '',
        message: `${person.name} bir ayda maksimum 3 günaşırı sınırını aşıyor (Toplam: ${eoResult.count} günaşırı).`,
      });
    }
  }

  return issues;
}

/**
 * 5. validateMaxGap (Section 9):
 * Maximum 9 empty days between two shifts of a person. 10 or more empty days is forbidden.
 */
export function validateMaxGap(
  assignments: DailyAssignment[],
  data: StationWorkspaceData
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const { year, month } = data.settings;
  const monthDates = getAllMonthDates(year, month);

  for (const person of data.personnel) {
    const intervals = getPersonShiftIntervals(person.id, assignments, data);
    const workedCurrentMonthDates = new Set(
      intervals.filter((iv) => iv.dayIndex >= 1).map((iv) => iv.date)
    );

    // Seed initial gap from previous month's last duty if recorded
    let currentGap = 0;
    const prevDutiesForPerson = intervals.filter((iv) => iv.dayIndex <= 0);
    if (prevDutiesForPerson.length > 0) {
      const lastPrev = prevDutiesForPerson[prevDutiesForPerson.length - 1];
      currentGap = Math.max(0, -lastPrev.dayIndex);
    }

    for (const dateStr of monthDates) {
      if (workedCurrentMonthDates.has(dateStr)) {
        currentGap = 0;
      } else if (
        isPersonOnLeave(person.id, dateStr, data) ||
        isDayBeforeLeaveStart(person.id, dateStr, data).isBeforeLeave ||
        isPersonInTraining(person.id, dateStr, data) ||
        isDayBeforeTrainingStart(person.id, dateStr, data)
      ) {
        // Leave, training days, and night-restricted pre-leave/pre-training days are not idle empty days
        currentGap = 0;
      } else {
        currentGap++;
        if (currentGap >= 10) {
          issues.push({
            ruleId: 'MAX_GAP_9_DAYS',
            severity: 'ERROR',
            personId: person.id,
            person: person.name,
            date: dateStr,
            message: `${person.name} için nöbetler arası maksimum 9 boş gün kuralı ihlal edildi (${formatDateTR(dateStr)} itibarıyla ${currentGap} kesintisiz boş gün oluştu).`,
          });
          break;
        }
      }
    }
  }

  return issues;
}

/**
 * 6. validateLeave (Section 10):
 * - No assignment on leave days [startDate, returnDate)
 * - No night-crossing shift (after 00:00: 24h, 16h night, 12h night) on the day before leave starts (startDate - 1);
 *   daytime shifts finishing by 00:00 (e.g. 12h day 09:00–21:00, 8h day 09:00–17:00) ARE allowed.
 * - Mandatory assignment on `returnDate` (duty on annual leave return date)
 */
export function validateLeave(
  assignments: DailyAssignment[],
  data: StationWorkspaceData
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const { year, month } = data.settings;
  const daysInMonth = getDaysInMonth(year, month);
  const personMap = new Map<string, Person>(data.personnel.map((p) => [p.id, p]));

  for (const day of assignments) {
    const allSegs = [...day.es, ...day.ysp, ...day.src];
    for (const seg of allSegs) {
      const pName = personMap.get(seg.personId)?.name || seg.personId;
      if (isPersonOnLeave(seg.personId, day.date, data)) {
        issues.push({
          ruleId: 'LEAVE_CONFLICT',
          severity: 'ERROR',
          personId: seg.personId,
          person: pName,
          date: day.date,
          role: seg.role,
          message: `${formatDateTR(day.date)} tarihinde yıllık izinde olan ${pName} personeline ${seg.role} görevi verilmiş.`,
        });
      } else {
        const preLeave = isDayBeforeLeaveStart(seg.personId, day.date, data);
        if (preLeave.isBeforeLeave && doesShiftCrossMidnight(seg.hours, seg.startTime)) {
          issues.push({
            ruleId: 'LEAVE_PREV_DAY_AFTER_MIDNIGHT',
            severity: 'ERROR',
            personId: seg.personId,
            person: pName,
            date: day.date,
            role: seg.role,
            message: `${formatDateTR(day.date)} tarihinde ${pName} personeline ${seg.hours} saatlik (${seg.startTime}–${seg.endTime}) geceye sarkan görev verilmiş. Ertesi gün (${formatDateTR(preLeave.leaveStartDate!)}) yıllık izni başladığı için 00:00'dan sonra çalışamaz (gündüz 12 veya 8 saatlik nöbet yazılabilir).`,
          });
        }
      }
    }
  }

  // Verify mandatory duty on returnDate AND max 3 empty days immediately before leave starts
  for (const lv of data.leaves) {
    const p = personMap.get(lv.personId);
    if (!p) continue;
    const intervals = getPersonShiftIntervals(lv.personId, assignments, data);
    const workedDays = new Set(intervals.filter((iv) => iv.dayIndex >= 1).map((iv) => iv.dayIndex));
    const allWorkedDays = new Set(intervals.map((iv) => iv.dayIndex));
    const hasPrevDuties = data.previousDuties.some((pd) => pd.personId === p.id);

    const lvStartIdx = getDayIndexRelative(lv.startDate, year, month);
    if (lvStartIdx >= 1 && lvStartIdx <= daysInMonth) {
      let emptyBeforeLeave = 0;
      for (let dIdx = lvStartIdx - 1; dIdx >= lvStartIdx - 4; dIdx--) {
        if (allWorkedDays.has(dIdx)) {
          break;
        }
        if (dIdx >= 1) {
          const dStr = makeDateStr(year, month, dIdx);
          if (isPersonOnLeave(p.id, dStr, data) || isPersonInTraining(p.id, dStr, data)) {
            break;
          }
        } else if (!hasPrevDuties) {
          break;
        }
        emptyBeforeLeave++;
      }
      if (emptyBeforeLeave >= 4) {
        issues.push({
          ruleId: 'LEAVE_PRE_MAX_3_EMPTY_DAYS',
          severity: 'ERROR',
          personId: p.id,
          person: p.name,
          date: lv.startDate,
          message: `Kesin Kural: ${p.name} personelinin ${formatDateTR(lv.startDate)} tarihinde başlayan yıllık izninden önce ${emptyBeforeLeave} gün kesintisiz boşluk oluştu. Yıllık izinden önce maksimum 3 gün boşluk olabilir (izin öncesi 4 gün içinde en az 1 nöbet olmalıdır).`,
        });
      }
    }

    const lvReturnIdx = getDayIndexRelative(lv.returnDate, year, month);
    if (lvReturnIdx >= 1 && lvReturnIdx <= daysInMonth) {
      const returnDateStr = makeDateStr(year, month, lvReturnIdx);
      if (
        !isPersonOnLeave(lv.personId, returnDateStr, data) &&
        !isPersonInTraining(lv.personId, returnDateStr, data) &&
        !workedDays.has(lvReturnIdx)
      ) {
        issues.push({
          ruleId: 'LEAVE_RETURN_DAY_MANDATORY_DUTY',
          severity: 'ERROR',
          personId: p.id,
          person: p.name,
          date: returnDateStr,
          message: `Kesin Kural: ${p.name} personelinin yıllık izin bitiminde (${formatDateTR(returnDateStr)}) mutlaka nöbeti olmalıdır.`,
        });
      }
    }
  }

  return issues;
}

/**
 * 7. validateTraining (Section 11):
 * - No assignment on training days [startDate, endDate] (inclusive)
 * - No night-crossing shift (after 00:00: 24h, 16h night, 12h night) on the day before training starts (startDate - 1);
 *   daytime shifts finishing by 00:00 (e.g. 12h day 09:00–21:00, 8h day 09:00–17:00) ARE allowed.
 */
export function validateTraining(
  assignments: DailyAssignment[],
  data: StationWorkspaceData
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const personMap = new Map<string, Person>(data.personnel.map((p) => [p.id, p]));

  for (const day of assignments) {
    const allSegs = [...day.es, ...day.ysp, ...day.src];
    for (const seg of allSegs) {
      const pName = personMap.get(seg.personId)?.name || seg.personId;
      if (isPersonInTraining(seg.personId, day.date, data)) {
        issues.push({
          ruleId: 'TRAINING_CONFLICT',
          severity: 'ERROR',
          personId: seg.personId,
          person: pName,
          date: day.date,
          role: seg.role,
          message: `${formatDateTR(day.date)} tarihinde eğitimde olan ${pName} personeline ${seg.role} görevi verilmiş.`,
        });
      }
      if (
        isDayBeforeTrainingStart(seg.personId, day.date, data) &&
        doesShiftCrossMidnight(seg.hours, seg.startTime)
      ) {
        issues.push({
          ruleId: 'TRAINING_PREV_DAY_24H',
          severity: 'ERROR',
          personId: seg.personId,
          person: pName,
          date: day.date,
          role: seg.role,
          message: `${formatDateTR(day.date)} tarihinde ${pName} personeline ${seg.hours} saatlik (${seg.startTime}–${seg.endTime}) geceye sarkan görev verildi. Ertesi gün eğitimi başladığı için 00:00'dan sonra çalışamaz (gündüz 12 veya 8 saatlik nöbet yazılabilir).`,
        });
      }
    }
  }

  return issues;
}

/**
 * 8. validateFixedAssignments (Section 12):
 * All user-specified Fixed SRC assignments must be preserved without modification.
 */
export function validateFixedAssignments(
  assignments: DailyAssignment[],
  data: StationWorkspaceData
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const personMap = new Map<string, Person>(data.personnel.map((p) => [p.id, p]));
  const dayMap = new Map<string, DailyAssignment>(assignments.map((d) => [d.date, d]));

  for (const fixed of data.fixedSRC) {
    const day = dayMap.get(fixed.date);
    const pName = personMap.get(fixed.personId)?.name || fixed.personId;
    if (!day) {
      issues.push({
        ruleId: 'FIXED_SRC_MISSING_DAY',
        severity: 'ERROR',
        personId: fixed.personId,
        person: pName,
        date: fixed.date,
        role: 'SRC',
        message: `${formatDateTR(fixed.date)} tarihindeki sabit SRC görevi (${pName}) listede bulunamadı.`,
      });
      continue;
    }

    const workerDayAdapt =
      isClassicWorkerDriverMode(data.settings) &&
      isWorkerDriverWorkday(fixed.date, data.settings) &&
      fixed.hours === 24;

    const matched = workerDayAdapt
      ? day.src.some(
          (seg) => seg.personId === fixed.personId && seg.hours === 16 && seg.startTime === '17:00'
        )
      : day.src.some(
          (seg) =>
            seg.personId === fixed.personId &&
            seg.hours === fixed.hours &&
            (!fixed.startTime || seg.startTime === fixed.startTime)
        );
    if (!matched) {
      issues.push({
        ruleId: 'FIXED_SRC_ALTERED',
        severity: 'ERROR',
        personId: fixed.personId,
        person: pName,
        date: fixed.date,
        role: 'SRC',
        message: `${formatDateTR(fixed.date)} tarihinde ${pName} için sabitlenen ${formatFixedShiftLabel(fixed.hours, fixed.startTime, fixed.endTime)} SRC görevi korunmadı.`,
      });
    }
  }

  return issues;
}

/**
 * 9. validatePreferences (Section 13, 23, 47):
 * Special requests (WANT / DONT_WANT) must never be silently ignored or altered.
 */
export function validatePreferences(
  assignments: DailyAssignment[],
  data: StationWorkspaceData
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const personMap = new Map<string, Person>(data.personnel.map((p) => [p.id, p]));
  const dayMap = new Map<string, DailyAssignment>(assignments.map((d) => [d.date, d]));

  for (const pref of data.preferences) {
    const day = dayMap.get(pref.date);
    if (!day) continue;
    const pName = personMap.get(pref.personId)?.name || pref.personId;
    const allSegs = [...day.es, ...day.ysp, ...day.src];
    const personSegs = allSegs.filter((s) => s.personId === pref.personId);
    const worked = personSegs.length > 0;

    if (pref.type === 'WANT') {
      if (!worked) {
        issues.push({
          ruleId: 'PREF_WANT_UNMET',
          severity: 'ERROR',
          personId: pref.personId,
          person: pName,
          date: pref.date,
          message: `${pName} - ${formatDateTR(pref.date)} nöbet isteği mevcut kesin kısıtlarla birlikte uygulanamadı.`,
        });
      } else if (
        pref.hours &&
        !personSegs.some(
          (s) =>
            s.hours === pref.hours &&
            (!pref.startTime || s.startTime === pref.startTime)
        )
      ) {
        issues.push({
          ruleId: 'PREF_WANT_HOURS_MISMATCH',
          severity: 'ERROR',
          personId: pref.personId,
          person: pName,
          date: pref.date,
          message: `${pName} - ${formatDateTR(pref.date)} tarihinde ${formatFixedShiftLabel(
            pref.hours,
            pref.startTime,
            pref.endTime
          )} nöbet isteği ile atanan vardiya süresi uyuşmuyor.`,
        });
      }
    } else if (pref.type === 'DONT_WANT' && worked) {
      const overlappingSeg = personSegs.find((s) => doesShiftOverlapDontWant(s, pref));
      if (overlappingSeg) {
        const slotDesc = isFullDayDontWant(pref)
          ? 'tüm gün nöbet istemiyor'
          : `${formatFixedShiftLabel(pref.hours!, pref.startTime, pref.endTime)} saatlerinde nöbet istemiyor`;
        issues.push({
          ruleId: 'PREF_DONT_WANT_VIOLATED',
          severity: 'ERROR',
          personId: pref.personId,
          person: pName,
          date: pref.date,
          message: `${pName} - ${formatDateTR(pref.date)} tarihinde ${slotDesc} ancak çakışan görev (${overlappingSeg.startTime}–${overlappingSeg.endTime}) atandı.`,
        });
      }
    }
  }

  return issues;
}

/**
 * 10. validateWorkModels (Fixed E.S. / YSP Assignments):
 * Ensures all user-specified Fixed E.S. and YSP assignments (with exact date, role, hours, and startTime)
 * are preserved without modification.
 */
export function validateWorkModels(
  assignments: DailyAssignment[],
  data: StationWorkspaceData
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const personMap = new Map<string, Person>(data.personnel.map((p) => [p.id, p]));
  const dayMap = new Map<string, DailyAssignment>(assignments.map((d) => [d.date, d]));

  for (const wm of data.workModels) {
    if (!wm.date || !wm.role || !wm.hours) continue;
    const day = dayMap.get(wm.date);
    const pName = personMap.get(wm.personId)?.name || wm.personId;
    if (!day) {
      issues.push({
        ruleId: 'FIXED_ES_YSP_MISSING_DAY',
        severity: 'ERROR',
        personId: wm.personId,
        person: pName,
        date: wm.date,
        role: wm.role,
        message: `${formatDateTR(wm.date)} tarihindeki sabit ${wm.role === 'ES' ? 'E.S.' : 'YSP'} görevi (${pName}) listede bulunamadı.`,
      });
      continue;
    }

    const roleSegs = wm.role === 'ES' ? day.es : day.ysp;
    const matched = roleSegs.some(
      (seg) =>
        seg.personId === wm.personId &&
        seg.hours === wm.hours &&
        (!wm.startTime || seg.startTime === wm.startTime)
    );
    if (!matched) {
      issues.push({
        ruleId: 'FIXED_ES_YSP_ALTERED',
        severity: 'ERROR',
        personId: wm.personId,
        person: pName,
        date: wm.date,
        role: wm.role,
        message: `${formatDateTR(wm.date)} tarihinde ${pName} için sabitlenen ${wm.role === 'ES' ? 'E.S.' : 'YSP'} (${formatFixedShiftLabel(wm.hours, wm.startTime, wm.endTime)}) görevi korunmadı.`,
      });
    }
  }

  return issues;
}

export interface NormalizedConflictPair {
  id: string;
  person1: string;
  person2: string;
  mode: ConflictPairMode;
  maxTogether: ConflictPairMaxCount;
  priority: number;
}

/**
 * Normalizes a ConflictPair with backward-compatible defaults:
 * - mode === 'NEVER' or maxTogether === 0 -> mode: 'NEVER', maxTogether: 0
 * - mode === 'LIMITED' (default) -> maxTogether: 1 | 2 | 3 (defaults to 1)
 * - priority -> 1-based priority order
 */
export function normalizeConflictPair(cp: ConflictPair, index = 0): NormalizedConflictPair {
  const isNever = cp.mode === 'NEVER' || cp.maxTogether === 0;
  const mode: ConflictPairMode = isNever ? 'NEVER' : 'LIMITED';
  const maxTogether: ConflictPairMaxCount = isNever
    ? 0
    : cp.maxTogether === 1 || cp.maxTogether === 2 || cp.maxTogether === 3
    ? cp.maxTogether
    : 1;
  const priority =
    typeof cp.priority === 'number' && Number.isFinite(cp.priority) && cp.priority >= 1
      ? Math.round(cp.priority)
      : index + 1;
  return {
    id: cp.id,
    person1: cp.person1,
    person2: cp.person2,
    mode,
    maxTogether,
    priority,
  };
}

/**
 * Returns all normalized conflict pairs sorted by priority ascending (1 = highest priority).
 */
export function getSortedNormalizedConflictPairs(
  conflictPairs: ConflictPair[]
): NormalizedConflictPair[] {
  return conflictPairs
    .map((cp, idx) => normalizeConflictPair(cp, idx))
    .sort((a, b) => a.priority - b.priority);
}

/**
 * Checks if two personnel work overlapping shift hours on the given day.
 * Handles 24h shifts as well as 12+12 and 8+16 split shifts accurately (e.g. Day 12h and Night 12h do not overlap).
 */
export function arePersonsWorkingTogetherOnDay(
  person1: string,
  person2: string,
  daySegments: AssignmentSegment[],
  dayIndex = 1
): boolean {
  const segs1 = daySegments.filter((s) => s.personId === person1);
  if (segs1.length === 0) return false;
  const segs2 = daySegments.filter((s) => s.personId === person2);
  if (segs2.length === 0) return false;

  for (const s1 of segs1) {
    const iv1 = computeShiftStartEndHours(dayIndex, s1.hours, s1.startTime);
    for (const s2 of segs2) {
      const iv2 = computeShiftStartEndHours(dayIndex, s2.hours, s2.startTime);
      if (iv1.startHour < iv2.endHour && iv2.startHour < iv1.endHour) {
        return true;
      }
    }
  }
  return false;
}

/**
 * 10B. validateConflictPairs:
 * Enforces "Anlaşamayan Personel Çiftleri" rules:
 * - mode === 'NEVER' (maxTogether === 0): Strictly 0 overlapping shifts together.
 * - mode === 'LIMITED' (maxTogether === 1 | 2 | 3): Total overlapping shifts together in the month must not exceed maxTogether.
 */
export function validateConflictPairs(
  assignments: DailyAssignment[],
  data: StationWorkspaceData
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (!data.conflictPairs || data.conflictPairs.length === 0) return issues;

  const personMap = new Map<string, Person>(data.personnel.map((p) => [p.id, p]));
  const sortedPairs = getSortedNormalizedConflictPairs(data.conflictPairs);

  for (const cp of sortedPairs) {
    const p1Name = personMap.get(cp.person1)?.name || cp.person1;
    const p2Name = personMap.get(cp.person2)?.name || cp.person2;
    const togetherDates: string[] = [];

    for (const day of assignments) {
      const allSegs = [...day.es, ...day.ysp, ...day.src];
      if (arePersonsWorkingTogetherOnDay(cp.person1, cp.person2, allSegs, day.dayOfMonth)) {
        togetherDates.push(day.date);
      }
    }

    if (cp.mode === 'NEVER' && togetherDates.length > 0) {
      issues.push({
        ruleId: 'CONFLICT_PAIR_NEVER_VIOLATION',
        severity: 'ERROR',
        personId: cp.person1,
        person: `${p1Name} & ${p2Name}`,
        date: togetherDates[0],
        message: `${p1Name} ile ${p2Name} için "Birlikte Nöbet Hiç Olmasın" kesin kuralı seçili olmasına rağmen ${togetherDates
          .map((d) => formatDateTR(d))
          .join(', ')} tarihinde birlikte nöbet yazılmış.`,
      });
    } else if (cp.mode === 'LIMITED' && togetherDates.length > cp.maxTogether) {
      issues.push({
        ruleId: 'CONFLICT_PAIR_MAX_EXCEEDED',
        severity: 'ERROR',
        personId: cp.person1,
        person: `${p1Name} & ${p2Name}`,
        date: togetherDates[cp.maxTogether],
        message: `${p1Name} ile ${p2Name} için "Birlikte Nöbet Az Olsun (En Fazla ${cp.maxTogether} Nöbet)" sınırı aşıldı (${togetherDates.length} kez birlikte: ${togetherDates
          .map((d) => formatDateTR(d))
          .join(', ')}).`,
      });
    }
  }

  return issues;
}

/**
 * 11. computeMonthlySummaries & validateMonthlyHours (Section 15, 16, 36):
 * Computes per-person totals, shift type breakdowns, real-time günaşırı count, and violation count.
 */
export function computeMonthlySummaries(
  assignments: DailyAssignment[],
  data: StationWorkspaceData
): PersonMonthlySummary[] {
  const { year, month, requiredHours } = data.settings;
  const monthDates = getAllMonthDates(year, month);
  const coreIssues = validateCoreScheduleRules(assignments, data);
  const violationCountByPerson = new Map<string, number>();
  for (const issue of coreIssues) {
    if (issue.personId) {
      violationCountByPerson.set(
        issue.personId,
        (violationCountByPerson.get(issue.personId) || 0) + 1
      );
    }
  }

  return data.personnel.map((person) => {
    const intervals = getPersonShiftIntervals(person.id, assignments, data);
    const currentMonthShifts = intervals.filter((iv) => iv.dayIndex >= 1);

    // Annual leave hour deduction + optional per-person custom targetHours (e.g., Ayşen Tuna = 88 saat)
    const { leaveDeductedHours, effectiveRequiredHours } = computePersonMonthlyLeaveDeduction(
      person.id,
      data.leaves,
      year,
      month,
      requiredHours,
      person.targetHours
    );

    const mergedCurrentMonthShifts = mergeContiguousSameDayIntervals(currentMonthShifts);
    const totalHours = mergedCurrentMonthShifts.reduce((acc, s) => acc + calculateShiftDuration(s), 0);
    const { normalHours, overtimeHours } = calculateOvertime(totalHours, effectiveRequiredHours);
    const shiftCount = mergedCurrentMonthShifts.length;
    const shift24Count = mergedCurrentMonthShifts.filter((s) => s.hours === 24).length;
    const day12Count = mergedCurrentMonthShifts.filter(
      (s) => s.hours === 12 && s.startTime !== '21:00' && s.startTime !== '20:00'
    ).length;
    const night12Count = mergedCurrentMonthShifts.filter(
      (s) => s.hours === 12 && (s.startTime === '21:00' || s.startTime === '20:00')
    ).length;
    const shift16Count = mergedCurrentMonthShifts.filter((s) => s.hours === 16).length;
    const shift8Count = mergedCurrentMonthShifts.filter((s) => s.hours === 8).length;

    const { missingHours, dutySummaryCode } = formatPersonDutySummary(
      shift24Count,
      normalHours,
      totalHours
    );
    const esCount = currentMonthShifts.filter((s) => s.role === 'ES').length;
    const yspCount = currentMonthShifts.filter((s) => s.role === 'YSP').length;
    const srcCount = currentMonthShifts.filter((s) => s.role === 'SRC').length;
    const supportCount = currentMonthShifts.filter((s) => s.isSupport).length;

    // 12-hour and 24-hour overtime shift counts
    let overtime12Count = 0;
    let overtime24Count = 0;
    if (overtimeHours > 0) {
      const sortedForOvertime = [...mergedCurrentMonthShifts].sort((a, b) =>
        b.hours !== a.hours ? b.hours - a.hours : a.dayIndex - b.dayIndex
      );
      let cum = 0;
      for (const sh of sortedForOvertime) {
        const nextCum = cum + sh.hours;
        if (nextCum > effectiveRequiredHours) {
          const otPortion = Math.min(sh.hours, nextCum - effectiveRequiredHours);
          if (sh.hours === 12) {
            overtime12Count++;
          } else if (sh.hours === 24 && otPortion >= 24) {
            overtime24Count++;
          } else if (sh.hours === 24 && otPortion >= 12) {
            overtime12Count++;
          }
        }
        cum = nextCum;
      }
    }

    // Real-time Günaşırı count (16h or 24h shift -> 1 rest day -> 24h/16h shift)
    const everyOtherCount = calculateEveryOtherDay(intervals).count;

    // Max consecutive empty available days
    const workedDates = new Set(currentMonthShifts.map((s) => s.date));
    let currentGap = 0;
    const prevDuties = intervals.filter((iv) => iv.dayIndex <= 0);
    if (prevDuties.length > 0) {
      currentGap = Math.max(0, -prevDuties[prevDuties.length - 1].dayIndex);
    }
    let maxGapDays = currentGap;
    for (const dStr of monthDates) {
      if (
        workedDates.has(dStr) ||
        isPersonOnLeave(person.id, dStr, data) ||
        isDayBeforeLeaveStart(person.id, dStr, data).isBeforeLeave ||
        isPersonInTraining(person.id, dStr, data) ||
        isDayBeforeTrainingStart(person.id, dStr, data)
      ) {
        currentGap = 0;
      } else {
        currentGap++;
        if (currentGap > maxGapDays) {
          maxGapDays = currentGap;
        }
      }
    }

    return {
      personId: person.id,
      personName: person.name,
      title: person.title,
      primaryPool: person.primaryPool,
      totalHours,
      normalHours,
      overtimeHours,
      targetHours: effectiveRequiredHours,
      targetOvertimeHours:
        typeof person.targetOvertimeHours === 'number' && person.targetOvertimeHours >= 0
          ? person.targetOvertimeHours
          : null,
      max8HourTrimCount:
        typeof person.max8HourTrimCount === 'number' &&
        !isNaN(person.max8HourTrimCount) &&
        person.max8HourTrimCount >= 0
          ? Math.floor(person.max8HourTrimCount)
          : null,
      driverMin16Hours: person.primaryPool === 'SRC' && Boolean(person.driverMin16Hours),
      leaveDeductedHours,
      effectiveRequiredHours,
      shift24Count,
      day12Count,
      night12Count,
      shift16Count,
      shift8Count,
      missingHours,
      dutySummaryCode,
      overtime12Count,
      overtime24Count,
      shiftCount,
      esCount,
      yspCount,
      srcCount,
      supportCount,
      everyOtherCount,
      maxGapDays,
      violationCount: violationCountByPerson.get(person.id) || 0,
      wantsOvertime: person.wantsOvertime,
      overtimePriority: person.overtimePriority,
      avoidEveryOtherDay: Boolean(person.avoidEveryOtherDay),
      minimizeEveryOtherDay: Boolean(person.minimizeEveryOtherDay),
      wantsEveryOtherDay: Boolean(person.wantsEveryOtherDay),
    };
  });
}

/**
 * 12. validateMinimumRequiredHours:
 * Checks that personnel reach their monthly target hours (`effectiveRequiredHours`).
 * Note: If a person does NOT want overtime (`wantsOvertime === false`) and their target hour
 * (e.g., 88 hours) is not divisible by 12 or 24, reaching the closest non-exceeding legal combination
 * (e.g., 84 hours = 3x24 + 12, within 4 hours of 88) is accepted so the system is not forced to write
 * unnecessary overtime.
 */
export function validateMinimumRequiredHours(
  assignments: DailyAssignment[],
  data: StationWorkspaceData
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const summaries = computeMonthlySummaries(assignments, data);
  const { year, month } = data.settings;
  const monthDates = getAllMonthDates(year, month);

  // When İşçi Sürücü is enabled, verify whether total regular station hours (or SRC pool hours
  // when 8-hour health trimming is OFF) are mathematically below the sum of individual targets.
  let workerDeficitFloorStep = 0;
  let srcNoTrimDeficitFloorStep = 0;
  if (data.settings.workerDriverEnabled && summaries.length > 0) {
    const isDualMode = isDualWorkerDriverMode(data.settings);
    const workerTotalHours = isDualMode
      ? getDualWorkerDriverMonthStats(year, month, data.settings).totalHours
      : getWorkerDriverMonthStats(year, month, data.settings).totalHours;
    const completeTo24 = isWorkerDriverCompleteTo24Enabled(data.settings);
    if (completeTo24) {
      const totalRegularStationHours = monthDates.length * 72 - workerTotalHours;
      const sumEffectiveReqs = summaries.reduce(
        (acc, s) => acc + (s.effectiveRequiredHours ?? s.normalHours),
        0
      );
      if (totalRegularStationHours < sumEffectiveReqs) {
        const deficitPerPerson = (sumEffectiveReqs - totalRegularStationHours) / summaries.length;
        workerDeficitFloorStep = Math.ceil(deficitPerPerson / 8) * 8 + 8;
      }
    } else {
      // Classic no-trim OR Dual 12h mode: health staff stay at full 24h shifts while SRC drivers share
      // remaining regular SRC hours.
      const healthSums = summaries.filter((s) => s.primaryPool === 'ES_YSP');
      const srcSums = summaries.filter((s) => s.primaryPool === 'SRC');
      const totalHealthHours = monthDates.length * 48;
      const sumHealthReqs = healthSums.reduce(
        (acc, s) => acc + (s.effectiveRequiredHours ?? s.normalHours),
        0
      );
      if (healthSums.length > 0 && totalHealthHours < sumHealthReqs) {
        const hDef = (sumHealthReqs - totalHealthHours) / healthSums.length;
        workerDeficitFloorStep = Math.ceil(hDef / 8) * 8 + 8;
      }
      const totalAvailableSrcHours = monthDates.length * 24 - workerTotalHours;
      const sumSrcReqs = srcSums.reduce(
        (acc, s) => acc + (s.effectiveRequiredHours ?? s.normalHours),
        0
      );
      if (srcSums.length > 0 && totalAvailableSrcHours < sumSrcReqs) {
        const sDef = (sumSrcReqs - totalAvailableSrcHours) / srcSums.length;
        srcNoTrimDeficitFloorStep = Math.ceil(sDef / 8) * 8 + (isDualMode ? 24 : 16);
      }
    }
  }

  for (const s of summaries) {
    let reqHours = s.effectiveRequiredHours ?? s.normalHours;
    if (s.primaryPool === 'SRC' && srcNoTrimDeficitFloorStep > 0) {
      reqHours = Math.max(0, reqHours - srcNoTrimDeficitFloorStep);
    } else if (workerDeficitFloorStep > 0) {
      reqHours = Math.max(0, reqHours - workerDeficitFloorStep);
    }

    // If the person has training in this month (e.g., 19 Kasım - 30 Kasım),
    // they cannot work during training or on the day before training starts.
    // Reduce the mandatory station shift floor proportionally so long trainings never fail validation.
    let blockedTrainingDaysCount = 0;
    let availableDaysCount = 0;
    for (const dStr of monthDates) {
      const inTr = isPersonInTraining(s.personId, dStr, data);
      const preTr = isDayBeforeTrainingStart(s.personId, dStr, data);
      if (inTr || preTr) {
        blockedTrainingDaysCount++;
      } else if (!isPersonOnLeave(s.personId, dStr, data)) {
        availableDaysCount++;
      }
    }

    if (blockedTrainingDaysCount > 0) {
      const trainingAdjustedReq = Math.max(0, reqHours - blockedTrainingDaysCount * 8);
      const maxComfortableInWindow = Math.max(
        0,
        Math.floor((availableDaysCount + 1) / 3.5) * 24
      );
      reqHours = Math.min(trainingAdjustedReq, maxComfortableInWindow);
    }

    if (s.totalHours < reqHours) {
      issues.push({
        ruleId: 'BELOW_REQUIRED_HOURS',
        severity: 'ERROR',
        personId: s.personId,
        person: s.personName,
        message: `${s.personName} personelinin oluşturulan toplam nöbet/çalışma saati (${s.totalHours} saat), hedef mesai saatinin (${reqHours} saat) altında düşemez (Eksik: ${reqHours - s.totalHours} saat).`,
      });
    }
  }

  return issues;
}

/**
 * 13. validate24HourPriorityAndSplits:
 * - Two different personnel working Day 12h (09:00–21:00) and Night 12h (21:00–09:00) on the same date
 *   is valid and NOT a rule violation.
 * - Assigning the SAME person to both halves of a split shift on the same day is an error.
 */
export function validate24HourPriorityAndSplits(
  assignments: DailyAssignment[],
  data: StationWorkspaceData,
  _maxAllowedExtraSplits = 0
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const personMap = new Map<string, Person>(data.personnel.map((p) => [p.id, p]));

  for (const day of assignments) {
    const roleGroups: Array<{ role: 'ES' | 'YSP' | 'SRC'; segs: AssignmentSegment[] }> = [
      { role: 'ES', segs: day.es },
      { role: 'YSP', segs: day.ysp },
      { role: 'SRC', segs: day.src },
    ];

    for (const rg of roleGroups) {
      if (rg.segs.length > 1) {
        const uniquePersons = new Set(rg.segs.map((s) => s.personId));
        if (uniquePersons.size < rg.segs.length) {
          const dupId = rg.segs[0].personId;
          const pName = personMap.get(dupId)?.name || dupId;
          issues.push({
            ruleId: 'SAME_PERSON_SPLIT_24H',
            severity: 'ERROR',
            personId: dupId,
            person: pName,
            date: day.date,
            role: rg.role,
            message: `${formatDateTR(day.date)} tarihinde ${pName} aynı gün içinde ${rg.role} görevinde birden fazla parçalı vardiyaya atanmış.`,
          });
        }
      }
    }
  }

  return issues;
}

/**
 * Validates core daily/shift rules (excluding end-of-month total hour target when doing intermediate repair steps).
 */
export function validateCoreScheduleRules(
  assignments: DailyAssignment[],
  data: StationWorkspaceData
): ValidationIssue[] {
  return [
    ...validateEligibility(assignments, data),
    ...validateRoleAssignments(assignments, data),
    ...validateRest(assignments, data),
    ...validateEveryOther(assignments, data),
    ...validateMaxEveryOther(assignments, data),
    ...validateMaxGap(assignments, data),
    ...validateLeave(assignments, data),
    ...validateTraining(assignments, data),
    ...validateFixedAssignments(assignments, data),
    ...validatePreferences(assignments, data),
    ...validateWorkModels(assignments, data),
    ...validateConflictPairs(assignments, data),
  ];
}

/**
 * Central Function 8: isEligibleForShift / checkStrictEligibility
 * Checks strict eligibility of assigning a person to a specific segment on `dateStr`
 * given a candidate monthly assignment state.
 */
export function checkStrictEligibility(
  seg: AssignmentSegment,
  dateStr: string,
  assignments: DailyAssignment[],
  data: StationWorkspaceData,
  requireAllMinimumHours = true,
  maxAllowedExtraSplits = 0
): { eligible: boolean; reason?: string } {
  if (isWorkerDriverId(seg.personId)) {
    if (isDualWorkerDriverMode(data.settings)) {
      const pair = getDualWorkerDriverShiftPair(dateStr, data.settings);
      const isValidPair =
        Boolean(pair) &&
        seg.role === 'SRC' &&
        seg.hours === 12 &&
        (seg.startTime === '09:00' || seg.startTime === '21:00');
      if (isValidPair) {
        const issues = requireAllMinimumHours
          ? runFinalValidator(assignments, data, maxAllowedExtraSplits)
          : validateCoreScheduleRules(assignments, data);
        return issues.length > 0 ? { eligible: false, reason: issues[0].message } : { eligible: true };
      }
      return {
        eligible: false,
        reason: 'İkili 12s İşçi Sürücü modunda yalnızca izin verilen Sal/Çar/Cum/Cmt günlerinde 12s gündüz/gece görevinde çalışırlar (izin verilmeyen resmi tatillerde çalışamazlar ve kesintisiz 24s tutamazlar).',
      };
    }
    if (
      isClassicWorkerDriverMode(data.settings) &&
      seg.personId === WORKER_DRIVER_ID &&
      seg.role === 'SRC' &&
      seg.hours === 8 &&
      seg.startTime === '09:00' &&
      isWorkerDriverWorkday(dateStr, data.settings)
    ) {
      const issues = requireAllMinimumHours
        ? runFinalValidator(assignments, data, maxAllowedExtraSplits)
        : validateCoreScheduleRules(assignments, data);
      return issues.length > 0 ? { eligible: false, reason: issues[0].message } : { eligible: true };
    }
    return { eligible: false, reason: 'İşçi Sürücü yalnızca Pazar ve izin verilmeyen resmi tatil dışı 09:00–17:00 SRC görevinde çalışır.' };
  }
  const person = data.personnel.find((p) => p.id === seg.personId);
  if (!person) {
    return { eligible: false, reason: 'Personel bulunamadı.' };
  }
  const dayForSeg = assignments.find((d) => d.date === dateStr);
  const isDriverCompletion = dayForSeg ? isDriver24hCompletionSegment(seg, dayForSeg, data) : false;

  if (seg.role === 'ES' && (!canTitleBeES(person.title) || (!person.canES && !isDriverCompletion))) {
    return { eligible: false, reason: 'ATT (4 modül eğitimsiz) personel hiçbir koşulda E.S. olamaz veya E.S. yetkisi yok.' };
  }
  if (seg.role === 'YSP' && !person.canYSP && !isDriverCompletion) {
    return { eligible: false, reason: 'Personelin YSP yetkisi yok.' };
  }
  if (seg.role === 'SRC' && !person.canSRC) {
    return { eligible: false, reason: 'Personelin SRC yetkisi yok.' };
  }
  if (seg.isSupport && seg.hours < 12 && !isDriverCompletion && !isUserFixedSegmentOnDate(seg, dateStr, data)) {
    return { eligible: false, reason: 'Havuz desteği minimum 12 saat olmalıdır.' };
  }
  if (isPersonOnLeave(person.id, dateStr, data)) {
    return { eligible: false, reason: 'Personel yıllık izinde.' };
  }
  if (
    isDayBeforeLeaveStart(person.id, dateStr, data).isBeforeLeave &&
    doesShiftCrossMidnight(seg.hours, seg.startTime)
  ) {
    return {
      eligible: false,
      reason: "Yıllık izin başlangıcından bir önceki gün 00:00'dan sonra çalışılamaz (gündüz 12 veya 8 saatlik nöbet yazılabilir).",
    };
  }
  if (isPersonInTraining(person.id, dateStr, data)) {
    return { eligible: false, reason: 'Personel eğitimde.' };
  }
  if (
    isDayBeforeTrainingStart(person.id, dateStr, data) &&
    doesShiftCrossMidnight(seg.hours, seg.startTime)
  ) {
    return {
      eligible: false,
      reason: "Eğitim başlangıcından bir önceki gün 00:00'dan sonra çalışılamaz (gündüz 12 veya 8 saatlik nöbet yazılabilir).",
    };
  }
  const hasDontWant = data.preferences.some(
    (pr) =>
      pr.personId === person.id &&
      pr.date === dateStr &&
      pr.type === 'DONT_WANT' &&
      doesShiftOverlapDontWant(seg, pr)
  );
  if (hasDontWant) {
    return { eligible: false, reason: 'Personel bu tarihte/saatte nöbet istemiyor.' };
  }
  const wm = getPersonWorkModelOnDate(person.id, dateStr, data);
  if (wm) {
    if (wm === 'SPLIT' && seg.hours === 24) {
      return { eligible: false, reason: 'Personel için bölünebilir çalışma modeli tanımlı.' };
    }
    if (wm !== 'SPLIT' && Number(wm) !== seg.hours) {
      return { eligible: false, reason: `Personel çalışma modeli (${wm} saat) ile uyumsuz.` };
    }
  }
  const issues = requireAllMinimumHours
    ? runFinalValidator(assignments, data, maxAllowedExtraSplits)
    : validateCoreScheduleRules(assignments, data);
  if (issues.length > 0) {
    return { eligible: false, reason: issues[0].message };
  }
  return { eligible: true };
}

export const isEligibleForShift = checkStrictEligibility;

/**
 * Final Validator (Section 44):
 * Runs all validation checks across the entire monthly schedule, including:
 * - Minimum required hours (`totalHours >= effectiveRequiredHours`)
 * - 24-hour shift priority & no unnecessary 12+12 / 8+16 splits
 * - Minimum günaşırı & max günaşırı rules
 */
export function runFinalValidator(
  assignments: DailyAssignment[],
  data: StationWorkspaceData,
  maxAllowedExtraSplits = 0
): ValidationIssue[] {
  return [
    ...validateCoreScheduleRules(assignments, data),
    ...validateMinimumRequiredHours(assignments, data),
    ...validate24HourPriorityAndSplits(assignments, data, maxAllowedExtraSplits),
  ];
}

/**
 * Helper: gets fixed E.S./YSP entry for a person on a specific date, if any.
 */
export function getPersonFixedEsYspOnDate(
  personId: string,
  dateStr: string,
  data: StationWorkspaceData
): WorkModel | null {
  const found = data.workModels.find(
    (wm) => wm.personId === personId && wm.date === dateStr && Boolean(wm.role && wm.hours)
  );
  return found || null;
}

/**
 * Helper: gets forced work model for a person on a specific date, if any.
 * Note: When a person has BOTH a Fixed E.S./YSP and a non-overlapping Fixed SRC on the same day
 * (e.g. 8h E.S. + 16h SRC), returns `'SPLIT'` so both partial segments are recognized as valid splits.
 */
export function getPersonWorkModelOnDate(
  personId: string,
  dateStr: string,
  data: StationWorkspaceData
): '24' | '16' | '12' | '8' | 'SPLIT' | null {
  const fixedEsYsp = getPersonFixedEsYspOnDate(personId, dateStr, data);
  const fixedSrc = data.fixedSRC.find((f) => f.personId === personId && f.date === dateStr);
  if (fixedEsYsp && fixedSrc) {
    return 'SPLIT';
  }
  if (fixedEsYsp) {
    return String(fixedEsYsp.hours) as '24' | '16' | '12' | '8';
  }
  const wantPref = data.preferences.find(
    (pr) => pr.personId === personId && pr.date === dateStr && pr.type === 'WANT' && Boolean(pr.hours)
  );
  if (wantPref && wantPref.hours) {
    return String(wantPref.hours) as '24' | '16' | '12' | '8';
  }
  const found = data.workModels.find(
    (wm) =>
      wm.personId === personId &&
      wm.startDate &&
      wm.endDate &&
      dateStr >= wm.startDate &&
      dateStr <= wm.endDate
  );
  return found && found.type ? found.type : null;
}

/**
 * Pre-Generation Input Validator ("Kuralları Kontrol Et" - Section 12, 13, 23, 34, 46, 47):
 * Checks all input data for direct rule contradictions before running the scheduler.
 */
export function validatePreGenerationInputs(data: StationWorkspaceData): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const { year, month } = data.settings;
  const daysInMonth = getDaysInMonth(year, month);
  const monthDates = getAllMonthDates(year, month);
  const personMap = new Map<string, Person>(data.personnel.map((p) => [p.id, p]));

  // 1. Check personnel pool counts & ATT E.S. restriction
  for (const p of data.personnel) {
    const activeEoPrefs =
      (p.avoidEveryOtherDay ? 1 : 0) +
      (p.minimizeEveryOtherDay ? 1 : 0) +
      (p.wantsEveryOtherDay ? 1 : 0);
    if (activeEoPrefs > 1) {
      issues.push({
        ruleId: 'EVERY_OTHER_MUTUAL_EXCLUSION',
        severity: 'ERROR',
        personId: p.id,
        person: p.name,
        message: `${p.name} için ‘Günaşırı Çalışmasın’, ‘Minimum Günaşırı Çalışsın’ ve ‘Günaşırı İstiyor’ seçeneklerinden aynı anda yalnızca biri aktif olabilir.`,
      });
    }
    if (!canTitleBeES(p.title) && p.canES) {
      issues.push({
        ruleId: 'ATT_CANNOT_BE_ES',
        severity: 'ERROR',
        personId: p.id,
        person: p.name,
        message: `${p.name} ATT unvanına sahip olduğu için E.S. (Ekip Sorumlusu) olamaz. 4 modül eğitimi aldıysa unvanını "ATT (4 Modül)" yapın veya E.S. yetkisini kaldırın.`,
      });
    }
    if (!p.canES && !p.canYSP && !p.canSRC) {
      issues.push({
        ruleId: 'NO_ROLE_COMPETENCY',
        severity: 'ERROR',
        personId: p.id,
        person: p.name,
        message: `${p.name} için hiçbir görev yetkinliği (E.S., YSP veya SRC) seçilmemiş.`,
      });
    }
  }

  const esCandidates = data.personnel.filter((p) => canTitleBeES(p.title) && p.canES);
  const yspCandidates = data.personnel.filter((p) => p.canYSP);
  const srcCandidates = data.personnel.filter((p) => p.canSRC);
  const esYspUnion = data.personnel.filter((p) => (canTitleBeES(p.title) && p.canES) || p.canYSP);

  if (esCandidates.length < 2) {
    issues.push({
      ruleId: 'POOL_INSUFFICIENT_ES',
      severity: 'ERROR',
      message: `Dinlenme kurallarına uygun aylık liste oluşturulabilmesi için E.S. olabilecek en az 2 AABT veya ATT (4 Modül) personel gereklidir (Mevcut: ${esCandidates.length}).`,
    });
  }
  if (yspCandidates.length < 2) {
    issues.push({
      ruleId: 'POOL_INSUFFICIENT_YSP',
      severity: 'ERROR',
      message: `Dinlenme kurallarına uygun aylık liste oluşturulabilmesi için YSP yetkinliğine sahip en az 2 personel gereklidir (Mevcut: ${yspCandidates.length}).`,
    });
  }
  if (esYspUnion.length < 4) {
    issues.push({
      ruleId: 'POOL_INSUFFICIENT_ES_YSP_TOTAL',
      severity: 'ERROR',
      message: `Her gün 1 E.S. ve 1 YSP görevlendirilebilmesi ve 24 saat dinlenme kuralının sağlanabilmesi için E.S./YSP yetkinlikli toplam en az 4 personel gereklidir (Mevcut: ${esYspUnion.length}).`,
    });
  }
  if (srcCandidates.length < 2) {
    issues.push({
      ruleId: 'POOL_INSUFFICIENT_SRC',
      severity: 'ERROR',
      message: `Dinlenme kurallarına uygun aylık liste oluşturulabilmesi için SRC yetkinliğine sahip en az 2 personel gereklidir (Mevcut: ${srcCandidates.length}).`,
    });
  }

  // 2. Validate Leave dates
  for (const lv of data.leaves) {
    const pName = personMap.get(lv.personId)?.name || lv.personId;
    if (lv.returnDate <= lv.startDate) {
      issues.push({
        ruleId: 'LEAVE_INVALID_RANGE',
        severity: 'ERROR',
        personId: lv.personId,
        person: pName,
        date: lv.startDate,
        message: `${pName} için girilen yıllık izinde işe dönüş tarihi (${formatDateTR(lv.returnDate)}), izin başlangıç tarihinden (${formatDateTR(lv.startDate)}) sonra olmalıdır.`,
      });
    }
  }

  // 3. Validate Training dates
  for (const tr of data.trainings) {
    const pName = personMap.get(tr.personId)?.name || tr.personId;
    if (tr.endDate < tr.startDate) {
      issues.push({
        ruleId: 'TRAINING_INVALID_RANGE',
        severity: 'ERROR',
        personId: tr.personId,
        person: pName,
        date: tr.startDate,
        message: `${pName} için girilen eğitim bitiş tarihi (${formatDateTR(tr.endDate)}), başlangıç tarihinden (${formatDateTR(tr.startDate)}) önce olamaz.`,
      });
    }
  }

  // 4. Validate Fixed SRC against competency, Leave, Training, Day-before-training, and duplicate date
  const fixedByDate = new Map<string, string[]>();
  for (const fsrc of data.fixedSRC) {
    const p = personMap.get(fsrc.personId);
    const pName = p?.name || fsrc.personId;
    if (!p) continue;

    if (!p.canSRC) {
      issues.push({
        ruleId: 'FIXED_SRC_NOT_ELIGIBLE',
        severity: 'ERROR',
        personId: p.id,
        person: pName,
        date: fsrc.date,
        role: 'SRC',
        message: `${formatDateTR(fsrc.date)} tarihinde ${pName} sabit SRC olarak atanmış ancak SRC yetkinliği bulunmuyor.`,
      });
    }

    if (isDualWorkerDriverMode(data.settings) && isDualWorkerDriverWorkday(fsrc.date, data.settings)) {
      issues.push({
        ruleId: 'FIXED_SRC_ON_WORKER_DRIVER_DAY',
        severity: 'ERROR',
        personId: p.id,
        person: pName,
        date: fsrc.date,
        role: 'SRC',
        message: `${formatDateTR(fsrc.date)} tarihinde ikili 12 saatlik İşçi Sürücü sistemi aktif olduğu için Salı, Çarşamba, Cuma ve Cumartesi günleri 2 işçi sürücü tarafından (12s gündüz + 12s gece) doldurulur. Kadrolu personel (${pName}) için sabit SRC verilemez.`,
      });
    }

    if (isPersonOnLeave(p.id, fsrc.date, data)) {
      issues.push({
        ruleId: 'FIXED_SRC_ON_LEAVE',
        severity: 'ERROR',
        personId: p.id,
        person: pName,
        date: fsrc.date,
        role: 'SRC',
        message: `${pName} - ${formatDateTR(fsrc.date)} tarihinde yıllık izinde olduğu için sabit SRC görevi verilemez.`,
      });
    }

    const fixedPreLeave = isDayBeforeLeaveStart(p.id, fsrc.date, data);
    if (fixedPreLeave.isBeforeLeave && doesShiftCrossMidnight(fsrc.hours, fsrc.startTime)) {
      issues.push({
        ruleId: 'FIXED_SRC_BEFORE_LEAVE_MIDNIGHT',
        severity: 'ERROR',
        personId: p.id,
        person: pName,
        date: fsrc.date,
        role: 'SRC',
        message: `${pName} - ${formatDateTR(fsrc.date)} tarihinde geceye sarkan sabit SRC (${fsrc.hours}s) verilemez; ertesi gün (${formatDateTR(fixedPreLeave.leaveStartDate!)}) yıllık izni başladığı için 00:00'dan sonra çalışamaz (gündüz 12 veya 8 saatlik nöbet verilebilir).`,
      });
    }

    if (isPersonInTraining(p.id, fsrc.date, data)) {
      issues.push({
        ruleId: 'FIXED_SRC_ON_TRAINING',
        severity: 'ERROR',
        personId: p.id,
        person: pName,
        date: fsrc.date,
        role: 'SRC',
        message: `${pName} - ${formatDateTR(fsrc.date)} tarihinde eğitimde olduğu için sabit SRC görevi verilemez.`,
      });
    }

    if (
      isDayBeforeTrainingStart(p.id, fsrc.date, data) &&
      doesShiftCrossMidnight(fsrc.hours, fsrc.startTime)
    ) {
      issues.push({
        ruleId: 'FIXED_SRC_BEFORE_TRAINING',
        severity: 'ERROR',
        personId: p.id,
        person: pName,
        date: fsrc.date,
        role: 'SRC',
        message: `${pName} - ${formatDateTR(fsrc.date)} tarihinde geceye sarkan sabit SRC (${fsrc.hours}s) alamaz; ertesi gün eğitimi başladığı için 00:00'dan sonra çalışamaz (gündüz 12 veya 8 saatlik nöbet verilebilir).`,
      });
    }

    const existing = fixedByDate.get(fsrc.date) || [];
    existing.push(pName);
    fixedByDate.set(fsrc.date, existing);
  }

  for (const [dateStr, names] of fixedByDate.entries()) {
    if (names.length > 1) {
      // Check if they are 24h conflicting fixed SRCs
      const fsrcsOnDay = data.fixedSRC.filter((f) => f.date === dateStr);
      const totalFixedHours = fsrcsOnDay.reduce((acc, f) => acc + f.hours, 0);
      if (totalFixedHours > 24) {
        issues.push({
          ruleId: 'FIXED_SRC_DUPLICATE_DAY',
          severity: 'ERROR',
          date: dateStr,
          role: 'SRC',
          message: `${formatDateTR(dateStr)} günü için birden fazla tam gün sabit SRC (${names.join(', ')}) tanımlanmış. Günde yalnızca 1 ekip oluşturulabilir.`,
        });
      }
    }
  }

  // 4B. Validate Fixed E.S. / YSP (workModels) against competency, Leave, Training, Day-before-training, and conflicts
  for (const wm of data.workModels) {
    if (!wm.date || !wm.role || !wm.hours) continue;
    const p = personMap.get(wm.personId);
    const pName = p?.name || wm.personId;
    if (!p) continue;

    if (wm.role === 'ES' && (!canTitleBeES(p.title) || !p.canES)) {
      issues.push({
        ruleId: 'FIXED_ES_NOT_ELIGIBLE',
        severity: 'ERROR',
        personId: p.id,
        person: pName,
        date: wm.date,
        role: 'ES',
        message: `${formatDateTR(wm.date)} tarihinde ${pName} sabit E.S. olarak atanmış ancak E.S. yetkinliği bulunmuyor (veya 4 modül eğitimsiz ATT unvanlı).`,
      });
    }
    if (wm.role === 'YSP' && !p.canYSP) {
      issues.push({
        ruleId: 'FIXED_YSP_NOT_ELIGIBLE',
        severity: 'ERROR',
        personId: p.id,
        person: pName,
        date: wm.date,
        role: 'YSP',
        message: `${formatDateTR(wm.date)} tarihinde ${pName} sabit YSP olarak atanmış ancak YSP yetkinliği bulunmuyor.`,
      });
    }
    if (isPersonOnLeave(p.id, wm.date, data)) {
      issues.push({
        ruleId: 'FIXED_ES_YSP_ON_LEAVE',
        severity: 'ERROR',
        personId: p.id,
        person: pName,
        date: wm.date,
        role: wm.role,
        message: `${pName} - ${formatDateTR(wm.date)} tarihinde yıllık izinde olduğu için sabit ${wm.role === 'ES' ? 'E.S.' : 'YSP'} görevi verilemez.`,
      });
    }
    const fixedEsYspPreLeave = isDayBeforeLeaveStart(p.id, wm.date, data);
    if (fixedEsYspPreLeave.isBeforeLeave && doesShiftCrossMidnight(wm.hours, wm.startTime)) {
      issues.push({
        ruleId: 'FIXED_ES_YSP_BEFORE_LEAVE_MIDNIGHT',
        severity: 'ERROR',
        personId: p.id,
        person: pName,
        date: wm.date,
        role: wm.role,
        message: `${pName} - ${formatDateTR(wm.date)} tarihinde geceye sarkan sabit ${wm.role === 'ES' ? 'E.S.' : 'YSP'} (${wm.hours}s) verilemez; ertesi gün (${formatDateTR(fixedEsYspPreLeave.leaveStartDate!)}) yıllık izni başladığı için 00:00'dan sonra çalışamaz (gündüz 12 veya 8 saatlik nöbet verilebilir).`,
      });
    }
    if (isPersonInTraining(p.id, wm.date, data)) {
      issues.push({
        ruleId: 'FIXED_ES_YSP_ON_TRAINING',
        severity: 'ERROR',
        personId: p.id,
        person: pName,
        date: wm.date,
        role: wm.role,
        message: `${pName} - ${formatDateTR(wm.date)} tarihinde eğitimde olduğu için sabit ${wm.role === 'ES' ? 'E.S.' : 'YSP'} görevi verilemez.`,
      });
    }
    if (
      isDayBeforeTrainingStart(p.id, wm.date, data) &&
      doesShiftCrossMidnight(wm.hours, wm.startTime)
    ) {
      issues.push({
        ruleId: 'FIXED_ES_YSP_BEFORE_TRAINING',
        severity: 'ERROR',
        personId: p.id,
        person: pName,
        date: wm.date,
        role: wm.role,
        message: `${pName} - ${formatDateTR(wm.date)} tarihinde geceye sarkan sabit ${wm.role === 'ES' ? 'E.S.' : 'YSP'} (${wm.hours}s) alamaz; ertesi gün eğitimi başladığı için 00:00'dan sonra çalışamaz (gündüz 12 veya 8 saatlik nöbet verilebilir).`,
      });
    }
    const overlappingFixedSrc = data.fixedSRC.find((f) => {
      if (f.personId !== p.id || f.date !== wm.date) return false;
      const adaptWorker =
        isClassicWorkerDriverMode(data.settings) &&
        isWorkerDriverWorkday(f.date, data.settings) &&
        f.hours === 24;
      return doIntraDayShiftsOverlap(
        { hours: wm.hours, startTime: wm.startTime },
        {
          hours: adaptWorker ? 16 : f.hours,
          startTime: adaptWorker ? '17:00' : f.startTime,
        }
      );
    });
    if (overlappingFixedSrc) {
      issues.push({
        ruleId: 'FIXED_ES_YSP_CONFLICTS_FIXED_SRC',
        severity: 'ERROR',
        personId: p.id,
        person: pName,
        date: wm.date,
        role: wm.role,
        message: `${pName} için ${formatDateTR(wm.date)} tarihinde tanımlanan Sabit SRC (${formatFixedShiftLabel(overlappingFixedSrc.hours, overlappingFixedSrc.startTime, overlappingFixedSrc.endTime)}) ile Sabit ${wm.role === 'ES' ? 'E.S.' : 'YSP'} (${formatFixedShiftLabel(wm.hours, wm.startTime, wm.endTime)}) görevlerinin saatleri çakışıyor.`,
      });
    }
  }

  // 5. Validate Preferences (WANT / DONT_WANT) against Leave, Training, FixedSRC, and Rest/Günaşırı rules
  for (const pref of data.preferences) {
    const p = personMap.get(pref.personId);
    const pName = p?.name || pref.personId;
    if (!p) continue;

    // Check same day WANT and DONT_WANT conflict
    const opposite = data.preferences.find(
      (other) =>
        other.personId === pref.personId &&
        other.date === pref.date &&
        other.type !== pref.type
    );
    if (opposite && pref.type === 'WANT') {
      issues.push({
        ruleId: 'PREF_SELF_CONFLICT',
        severity: 'ERROR',
        personId: p.id,
        person: pName,
        date: pref.date,
        message: `${pName} için ${formatDateTR(pref.date)} tarihinde hem 'Nöbet İstiyor' hem 'Nöbet İstemiyor' seçilmiş.`,
      });
    }

    if (pref.type === 'DONT_WANT') {
      const hasFixed = data.fixedSRC.some(
        (f) =>
          f.personId === p.id &&
          f.date === pref.date &&
          doesShiftOverlapDontWant(
            {
              hours:
                isClassicWorkerDriverMode(data.settings) &&
                isWorkerDriverWorkday(f.date, data.settings) &&
                f.hours === 24
                  ? 16
                  : f.hours,
              startTime:
                isClassicWorkerDriverMode(data.settings) &&
                isWorkerDriverWorkday(f.date, data.settings) &&
                f.hours === 24
                  ? '17:00'
                  : f.startTime,
            },
            pref
          )
      );
      if (hasFixed) {
        issues.push({
          ruleId: 'PREF_CONFLICTS_FIXED_SRC',
          severity: 'ERROR',
          personId: p.id,
          person: pName,
          date: pref.date,
          message: `${pName} - ${formatDateTR(pref.date)} tarihinde (${formatDontWantCompactSlot(pref)}) nöbet istemiyor, ancak aynı günde/saatte sabit SRC görevi bulunuyor.`,
        });
      }
      const fixedEsYsp = getPersonFixedEsYspOnDate(p.id, pref.date, data);
      if (
        fixedEsYsp &&
        doesShiftOverlapDontWant(
          { hours: fixedEsYsp.hours, startTime: fixedEsYsp.startTime },
          pref
        )
      ) {
        issues.push({
          ruleId: 'PREF_CONFLICTS_FIXED_ES_YSP',
          severity: 'ERROR',
          personId: p.id,
          person: pName,
          date: pref.date,
          role: fixedEsYsp.role,
          message: `${pName} - ${formatDateTR(pref.date)} tarihinde (${formatDontWantCompactSlot(pref)}) nöbet istemiyor, ancak aynı günde/saatte sabit ${fixedEsYsp.role === 'ES' ? 'E.S.' : 'YSP'} (${formatFixedShiftLabel(fixedEsYsp.hours, fixedEsYsp.startTime, fixedEsYsp.endTime)}) görevi bulunuyor.`,
        });
      }
      if (isFullDayDontWant(pref)) {
        const leaveMandInfo = getPersonLeaveMandatoryDutyInfo(p.id, pref.date, data);
        if (leaveMandInfo.isMandatoryReturnDuty) {
          issues.push({
            ruleId: 'PREF_DONT_WANT_ON_LEAVE_RETURN_DAY',
            severity: 'ERROR',
            personId: p.id,
            person: pName,
            date: pref.date,
            message: `${pName} - ${formatDateTR(pref.date)} tarihinde nöbet istemiyor, ancak yıllık izin bitimi (işe dönüş günü) olduğu için ${formatDateTR(pref.date)} tarihinde mutlaka nöbeti olmalıdır.`,
          });
        }
      }
    }

    if (pref.type === 'WANT') {
      if (isPersonOnLeave(p.id, pref.date, data)) {
        issues.push({
          ruleId: 'PREF_WANT_ON_LEAVE',
          severity: 'ERROR',
          personId: p.id,
          person: pName,
          date: pref.date,
          message: `${pName} - ${formatDateTR(pref.date)} tarihinde nöbet istiyor ancak bu tarihte yıllık izinde görünüyor.`,
        });
      }
      const prefPreLeave = isDayBeforeLeaveStart(p.id, pref.date, data);
      if (prefPreLeave.isBeforeLeave && pref.hours && doesShiftCrossMidnight(pref.hours, pref.startTime)) {
        issues.push({
          ruleId: 'PREF_WANT_BEFORE_LEAVE_MIDNIGHT',
          severity: 'ERROR',
          personId: p.id,
          person: pName,
          date: pref.date,
          message: `${pName} - ${formatDateTR(pref.date)} tarihinde ${pref.hours} saatlik geceye sarkan nöbet istiyor ancak ertesi gün (${formatDateTR(prefPreLeave.leaveStartDate!)}) yıllık izni başlıyor. 00:00'dan sonra çalışamaz (gündüz 12 veya 8 saatlik nöbet istenebilir).`,
        });
      }
      if (isPersonInTraining(p.id, pref.date, data)) {
        issues.push({
          ruleId: 'PREF_WANT_ON_TRAINING',
          severity: 'ERROR',
          personId: p.id,
          person: pName,
          date: pref.date,
          message: `${pName} - ${formatDateTR(pref.date)} tarihinde nöbet istiyor ancak bu tarihte eğitimde görünüyor.`,
        });
      }
      if (
        isDayBeforeTrainingStart(p.id, pref.date, data) &&
        pref.hours &&
        doesShiftCrossMidnight(pref.hours, pref.startTime)
      ) {
        issues.push({
          ruleId: 'PREF_WANT_BEFORE_TRAINING',
          severity: 'ERROR',
          personId: p.id,
          person: pName,
          date: pref.date,
          message: `${pName} - ${formatDateTR(pref.date)} tarihinde ${pref.hours} saatlik geceye sarkan nöbet istiyor ancak ertesi gün eğitimi başlıyor. 00:00'dan sonra çalışamaz (gündüz 12 veya 8 saatlik nöbet istenebilir).`,
        });
      }
    }
  }

  // 6. Per-person mandatory days (PreviousDuty + FixedSRC + FixedES/YSP + WANT) real-time chronological check
  for (const person of data.personnel) {
    const mandatoryItemsByDay = new Map<
      number,
      Array<{ date: string; hours: 24 | 16 | 12 | 8; startTime?: string; source: string }>
    >();
    const addMandatoryItem = (
      dIdx: number,
      item: { date: string; hours: 24 | 16 | 12 | 8; startTime?: string; source: string }
    ) => {
      const list = mandatoryItemsByDay.get(dIdx) || [];
      list.push(item);
      mandatoryItemsByDay.set(dIdx, list);
    };

    for (const prev of data.previousDuties) {
      if (prev.personId !== person.id) continue;
      const dIdx = getDayIndexRelative(prev.date, year, month);
      addMandatoryItem(dIdx, {
        date: prev.date,
        hours: prev.hours,
        startTime: prev.startTime,
        source: 'Önceki Ay Nöbeti',
      });
    }

    for (const fsrc of data.fixedSRC) {
      if (fsrc.personId !== person.id) continue;
      const dIdx = getDayIndexRelative(fsrc.date, year, month);
      const adaptWorker =
        isClassicWorkerDriverMode(data.settings) &&
        isWorkerDriverWorkday(fsrc.date, data.settings) &&
        fsrc.hours === 24;
      addMandatoryItem(dIdx, {
        date: fsrc.date,
        hours: adaptWorker ? 16 : fsrc.hours,
        startTime: adaptWorker ? '17:00' : fsrc.startTime,
        source: 'Sabit SRC',
      });
    }

    for (const wm of data.workModels) {
      if (wm.personId !== person.id || !wm.date || !wm.role || !wm.hours) continue;
      const dIdx = getDayIndexRelative(wm.date, year, month);
      addMandatoryItem(dIdx, {
        date: wm.date,
        hours: wm.hours,
        startTime: wm.startTime,
        source: `Sabit ${wm.role === 'ES' ? 'E.S.' : 'YSP'}`,
      });
    }

    for (const pref of data.preferences) {
      if (pref.personId !== person.id || pref.type !== 'WANT') continue;
      const dIdx = getDayIndexRelative(pref.date, year, month);
      if (!mandatoryItemsByDay.has(dIdx)) {
        const wm = getPersonWorkModelOnDate(person.id, pref.date, data);
        const isDaytimeOnly =
          isDayBeforeLeaveStart(person.id, pref.date, data).isBeforeLeave ||
          isDayBeforeTrainingStart(person.id, pref.date, data);
        const h: 24 | 16 | 12 | 8 = pref.hours
          ? pref.hours
          : isDaytimeOnly
          ? 12
          : wm === '8'
          ? 8
          : wm === '12'
          ? 12
          : wm === '16'
          ? 16
          : 24;
        addMandatoryItem(dIdx, {
          date: pref.date,
          hours: h,
          startTime: pref.startTime || (isDaytimeOnly ? '09:00' : undefined),
          source: 'Nöbet İstiyor',
        });
      }
    }

    for (const lv of data.leaves) {
      if (lv.personId !== person.id) continue;
      const lvReturnIdx = getDayIndexRelative(lv.returnDate, year, month);
      if (lvReturnIdx >= 1 && lvReturnIdx <= daysInMonth && !mandatoryItemsByDay.has(lvReturnIdx)) {
        const retDate = makeDateStr(year, month, lvReturnIdx);
        if (
          !isPersonOnLeave(person.id, retDate, data) &&
          !isPersonInTraining(person.id, retDate, data)
        ) {
          addMandatoryItem(lvReturnIdx, {
            date: retDate,
            hours: 24,
            source: 'Yıllık İzin Bitimi Zorunlu Nöbet',
          });
        }
      }
    }

    const sortedIndices = Array.from(mandatoryItemsByDay.keys()).sort((a, b) => a - b);
    const mandatoryIntervals: Array<ShiftInterval & { source: string }> = [];
    for (const dIdx of sortedIndices) {
      const items = mandatoryItemsByDay.get(dIdx)!;
      if (items.length === 1) {
        const m = items[0];
        const { startHour, endHour, normalizedStartTime, normalizedEndTime } =
          computeShiftStartEndHours(dIdx, m.hours, m.startTime);
        mandatoryIntervals.push({
          personId: person.id,
          date: m.date,
          dayIndex: dIdx,
          role: 'ES',
          hours: m.hours,
          startTime: normalizedStartTime,
          endTime: normalizedEndTime,
          startHour,
          endHour,
          isSupport: false,
          source: m.source,
        });
      } else {
        // Person has multiple non-overlapping fixed shifts on the same day (e.g. 8h E.S. + 16h SRC = 24h)
        const computed = items
          .map((m) => ({
            ...m,
            ...computeShiftStartEndHours(dIdx, m.hours, m.startTime),
          }))
          .sort((a, b) => a.startHour - b.startHour);
        const totalHours = Math.min(
          24,
          computed.reduce((acc, c) => acc + c.hours, 0)
        ) as 24 | 16 | 12 | 8;
        const first = computed[0];
        const last = computed[computed.length - 1];
        mandatoryIntervals.push({
          personId: person.id,
          date: first.date,
          dayIndex: dIdx,
          role: 'ES',
          hours: totalHours,
          startTime: first.normalizedStartTime,
          endTime: last.normalizedEndTime,
          startHour: first.startHour,
          endHour: last.endHour,
          isSupport: false,
          source: computed.map((c) => c.source).join(' + '),
        });
      }
    }

    // Check real-time rest & günaşırı rules among mandatory shifts
    let mandatoryEveryOtherCount = 0;
    for (let i = 0; i < mandatoryIntervals.length - 1; i++) {
      const m1 = mandatoryIntervals[i];
      const m2 = mandatoryIntervals[i + 1];

      const restCheck = checkRestViolation(m1, m2);
      if (restCheck.violated) {
        issues.push({
          ruleId: 'MANDATORY_REST_CONFLICT',
          severity: 'ERROR',
          personId: person.id,
          person: person.name,
          date: m2.date,
          message: `${formatDateTR(m2.date)} tarihinde ${person.name}'ya nöbet verilemiyor (${m2.source}). ${formatDateTR(m1.date)} tarihindeki ${m1.hours} saatlik nöbet (${m1.source}) nedeniyle gerekli ${restCheck.requiredRestHours} saatlik dinlenme süresi tamamlanmıyor (Mevcut dinlenme: ${Math.max(0, restCheck.actualRestHours)} saat).`,
        });
      }

      if (isEveryOtherDayPair(m1, m2)) {
        mandatoryEveryOtherCount++;
        if (person.avoidEveryOtherDay) {
          issues.push({
            ruleId: 'MANDATORY_AVOID_EVERY_OTHER_CONFLICT',
            severity: 'ERROR',
            personId: person.id,
            person: person.name,
            date: m2.date,
            message: `${person.name} için ‘Günaşırı Çalışmasın’ kısıtı nedeniyle ${formatDateTR(m2.date)} tarihinde geçerli atama bulunamadı (${formatDateTR(m1.date)} tarihindeki ${m1.source} ve ${formatDateTR(m2.date)} tarihindeki ${m2.source} günaşırı oluşturuyor).`,
          });
        }
        // Check if m2 and the next mandatory shift m3 also form a consecutive günaşırı
        if (i + 2 < mandatoryIntervals.length) {
          const m3 = mandatoryIntervals[i + 2];
          if (isEveryOtherDayPair(m2, m3)) {
            issues.push({
              ruleId: 'MANDATORY_EVERY_OTHER_POST_REST',
              severity: 'ERROR',
              personId: person.id,
              person: person.name,
              date: m3.date,
              message: `${person.name} - ${formatDateTR(m1.date)}, ${formatDateTR(m2.date)} ve ${formatDateTR(m3.date)} tarihlerinde üst üste (zincirleme) günaşırı nöbet tutulamaz.`,
            });
          }
        }
      }
    }

    if (mandatoryEveryOtherCount > 3) {
      issues.push({
        ruleId: 'MANDATORY_MAX_EVERY_OTHER_3',
        severity: 'ERROR',
        personId: person.id,
        person: person.name,
        message: `${person.name} için girilen sabit görev ve nöbet istekleri toplam ${mandatoryEveryOtherCount} günaşırı oluşturuyor. Bir personel ayda maksimum 3 günaşırı yapabilir.`,
      });
    }

    // Check if full-day DONT_WANT preferences create >= 10 consecutive empty days (when not on leave/training)
    let consecutiveBlockedIdleDays = 0;
    for (const dStr of monthDates) {
      if (
        isPersonOnLeave(person.id, dStr, data) ||
        isDayBeforeLeaveStart(person.id, dStr, data).isBeforeLeave ||
        isPersonInTraining(person.id, dStr, data) ||
        isDayBeforeTrainingStart(person.id, dStr, data)
      ) {
        consecutiveBlockedIdleDays = 0;
        continue;
      }
      const dontWant = data.preferences.some(
        (pr) =>
          pr.personId === person.id &&
          pr.date === dStr &&
          pr.type === 'DONT_WANT' &&
          isFullDayDontWant(pr)
      );
      if (dontWant) {
        consecutiveBlockedIdleDays++;
        if (consecutiveBlockedIdleDays >= 10) {
          issues.push({
            ruleId: 'DONT_WANT_EXCEEDS_MAX_GAP_9',
            severity: 'ERROR',
            personId: person.id,
            person: person.name,
            date: dStr,
            message: `${person.name} için girilen 'Nöbet İstemiyor' tercihleri kesintisiz ${consecutiveBlockedIdleDays} boş gün oluşturuyor. İki nöbet arasında maksimum 9 boş gün olabilir.`,
          });
          break;
        }
      } else {
        consecutiveBlockedIdleDays = 0;
      }
    }

    // Check if DONT_WANT preferences block all 4 days immediately before an annual leave (violating max 3 empty days before leave)
    const hasPrevDutiesForPerson = data.previousDuties.some((pd) => pd.personId === person.id);
    const prevDutyDayIndices = new Set(
      data.previousDuties
        .filter((pd) => pd.personId === person.id)
        .map((pd) => getDayIndexRelative(pd.date, year, month))
    );
    for (const lv of data.leaves) {
      if (lv.personId !== person.id) continue;
      const lvStartIdx = getDayIndexRelative(lv.startDate, year, month);
      if (lvStartIdx < 1 || lvStartIdx > daysInMonth) continue;
      let blockedCount = 0;
      for (let dIdx = lvStartIdx - 1; dIdx >= lvStartIdx - 4; dIdx--) {
        if (prevDutyDayIndices.has(dIdx)) break;
        if (dIdx < 1) {
          if (!hasPrevDutiesForPerson) break;
          blockedCount++;
          continue;
        }
        const dStr = makeDateStr(year, month, dIdx);
        if (isPersonOnLeave(person.id, dStr, data) || isPersonInTraining(person.id, dStr, data)) {
          break;
        }
        const hasFullDontWant = data.preferences.some(
          (pr) =>
            pr.personId === person.id &&
            pr.date === dStr &&
            pr.type === 'DONT_WANT' &&
            isFullDayDontWant(pr)
        );
        const hasMandatoryOnDay = mandatoryItemsByDay.has(dIdx);
        if (!hasMandatoryOnDay && hasFullDontWant) {
          blockedCount++;
        } else {
          break;
        }
      }
      if (blockedCount >= 4) {
        issues.push({
          ruleId: 'DONT_WANT_EXCEEDS_PRE_LEAVE_MAX_3_EMPTY',
          severity: 'ERROR',
          personId: person.id,
          person: person.name,
          date: lv.startDate,
          message: `${person.name} için girilen 'Nöbet İstemiyor' tercihleri ${formatDateTR(lv.startDate)} tarihinde başlayan yıllık izinden önceki 4 günü de kapatıyor. Yıllık izinden önce maksimum 3 gün boşluk olabilir.`,
        });
      }
    }
  }

  // 7. Day-by-day availability check (ensuring each day has eligible ES, YSP, SRC and not >3 mandatory 24h requests)
  for (let d = 1; d <= daysInMonth; d++) {
    const dateStr = makeDateStr(year, month, d);

    // Check how many people have mandatory shifts (WANT, FixedSRC, Pre-Leave 4th day, or Leave Return day) on dateStr
    const wantPeople = data.preferences
      .filter((pr) => pr.date === dateStr && pr.type === 'WANT')
      .map((pr) => pr.personId);
    const fixedSrcPeople = data.fixedSRC
      .filter((f) => f.date === dateStr)
      .map((f) => f.personId);
    const leaveMandatoryPeople = data.personnel
      .filter((p) => {
        const info = getPersonLeaveMandatoryDutyInfo(p.id, dateStr, data);
        return info.isMandatoryPreLeaveDuty || info.isMandatoryReturnDuty;
      })
      .map((p) => p.id);
    const mandatoryUniqueIds = Array.from(
      new Set([...wantPeople, ...fixedSrcPeople, ...leaveMandatoryPeople])
    );

    // Check if mandatory people on dateStr can fit into (ES, YSP, SRC)
    const allHave24h = mandatoryUniqueIds.every((pid) => {
      const wm = getPersonWorkModelOnDate(pid, dateStr, data);
      return !wm || wm === '24';
    });
    if (mandatoryUniqueIds.length > 3 && allHave24h) {
      const names = mandatoryUniqueIds.map((id) => personMap.get(id)?.name || id).join(', ');
      issues.push({
        ruleId: 'TOO_MANY_MANDATORY_ON_DAY',
        severity: 'ERROR',
        date: dateStr,
        message: `${formatDateTR(dateStr)} tarihinde ${mandatoryUniqueIds.length} personel (${names}) 24 saatlik nöbet istiyor/sabitlenmiş, ancak günde yalnızca 3 kişilik (1 E.S., 1 YSP, 1 SRC) ekip oluşturulabilir.`,
      });
    }

    // Check available personnel on dateStr (not on leave, not in training, not day-before-training, not full-day DONT_WANT, not resting from previous day mandatory 24h)
    const prevDateStr = d === 1
      ? (() => {
          const prevM = month === 1 ? 12 : month - 1;
          const prevY = month === 1 ? year - 1 : year;
          return makeDateStr(prevY, prevM, getDaysInMonth(prevY, prevM));
        })()
      : makeDateStr(year, month, d - 1);

    const availablePeople = data.personnel.filter((p) => {
      if (isPersonOnLeave(p.id, dateStr, data)) return false;
      if (isPersonInTraining(p.id, dateStr, data)) return false;
      const dontWant = data.preferences.some(
        (pr) =>
          pr.personId === p.id &&
          pr.date === dateStr &&
          pr.type === 'DONT_WANT' &&
          isFullDayDontWant(pr)
      );
      if (dontWant) return false;

      // Did this person have a mandatory 24h shift on prevDateStr?
      const workedPrev24 =
        data.previousDuties.some((pd) => pd.personId === p.id && pd.date === prevDateStr && pd.hours >= 16) ||
        data.fixedSRC.some((f) => f.personId === p.id && f.date === prevDateStr && f.hours >= 16) ||
        data.preferences.some((pr) => pr.personId === p.id && pr.date === prevDateStr && pr.type === 'WANT');
      if (workedPrev24) return false;

      return true;
    });

    const availES = availablePeople.filter((p) => canTitleBeES(p.title) && p.canES);
    const availYSP = availablePeople.filter((p) => p.canYSP);
    const availSRC = availablePeople.filter((p) => p.canSRC);

    if (availES.length === 0) {
      issues.push({
        ruleId: 'DAY_NO_AVAILABLE_ES',
        severity: 'ERROR',
        date: dateStr,
        role: 'ES',
        message: `${formatDateTR(dateStr)} tarihinde izin, eğitim, dinlenme ve 'Nöbet İstemiyor' kısıtları nedeniyle görev alabilecek hiçbir E.S. (AABT / ATT 4 Modül) personel kalmadı.`,
      });
    }
    if (availYSP.length === 0) {
      issues.push({
        ruleId: 'DAY_NO_AVAILABLE_YSP',
        severity: 'ERROR',
        date: dateStr,
        role: 'YSP',
        message: `${formatDateTR(dateStr)} tarihinde izin, eğitim, dinlenme ve 'Nöbet İstemiyor' kısıtları nedeniyle görev alabilecek hiçbir YSP personeli kalmadı.`,
      });
    }
    if (availSRC.length === 0) {
      issues.push({
        ruleId: 'DAY_NO_AVAILABLE_SRC',
        severity: 'ERROR',
        date: dateStr,
        role: 'SRC',
        message: `${formatDateTR(dateStr)} tarihinde izin, eğitim, dinlenme ve 'Nöbet İstemiyor' kısıtları nedeniyle görev alabilecek hiçbir SRC personeli kalmadı.`,
      });
    }
  }

  // 8. Validate Conflict Pairs against overlapping mandatory/fixed/wanted duties
  if (data.conflictPairs && data.conflictPairs.length > 0) {
    const getMandatorySegsForPersonOnDay = (pid: string, dateStr: string): AssignmentSegment[] => {
      const segs: AssignmentSegment[] = [];
      for (const f of data.fixedSRC) {
        if (f.personId === pid && f.date === dateStr) {
          segs.push({
            personId: pid,
            role: 'SRC',
            hours: f.hours,
            startTime: (f.startTime as '09:00' | '17:00' | '21:00') || '09:00',
            endTime: (f.endTime as '09:00' | '17:00' | '21:00') || '09:00',
            isSupport: false,
          });
        }
      }
      for (const wm of data.workModels) {
        if (wm.personId === pid && wm.date === dateStr && wm.role && wm.hours) {
          segs.push({
            personId: pid,
            role: wm.role,
            hours: wm.hours,
            startTime: (wm.startTime as '09:00' | '17:00' | '21:00') || '09:00',
            endTime: (wm.endTime as '09:00' | '17:00' | '21:00') || '09:00',
            isSupport: false,
          });
        }
      }
      for (const pr of data.preferences) {
        if (pr.personId === pid && pr.date === dateStr && pr.type === 'WANT') {
          if (segs.length === 0) {
            segs.push({
              personId: pid,
              role: 'ES',
              hours: pr.hours || 24,
              startTime: pr.startTime || '09:00',
              endTime: pr.endTime || '09:00',
              isSupport: false,
            });
          }
        }
      }
      const lvInfo = getPersonLeaveMandatoryDutyInfo(pid, dateStr, data);
      if ((lvInfo.isMandatoryPreLeaveDuty || lvInfo.isMandatoryReturnDuty) && segs.length === 0) {
        segs.push({
          personId: pid,
          role: 'ES',
          hours: 24,
          startTime: '09:00',
          endTime: '09:00',
          isSupport: false,
        });
      }
      return segs;
    };

    const sortedPairs = getSortedNormalizedConflictPairs(data.conflictPairs);
    for (const cp of sortedPairs) {
      const p1Name = personMap.get(cp.person1)?.name || cp.person1;
      const p2Name = personMap.get(cp.person2)?.name || cp.person2;
      const overlapDates: string[] = [];

      for (let d = 1; d <= daysInMonth; d++) {
        const dateStr = makeDateStr(year, month, d);
        const s1 = getMandatorySegsForPersonOnDay(cp.person1, dateStr);
        if (s1.length === 0) continue;
        const s2 = getMandatorySegsForPersonOnDay(cp.person2, dateStr);
        if (s2.length === 0) continue;
        if (arePersonsWorkingTogetherOnDay(cp.person1, cp.person2, [...s1, ...s2], d)) {
          overlapDates.push(dateStr);
        }
      }

      if (cp.mode === 'NEVER' && overlapDates.length > 0) {
        issues.push({
          ruleId: 'PRECHECK_CONFLICT_PAIR_NEVER',
          severity: 'ERROR',
          personId: cp.person1,
          person: `${p1Name} & ${p2Name}`,
          date: overlapDates[0],
          message: `${p1Name} ile ${p2Name} için "Birlikte Nöbet Hiç Olmasın" seçilmiş, ancak ${overlapDates
            .map((d) => formatDateTR(d))
            .join(', ')} tarihinde her iki personelin de zorunlu/sabit/istek nöbeti çakışmaktadır.`,
        });
      } else if (cp.mode === 'LIMITED' && overlapDates.length > cp.maxTogether) {
        issues.push({
          ruleId: 'PRECHECK_CONFLICT_PAIR_MAX_EXCEEDED',
          severity: 'ERROR',
          personId: cp.person1,
          person: `${p1Name} & ${p2Name}`,
          date: overlapDates[cp.maxTogether],
          message: `${p1Name} ile ${p2Name} için "En Fazla ${cp.maxTogether} Birlikte Nöbet" seçilmiş, ancak ${overlapDates.length} günde (${overlapDates
            .map((d) => formatDateTR(d))
            .join(', ')}) her iki personelin de zorunlu/sabit/istek nöbeti çakışmaktadır.`,
        });
      }
    }
  }

  return issues;
}
