import {
  AssignmentSegment,
  canTitleBeES,
  computePersonMonthlyLeaveDeduction,
  DailyAssignment,
  doesShiftOverlapDontWant,
  doIntraDayShiftsOverlap,
  formatDateTR,
  formatMonthYearTR,
  getDaysInMonth,
  getDualWorkerDriverMonthStats,
  getDualWorkerDriverShiftPair,
  getWorkerDriverMonthStats,
  isClassicWorkerDriverMode,
  isDualWorkerDriverMode,
  isFullDayDontWant,
  isWorkerDriverCompleteTo24Enabled,
  isWorkerDriverId,
  isWorkerDriverWorkday,
  makeDateStr,
  OvertimeBalanceResult,
  OvertimeSplitCap,
  OvertimeSplitDetail,
  parseDateStr,
  Person,
  PersonMonthlySummary,
  Preference,
  RoleType,
  ScheduleAlternative,
  ScheduleResult,
  ScheduleSuggestion,
  StationWorkspaceData,
  ValidationIssue,
  WeekendBalancePersonStat,
  WeekendBalanceResult,
  WORKER_DRIVER_ID,
  WorkModel,
} from '../types/models';
import {
  arePersonsWorkingTogetherOnDay,
  checkStrictEligibility,
  computeMonthlySummaries,
  computeShiftStartEndHours,
  doesShiftCrossMidnight,
  getDayIndexRelative,
  getPersonWorkModelOnDate,
  getRequiredRestHours,
  getSortedNormalizedConflictPairs,
  isDayBeforeLeaveStart,
  isDayBeforeTrainingStart,
  isDriver24hCompletionSegment,
  isPersonInTraining,
  isPersonOnLeave,
  isUserFixedSegmentOnDate,
  NormalizedConflictPair,
  runFinalValidator,
  validate24HourPriorityAndSplits,
  validateCoreScheduleRules,
  validateMinimumRequiredHours,
  validatePreGenerationInputs,
} from './ruleEngine';

interface PersonDynamicState {
  personId: string;
  lastShiftEndHour: number;
  lastShiftHours: 24 | 16 | 12 | 8;
  last24hDayIndex: number;
  everyOtherCount: number;
  lockedEmptyUntilDay: number;
  idleDaysCount: number;
  lastActiveOrExemptDayIndex: number;
  totalHours: number;
  esCount: number;
  yspCount: number;
  srcCount: number;
  shiftCount: number;
  supportCount: number;
}

interface PrecomputedPersonMeta {
  person: Person;
  leaveDays: Set<number>;
  dayBeforeLeaveStarts: Set<number>;
  leaveDeductedHours: number;
  effectiveRequiredHours: number;
  stationTargetHours: number;
  min24ShiftsFloor: number;
  futureAvailDaysAfter: number[];
  trainingDays: Set<number>;
  dayBeforeTrainingStarts: Set<number>;
  wantDays: Set<number>;
  wantSpecs: Map<number, { hours: 24 | 16 | 12 | 8; startTime?: string; endTime?: string }>;
  dontWantDays: Set<number>; // Full-day (24h) DONT_WANT days
  partialDontWantSpecs: Map<number, Preference[]>; // Partial-day (<24h) DONT_WANT preferences by dayIndex
  fixedSrcDays: Map<number, { hours: 24 | 16 | 12 | 8; startTime?: string; endTime?: string }>;
  fixedEsYspDays: Map<number, WorkModel>;
  mandatoryDays: Set<number>; // union of wantDays, fixedSrcDays, fixedEsYspDays, and mandatory leave days
  mandatoryEveryOtherCount: number;
  leaveStartDays: number[];
  hasPreviousDuties: boolean;
  futureMandatoryHoursAfter: number[];
  nextResetDayAfter: number[];
}

function buildPrecomputedMeta(
  data: StationWorkspaceData,
  daysInMonth: number
): Map<string, PrecomputedPersonMeta> {
  const { year, month, requiredHours } = data.settings;
  const map = new Map<string, PrecomputedPersonMeta>();

  for (const p of data.personnel) {
    const leaveDays = new Set<number>();
    const dayBeforeLeaveStarts = new Set<number>();
    const trainingDays = new Set<number>();
    const dayBeforeTrainingStarts = new Set<number>();
    const wantDays = new Set<number>();
    const wantSpecs = new Map<
      number,
      { hours: 24 | 16 | 12 | 8; startTime?: string; endTime?: string }
    >();
    const dontWantDays = new Set<number>();
    const partialDontWantSpecs = new Map<number, Preference[]>();
    const fixedSrcDays = new Map<
      number,
      { hours: 24 | 16 | 12 | 8; startTime?: string; endTime?: string }
    >();
    const fixedEsYspDays = new Map<number, WorkModel>();
    const mandatoryDays = new Set<number>();
    const leaveStartDays: number[] = [];

    for (let d = 1; d <= daysInMonth; d++) {
      const dStr = makeDateStr(year, month, d);
      if (isPersonOnLeave(p.id, dStr, data)) {
        leaveDays.add(d);
      }
      if (isDayBeforeLeaveStart(p.id, dStr, data).isBeforeLeave) {
        dayBeforeLeaveStarts.add(d);
      }
      if (isPersonInTraining(p.id, dStr, data)) {
        trainingDays.add(d);
      }
      if (isDayBeforeTrainingStart(p.id, dStr, data)) {
        dayBeforeTrainingStarts.add(d);
      }
    }

    const { leaveDeductedHours, effectiveRequiredHours } = computePersonMonthlyLeaveDeduction(
      p.id,
      data.leaves,
      year,
      month,
      requiredHours,
      p.targetHours
    );

    for (const lv of data.leaves) {
      if (lv.personId !== p.id) continue;
      const idx = getDayIndexRelative(lv.startDate, year, month);
      if (idx >= 1 && idx <= daysInMonth) {
        leaveStartDays.push(idx);
      }
      // Hard Rule: Annual leave return day (returnDate) MUST have a duty
      const retIdx = getDayIndexRelative(lv.returnDate, year, month);
      if (
        retIdx >= 1 &&
        retIdx <= daysInMonth &&
        !leaveDays.has(retIdx) &&
        !trainingDays.has(retIdx)
      ) {
        mandatoryDays.add(retIdx);
      }
    }

    for (const pref of data.preferences) {
      if (pref.personId !== p.id) continue;
      const idx = getDayIndexRelative(pref.date, year, month);
      if (idx < 1 || idx > daysInMonth) continue;
      if (pref.type === 'WANT') {
        wantDays.add(idx);
        if (pref.hours) {
          wantSpecs.set(idx, {
            hours: pref.hours,
            startTime: pref.startTime,
            endTime: pref.endTime,
          });
        }
        mandatoryDays.add(idx);
      } else {
        if (isFullDayDontWant(pref)) {
          dontWantDays.add(idx);
        } else {
          const list = partialDontWantSpecs.get(idx) || [];
          list.push(pref);
          partialDontWantSpecs.set(idx, list);
        }
      }
    }

    for (const fsrc of data.fixedSRC) {
      if (fsrc.personId !== p.id) continue;
      const idx = getDayIndexRelative(fsrc.date, year, month);
      if (idx < 1 || idx > daysInMonth) continue;
      const adaptForWorkerDriver =
        isClassicWorkerDriverMode(data.settings) &&
        isWorkerDriverWorkday(fsrc.date, data.settings) &&
        fsrc.hours === 24;
      fixedSrcDays.set(idx, {
        hours: adaptForWorkerDriver ? 16 : fsrc.hours,
        startTime: adaptForWorkerDriver ? '17:00' : fsrc.startTime,
        endTime: adaptForWorkerDriver ? '09:00' : fsrc.endTime,
      });
      mandatoryDays.add(idx);
    }

    for (const wm of data.workModels) {
      if (wm.personId !== p.id || !wm.date || !wm.role || !wm.hours) continue;
      const idx = getDayIndexRelative(wm.date, year, month);
      if (idx < 1 || idx > daysInMonth) continue;
      fixedEsYspDays.set(idx, wm);
      mandatoryDays.add(idx);
    }

    const futureAvailDaysAfter = new Array<number>(daysInMonth + 2).fill(0);
    let availRunning = 0;
    for (let d = daysInMonth; d >= 1; d--) {
      futureAvailDaysAfter[d - 1] = availRunning;
      if (
        !leaveDays.has(d) &&
        !trainingDays.has(d) &&
        !dontWantDays.has(d)
      ) {
        availRunning++;
      }
    }
    futureAvailDaysAfter[0] = availRunning;

    const futureMandatoryHoursAfter = new Array<number>(daysInMonth + 2).fill(0);
    let mandHoursRunning = 0;
    for (let d = daysInMonth; d >= 1; d--) {
      futureMandatoryHoursAfter[d] = mandHoursRunning;
      if (mandatoryDays.has(d)) {
        const dStr = makeDateStr(year, month, d);
        const wm = getPersonWorkModelOnDate(p.id, dStr, data);
        const fsrc = fixedSrcDays.get(d);
        const fes = fixedEsYspDays.get(d);
        const hrs =
          fsrc && fes && fes.hours
            ? Math.min(24, fsrc.hours + fes.hours)
            : fsrc
            ? fsrc.hours
            : fes && fes.hours
            ? fes.hours
            : wm && wm !== 'SPLIT'
            ? Number(wm)
            : 24;
        mandHoursRunning += hrs;
      }
    }
    futureMandatoryHoursAfter[0] = mandHoursRunning;

    const nextResetDayAfter = new Array<number>(daysInMonth + 2).fill(daysInMonth + 1);
    let nextReset = daysInMonth + 1;
    for (let d = daysInMonth; d >= 1; d--) {
      nextResetDayAfter[d] = nextReset;
      if (
        leaveDays.has(d) ||
        dayBeforeLeaveStarts.has(d) ||
        trainingDays.has(d) ||
        dayBeforeTrainingStarts.has(d) ||
        mandatoryDays.has(d)
      ) {
        nextReset = d;
      }
    }
    nextResetDayAfter[0] = nextReset;

    const blockedTrainingDaysCount = trainingDays.size + dayBeforeTrainingStarts.size;
    const maxRestBoundedHours = Math.max(0, Math.floor((availRunning + 1) / 3.5) * 24);
    const stationTargetHours =
      trainingDays.size > 0
        ? Math.min(
            effectiveRequiredHours,
            Math.max(0, effectiveRequiredHours - blockedTrainingDaysCount * 8),
            maxRestBoundedHours
          )
        : effectiveRequiredHours;

    const getMandatoryDayEstimatedHours = (dIdx: number): number => {
      const dStr = makeDateStr(year, month, dIdx);
      const dWm = getPersonWorkModelOnDate(p.id, dStr, data);
      const dFsrc = fixedSrcDays.get(dIdx);
      const dFes = fixedEsYspDays.get(dIdx);
      const dWant = wantSpecs.get(dIdx);
      if (dFsrc && dFes && dFes.hours) {
        return Math.min(24, dFsrc.hours + dFes.hours);
      }
      if (dFsrc) return dFsrc.hours;
      if (dFes && dFes.hours) return dFes.hours;
      if (dWant && dWant.hours) return dWant.hours;
      if (dayBeforeLeaveStarts.has(dIdx) || dayBeforeTrainingStarts.has(dIdx)) return 12;
      if (dWm && dWm !== 'SPLIT') return Number(dWm);
      return 24;
    };

    const sortedMand = Array.from(mandatoryDays).sort((a, b) => a - b);
    let mandatoryEveryOtherCount = 0;
    const prevDutyDayIndices = new Set(
      (data.previousDuties || [])
        .filter((pd) => pd.personId === p.id && pd.hours >= 16)
        .map((pd) => getDayIndexRelative(pd.date, year, month))
    );
    if (prevDutyDayIndices.has(-1) && mandatoryDays.has(1) && getMandatoryDayEstimatedHours(1) === 24) {
      mandatoryEveryOtherCount++;
    }
    if (prevDutyDayIndices.has(0) && mandatoryDays.has(2) && getMandatoryDayEstimatedHours(2) === 24) {
      mandatoryEveryOtherCount++;
    }
    for (let i = 0; i < sortedMand.length - 1; i++) {
      const d1 = sortedMand[i];
      const d2 = sortedMand[i + 1];
      if (d2 === d1 + 2 && getMandatoryDayEstimatedHours(d1) >= 16 && getMandatoryDayEstimatedHours(d2) === 24) {
        mandatoryEveryOtherCount++;
      }
    }

    map.set(p.id, {
      person: p,
      leaveDays,
      dayBeforeLeaveStarts,
      leaveDeductedHours,
      effectiveRequiredHours,
      stationTargetHours,
      min24ShiftsFloor: Math.floor(stationTargetHours / 24),
      futureAvailDaysAfter,
      trainingDays,
      dayBeforeTrainingStarts,
      wantDays,
      wantSpecs,
      dontWantDays,
      partialDontWantSpecs,
      fixedSrcDays,
      fixedEsYspDays,
      mandatoryDays,
      mandatoryEveryOtherCount,
      leaveStartDays,
      hasPreviousDuties: (data.previousDuties || []).some((pd) => pd.personId === p.id),
      futureMandatoryHoursAfter,
      nextResetDayAfter,
    });
  }

  // Determine if pure 24h shifts can satisfy ceil(stationTargetHours / 24) for each pool
  const allMetas = Array.from(map.values());
  const esYspCeilSum = allMetas
    .filter((m) => m.person.primaryPool === 'ES_YSP')
    .reduce((acc, m) => acc + Math.ceil(m.stationTargetHours / 24), 0);
  const srcCeilSum = allMetas
    .filter((m) => m.person.primaryPool === 'SRC')
    .reduce((acc, m) => acc + Math.ceil(m.stationTargetHours / 24), 0);
  const totalCeilSum = esYspCeilSum + srcCeilSum;

  const canAllReachCeil24 =
    totalCeilSum <= daysInMonth * 3 &&
    esYspCeilSum <= daysInMonth * 2 &&
    srcCeilSum <= daysInMonth;

  for (const m of allMetas) {
    const maxPhysicallyPossible =
      m.trainingDays.size > 0
        ? Math.max(0, Math.floor((m.futureAvailDaysAfter[0] + 1) / 3.5))
        : Math.max(0, Math.floor((m.futureAvailDaysAfter[0] + 1) / 2));
    const ceil24 = Math.ceil(m.stationTargetHours / 24);
    const floor24 = Math.floor(m.stationTargetHours / 24);
    if (canAllReachCeil24 || m.stationTargetHours % 24 === 0 || ceil24 <= 7) {
      m.min24ShiftsFloor = Math.min(maxPhysicallyPossible, ceil24);
    } else {
      m.min24ShiftsFloor = Math.min(maxPhysicallyPossible, floor24);
    }
  }

  return map;
}

function buildInitialStates(
  data: StationWorkspaceData
): Map<string, PersonDynamicState> {
  const { year, month } = data.settings;
  const states = new Map<string, PersonDynamicState>();

  for (const p of data.personnel) {
    const prevList = data.previousDuties
      .filter((pd) => pd.personId === p.id)
      .map((pd) => {
        const dIdx = getDayIndexRelative(pd.date, year, month);
        const interval = computeShiftStartEndHours(dIdx, pd.hours, pd.startTime);
        return { ...pd, dayIndex: dIdx, ...interval };
      })
      .sort((a, b) => a.startHour - b.startHour);

    let lastShiftEndHour = -10000;
    let lastShiftHours: 24 | 16 | 12 | 8 = 24;
    let last24hDayIndex = -100;
    let lockedEmptyUntilDay = -100;
    let idleDaysCount = 0;
    let lastActiveOrExemptDayIndex = -100;

    if (prevList.length > 0) {
      const last = prevList[prevList.length - 1];
      lastShiftEndHour = last.endHour;
      lastShiftHours = last.hours;
      lastActiveOrExemptDayIndex = last.dayIndex;
      idleDaysCount = Math.max(0, -last.dayIndex);

      // Only if the most recent shift was >= 16h (16h or 24h) can it form a günaşırı with a Day 1 or Day 2 24h shift
      if (last.hours >= 16) {
        last24hDayIndex = last.dayIndex;
        if (prevList.length >= 2 && last.hours === 24) {
          const prevPrev = prevList[prevList.length - 2];
          if (prevPrev.hours >= 16 && last.dayIndex === prevPrev.dayIndex + 2) {
            lockedEmptyUntilDay = last.dayIndex + 2;
          }
        }
      }
    }

    states.set(p.id, {
      personId: p.id,
      lastShiftEndHour,
      lastShiftHours,
      last24hDayIndex,
      everyOtherCount: 0,
      lockedEmptyUntilDay,
      idleDaysCount,
      lastActiveOrExemptDayIndex,
      totalHours: 0,
      esCount: 0,
      yspCount: 0,
      srcCount: 0,
      shiftCount: 0,
      supportCount: 0,
    });
  }

  return states;
}

function cloneStates(
  states: Map<string, PersonDynamicState>
): Map<string, PersonDynamicState> {
  const next = new Map<string, PersonDynamicState>();
  for (const [k, v] of states.entries()) {
    next.set(k, { ...v });
  }
  return next;
}

/**
 * Checks if person `personId` can legally take the proposed segment on day `dayIndex`
 * while respecting all hard rules and forward-checking lookahead constraints.
 */
function canAssignSegment(
  seg: AssignmentSegment,
  dayIndex: number,
  dateStr: string,
  state: PersonDynamicState,
  meta: PrecomputedPersonMeta,
  data: StationWorkspaceData,
  minimizeEveryOtherCap = 3,
  allowReluctantOvertime = false
): boolean {
  const p = meta.person;

  // 1. Competency & ATT restriction (AABT & ATT_4_MODUL can be E.S.)
  if (seg.role === 'ES') {
    if (!canTitleBeES(p.title) || !p.canES) return false;
  } else if (seg.role === 'YSP') {
    if (!p.canYSP) return false;
  } else if (seg.role === 'SRC') {
    if (!p.canSRC) return false;
  }

  // 2. Support minimum 12h rule (exempt when user explicitly fixed an 8h segment on this date)
  if (seg.isSupport && seg.hours < 12 && !isUserFixedSegmentOnDate(seg, dateStr, data)) {
    return false;
  }

  // 3. Leave, Training, DONT_WANT
  if (meta.leaveDays.has(dayIndex)) return false;
  if (meta.trainingDays.has(dayIndex)) return false;
  if (meta.dontWantDays.has(dayIndex)) return false;
  const partialDws = meta.partialDontWantSpecs.get(dayIndex);
  if (partialDws && partialDws.some((pr) => doesShiftOverlapDontWant(seg, pr))) {
    return false;
  }

  // 4. Day immediately before annual leave or training starts:
  // Cannot work night-crossing shifts extending past 00:00 (24h, 16h night, 12h night).
  // Daytime shifts finishing by 00:00 (12h day 09:00–21:00, 8h day 09:00–17:00) ARE allowed!
  if (
    (meta.dayBeforeLeaveStarts.has(dayIndex) || meta.dayBeforeTrainingStarts.has(dayIndex)) &&
    doesShiftCrossMidnight(seg.hours, seg.startTime)
  ) {
    return false;
  }

  // 5 & 5B. If person has a FixedSRC and/or Fixed ES/YSP on this day:
  // - If BOTH exist on the same day (non-overlapping, e.g. 8h E.S. + 16h SRC), allow each segment for its respective fixed role.
  // - If ONLY FixedSRC exists, person can only work that FixedSRC role, hours & startTime on this day.
  // - If ONLY Fixed ES/YSP exists, person can only work that fixed ES/YSP role, hours & startTime on this day.
  const fixedSrcToday = meta.fixedSrcDays.get(dayIndex);
  const fixedEsYspToday = meta.fixedEsYspDays.get(dayIndex);
  if (fixedSrcToday && fixedEsYspToday) {
    if (seg.role === 'SRC') {
      if (
        seg.hours !== fixedSrcToday.hours ||
        (fixedSrcToday.startTime && seg.startTime !== fixedSrcToday.startTime)
      ) {
        return false;
      }
    } else if (seg.role === fixedEsYspToday.role) {
      if (
        seg.hours !== fixedEsYspToday.hours ||
        (fixedEsYspToday.startTime && seg.startTime !== fixedEsYspToday.startTime)
      ) {
        return false;
      }
    } else {
      return false;
    }
  } else if (fixedSrcToday) {
    if (
      seg.role !== 'SRC' ||
      seg.hours !== fixedSrcToday.hours ||
      (fixedSrcToday.startTime && seg.startTime !== fixedSrcToday.startTime)
    ) {
      return false;
    }
  } else if (fixedEsYspToday) {
    if (
      seg.role !== fixedEsYspToday.role ||
      seg.hours !== fixedEsYspToday.hours ||
      (fixedEsYspToday.startTime && seg.startTime !== fixedEsYspToday.startTime)
    ) {
      return false;
    }
  }

  // 5C. If person has a WANT preference with specific hours/startTime on this day, enforce it
  if (meta.wantSpecs.has(dayIndex) && !(fixedSrcToday && fixedEsYspToday)) {
    const ws = meta.wantSpecs.get(dayIndex)!;
    if (
      seg.hours !== ws.hours ||
      (ws.startTime && seg.startTime !== ws.startTime)
    ) {
      return false;
    }
  }

  // 6. Work model check
  const wm = getPersonWorkModelOnDate(p.id, dateStr, data);
  if (wm) {
    if (wm === 'SPLIT') {
      if (seg.hours === 24) return false;
    } else {
      if (seg.hours !== Number(wm)) return false;
    }
  }

  // 7. Real-time Rest rule check
  // When person has BOTH FixedSRC and Fixed ES/YSP on `dayIndex`, compute combined day interval for rest & günaşırı checks
  const { startHour: segStartHour, endHour: segEndHour } = computeShiftStartEndHours(
    dayIndex,
    seg.hours,
    seg.startTime
  );
  let effectiveStartHour = segStartHour;
  let effectiveEndHour = segEndHour;
  let effectiveDayHours: 24 | 16 | 12 | 8 = seg.hours;
  if (fixedSrcToday && fixedEsYspToday && fixedEsYspToday.hours) {
    const intSrc = computeShiftStartEndHours(
      dayIndex,
      fixedSrcToday.hours,
      fixedSrcToday.startTime
    );
    const intEs = computeShiftStartEndHours(
      dayIndex,
      fixedEsYspToday.hours,
      fixedEsYspToday.startTime
    );
    effectiveStartHour = Math.min(intSrc.startHour, intEs.startHour);
    effectiveEndHour = Math.max(intSrc.endHour, intEs.endHour);
    effectiveDayHours = Math.min(24, fixedSrcToday.hours + fixedEsYspToday.hours) as
      | 24
      | 16
      | 12
      | 8;
  }

  const reqRestPrev = getRequiredRestHours(state.lastShiftHours);
  if (effectiveStartHour - state.lastShiftEndHour < reqRestPrev) {
    return false;
  }

  // 8. Consecutive günaşırı prevention:
  // If person just completed a günaşırı (D-4 -> D-2 where D-2 was 24h), they cannot take another 24h shift on D (`lockedEmptyUntilDay`).
  // Note: A 16h shift on D after a 24h shift on D-2 is NOT a günaşırı (32h rest), and a 12h Day shift is <16h.
  if (dayIndex <= state.lockedEmptyUntilDay && effectiveDayHours === 24) {
    return false;
  }

  const getMandatoryDayHours = (dIdx: number): number => {
    const dStr = makeDateStr(data.settings.year, data.settings.month, dIdx);
    const dWm = getPersonWorkModelOnDate(p.id, dStr, data);
    const dFsrc = meta.fixedSrcDays.get(dIdx);
    const dFes = meta.fixedEsYspDays.get(dIdx);
    const dWant = meta.wantSpecs.get(dIdx);
    if (dFsrc && dFes && dFes.hours) {
      return Math.min(24, dFsrc.hours + dFes.hours);
    }
    if (dFsrc) return dFsrc.hours;
    if (dFes && dFes.hours) return dFes.hours;
    if (dWant && dWant.hours) return dWant.hours;
    if (dWm && dWm !== 'SPLIT') return Number(dWm);
    return 24;
  };

  // 9. Günaşırı creation check (applies when previous shift was >=16h on dayIndex - 2 and this shift is 24h)
  // Note: If this shift is 16h on dayIndex after a 24h or 16h shift on dayIndex - 2, it is NOT günaşırı (32h rest).
  if (
    effectiveDayHours === 24 &&
    state.lastShiftHours >= 16 &&
    state.last24hDayIndex === dayIndex - 2
  ) {
    // Hard Constraint 12: "GÜNAŞIRI ÇALIŞMASIN"
    if (p.avoidEveryOtherDay) {
      return false;
    }
    const isMandatoryPair =
      meta.mandatoryDays.has(dayIndex) &&
      (meta.mandatoryDays.has(dayIndex - 2) || dayIndex - 2 <= 0);
    const personAllowedEoCap = Math.min(3, meta.mandatoryEveryOtherCount + minimizeEveryOtherCap);
    if (
      !p.wantsEveryOtherDay &&
      (!isMandatoryPair || p.minimizeEveryOtherDay) &&
      state.everyOtherCount + 1 > personAllowedEoCap
    ) {
      return false;
    }
    if (state.everyOtherCount + 1 > 3) {
      return false;
    }
    // Lookahead: if we form a günaşırı on dayIndex, then dayIndex+1 requires 24h rest,
    // and dayIndex+2 cannot have another 24h mandatory shift (consecutive günaşırı).
    if (meta.mandatoryDays.has(dayIndex + 1)) {
      return false;
    }
    if (meta.mandatoryDays.has(dayIndex + 2)) {
      const plus2Hours = getMandatoryDayHours(dayIndex + 2);
      if (plus2Hours === 24) {
        return false;
      }
    }
  }

  // 10. Forward check against future mandatory shifts on dayIndex + 1, dayIndex + 2
  const reqRestThis = getRequiredRestHours(effectiveDayHours);
  const earliestNextStartHour = effectiveEndHour + reqRestThis;
  const nextDayStartHour = dayIndex * 24; // Day (dayIndex + 1) 09:00

  if (meta.mandatoryDays.has(dayIndex + 1) && earliestNextStartHour > nextDayStartHour) {
    const nextDateStr = makeDateStr(data.settings.year, data.settings.month, dayIndex + 1);
    const nextWm = getPersonWorkModelOnDate(p.id, nextDateStr, data);
    const nextFixedSrc = meta.fixedSrcDays.get(dayIndex + 1);
    const nextFixedEsYsp = meta.fixedEsYspDays.get(dayIndex + 1);
    if (nextFixedSrc && nextFixedEsYsp && nextFixedEsYsp.hours) {
      const int1 = computeShiftStartEndHours(
        dayIndex + 1,
        nextFixedSrc.hours,
        nextFixedSrc.startTime
      );
      const int2 = computeShiftStartEndHours(
        dayIndex + 1,
        nextFixedEsYsp.hours,
        nextFixedEsYsp.startTime
      );
      if (earliestNextStartHour > Math.min(int1.startHour, int2.startHour)) return false;
    } else if (nextFixedSrc) {
      const nextInt = computeShiftStartEndHours(
        dayIndex + 1,
        nextFixedSrc.hours,
        nextFixedSrc.startTime
      );
      if (earliestNextStartHour > nextInt.startHour) return false;
    } else if (nextFixedEsYsp) {
      const nextInt = computeShiftStartEndHours(
        dayIndex + 1,
        nextFixedEsYsp.hours!,
        nextFixedEsYsp.startTime
      );
      if (earliestNextStartHour > nextInt.startHour) return false;
    } else if (!nextWm || nextWm === '24' || nextWm === '8') {
      return false;
    }
  }

  // If this is a >=16h shift on dayIndex AND person has a mandatory 24h shift on dayIndex + 2 (with no shift on dayIndex + 1):
  // that will form a günaşırı on dayIndex + 2! (A 16h shift on dayIndex + 2 does NOT form a günaşırı.)
  if (
    effectiveDayHours >= 16 &&
    !meta.mandatoryDays.has(dayIndex + 1) &&
    meta.mandatoryDays.has(dayIndex + 2)
  ) {
    const plus2Hours = getMandatoryDayHours(dayIndex + 2);
    if (plus2Hours === 24) {
      if (p.avoidEveryOtherDay) {
        return false;
      }
      const isMandatoryPairForward =
        meta.mandatoryDays.has(dayIndex) && meta.mandatoryDays.has(dayIndex + 2);
      const personAllowedEoCapForward = Math.min(
        3,
        meta.mandatoryEveryOtherCount + minimizeEveryOtherCap
      );
      if (
        !p.wantsEveryOtherDay &&
        (!isMandatoryPairForward || p.minimizeEveryOtherDay) &&
        state.everyOtherCount + 1 > personAllowedEoCapForward
      ) {
        return false;
      }
      if (state.everyOtherCount + 1 > 3) {
        return false;
      }
      if (meta.mandatoryDays.has(dayIndex + 3)) {
        return false;
      }
    }
  }

  // 11. Strict No-Overtime Protection ("Fazla Mesai İstemiyor" / wantsOvertime === false):
  // - If the person has ALREADY reached (or is guaranteed via future mandatory leave-boundary / fixed shifts
  //   to reach) their `effectiveRequiredHours` (e.g. Ayşen Tuna = 88h, 4 mandatory shifts = 96h >= 88h),
  //   AND not working in the current open window until `nextResetDayAfter[dayIndex]` does NOT violate
  //   the 9-day maximum gap rule (`projectedIdleDays <= 9`), do NOT assign them any extra shift!
  // - Also, if today would be their FINAL non-mandatory shift needed to reach `effectiveRequiredHours`,
  //   avoid placing it so early in a long open window (`nextResetDayAfter - dayIndex > 10`) that the
  //   9-day gap rule would later force an unwanted extra shift at the end of the window.
  if (!allowReluctantOvertime && !p.wantsOvertime && !meta.mandatoryDays.has(dayIndex)) {
    const isWorkerDriverMin16Src =
      isClassicWorkerDriverMode(data.settings) &&
      p.primaryPool === 'SRC' &&
      Boolean(p.driverMin16Hours);
    const futureMandShifts = Math.ceil(meta.futureMandatoryHoursAfter[dayIndex] / 24);
    const committedHoursWithoutToday = isWorkerDriverMin16Src
      ? (state.shiftCount + futureMandShifts) * 24
      : state.totalHours + meta.futureMandatoryHoursAfter[dayIndex];
    const addedEffectiveHours = isWorkerDriverMin16Src ? 24 : seg.hours;
    const nextReset = meta.nextResetDayAfter[dayIndex];
    const projectedIdleDays = state.idleDaysCount + (nextReset - dayIndex);

    if (committedHoursWithoutToday >= meta.stationTargetHours) {
      if (projectedIdleDays <= 9) {
        return false;
      }
    } else if (
      committedHoursWithoutToday + addedEffectiveHours >= meta.stationTargetHours &&
      nextReset - dayIndex > 10 &&
      projectedIdleDays <= 19
    ) {
      const dMin = nextReset - 10;
      const dMax = dayIndex + (9 - state.idleDaysCount);
      let hasLaterSingleShiftDay = false;
      for (let d = Math.max(dayIndex + 1, dMin); d <= dMax; d++) {
        if (
          !meta.leaveDays.has(d) &&
          !meta.trainingDays.has(d) &&
          !meta.dontWantDays.has(d)
        ) {
          hasLaterSingleShiftDay = true;
          break;
        }
      }
      if (hasLaterSingleShiftDay) {
        return false;
      }
    }
  }

  return true;
}

/**
 * Applies a daily assignment to cloned states and runs whole-station forward lookahead checks
 * (Max 9 empty days, Pre-leave Max 3 empty days, Mandatory daily requests satisfied).
 */
function applyDayAndValidateLookahead(
  dayIndex: number,
  esSegs: AssignmentSegment[],
  yspSegs: AssignmentSegment[],
  srcSegs: AssignmentSegment[],
  states: Map<string, PersonDynamicState>,
  metaMap: Map<string, PrecomputedPersonMeta>,
  daysInMonth: number,
  workerDriverEnabled = false
): Map<string, PersonDynamicState> | null {
  const allSegs = [...esSegs, ...yspSegs, ...srcSegs].filter((s) => !isWorkerDriverId(s.personId));
  const workedIds = new Set<string>(allSegs.map((s) => s.personId));

  // 1. Check that no person has overlapping segments on the same day.
  // Note: A person may appear in BOTH ES/YSP and SRC on `dayIndex` ONLY when they have non-overlapping
  // shifts fixed on that day (e.g., 8h E.S. 09:00–17:00 + 16h SRC 17:00–09:00).
  if (workedIds.size < allSegs.length) {
    const segsByPerson = new Map<string, AssignmentSegment[]>();
    for (const s of allSegs) {
      const list = segsByPerson.get(s.personId) || [];
      list.push(s);
      segsByPerson.set(s.personId, list);
    }
    for (const [pid, pSegs] of segsByPerson.entries()) {
      if (pSegs.length <= 1) continue;
      if (pSegs.length > 2) return null;
      const [s1, s2] = pSegs;
      if (s1.role === s2.role || doIntraDayShiftsOverlap(s1, s2)) {
        return null;
      }
      const pMeta = metaMap.get(pid);
      // Only allow same-day dual-role (ES/YSP + SRC) when user explicitly fixed at least one or both on `dayIndex`
      if (
        !pMeta ||
        !(pMeta.fixedSrcDays.has(dayIndex) && pMeta.fixedEsYspDays.has(dayIndex))
      ) {
        return null;
      }
    }
  }

  // 2. Check that all personnel who had a mandatory request (WANT, FixedSRC, or Fixed ES/YSP) on `dayIndex` are present
  for (const [pid, meta] of metaMap.entries()) {
    if (meta.mandatoryDays.has(dayIndex) && !workedIds.has(pid)) {
      return null;
    }
    if (meta.fixedSrcDays.has(dayIndex) && !srcSegs.some((s) => s.personId === pid)) {
      return null;
    }
    if (meta.fixedEsYspDays.has(dayIndex)) {
      const fwm = meta.fixedEsYspDays.get(dayIndex)!;
      const roleSegs = fwm.role === 'ES' ? esSegs : yspSegs;
      if (!roleSegs.some((s) => s.personId === pid)) {
        return null;
      }
    }
  }

  const nextStates = cloneStates(states);

  // 3. Update states for every person and verify Max-9-Gap and Pre-Leave-3-Gap lookahead
  for (const [pid, meta] of metaMap.entries()) {
    const st = nextStates.get(pid)!;
    const personSegs = allSegs.filter((s) => s.personId === pid);

    if (personSegs.length > 0) {
      const totalDayHours = Math.min(
        24,
        personSegs.reduce((acc, s) => acc + s.hours, 0)
      ) as 24 | 16 | 12 | 8;
      let maxEndHour = -Infinity;
      for (const s of personSegs) {
        const { endHour } = computeShiftStartEndHours(dayIndex, s.hours, s.startTime);
        if (endHour > maxEndHour) maxEndHour = endHour;
      }
      if (totalDayHours >= 16) {
        if (totalDayHours === 24 && st.lastShiftHours >= 16 && st.last24hDayIndex === dayIndex - 2) {
          st.everyOtherCount += 1;
          st.lockedEmptyUntilDay = dayIndex + 2;
        }
        st.last24hDayIndex = dayIndex;
      } else {
        // A 12h or 8h shift breaks any 24h->24h günaşırı chain (e.g., Mehmet Çelik Oct 21 24h -> Oct 23 Day 12h -> Oct 24 24h)
        st.last24hDayIndex = -100;
      }
      st.lastShiftEndHour = maxEndHour;
      st.lastShiftHours = totalDayHours;
      st.idleDaysCount = 0;
      st.lastActiveOrExemptDayIndex = dayIndex;
      st.totalHours += totalDayHours;
      st.shiftCount += 1;
      for (const s of personSegs) {
        if (s.role === 'ES') st.esCount += 1;
        if (s.role === 'YSP') st.yspCount += 1;
        if (s.role === 'SRC') st.srcCount += 1;
        if (s.isSupport) st.supportCount += 1;
      }
    } else {
      // Did not work on dayIndex
      if (meta.leaveDays.has(dayIndex) || meta.trainingDays.has(dayIndex)) {
        st.lastActiveOrExemptDayIndex = dayIndex;
      }
      if (
        meta.leaveDays.has(dayIndex) ||
        meta.dayBeforeLeaveStarts.has(dayIndex) ||
        meta.trainingDays.has(dayIndex) ||
        meta.dayBeforeTrainingStarts.has(dayIndex)
      ) {
        st.idleDaysCount = 0;
      } else {
        st.idleDaysCount += 1;
        // Hard Rule 9: Max 9 empty days between shifts
        if (st.idleDaysCount >= 10) {
          return null;
        }

        // Lookahead: if consecutive future days (dayIndex+1, dayIndex+2...) are blocked by DONT_WANT or lockedEmptyUntilDay
        let forcedMoreIdle = 0;
        for (let fDay = dayIndex + 1; fDay <= daysInMonth; fDay++) {
          if (
            meta.leaveDays.has(fDay) ||
            meta.dayBeforeLeaveStarts.has(fDay) ||
            meta.trainingDays.has(fDay) ||
            meta.dayBeforeTrainingStarts.has(fDay)
          ) {
            break;
          }
          if (
            meta.dontWantDays.has(fDay) ||
            fDay <= st.lockedEmptyUntilDay
          ) {
            forcedMoreIdle++;
          } else {
            break;
          }
        }
        if (st.idleDaysCount + forcedMoreIdle >= 10) {
          return null;
        }
      }

      // Hard Rule: Max 3 empty days immediately before annual leave starts
      // (Within [lvStart - 4, lvStart - 1], the person must work at least one shift,
      // unless interrupted by another leave/training or missing prior-month history.)
      for (const lvStart of meta.leaveStartDays) {
        if (lvStart < 5 && !meta.hasPreviousDuties) continue;
        if (dayIndex === lvStart - 1) {
          if (st.lastActiveOrExemptDayIndex < lvStart - 4) {
            return null;
          }
        } else if (dayIndex === lvStart - 2) {
          if (
            st.lastActiveOrExemptDayIndex < lvStart - 4 &&
            (meta.dontWantDays.has(lvStart - 1) || lvStart - 1 <= st.lockedEmptyUntilDay)
          ) {
            return null;
          }
        }
      }
    }

    // Forward lookahead for Minimum Required Hours (Hard Priority #1):
    // Verify that this person still has enough available days left in the month to reach min24ShiftsFloor
    // Note: when İşçi Sürücü is enabled, SRC drivers earn 16h initially and get upgraded to 24h in post-optimization,
    // so measure their progress by shiftCount rather than raw totalHours / 24.
    const current24Equiv =
      workerDriverEnabled && meta.person.primaryPool === 'SRC'
        ? st.shiftCount
        : Math.floor(st.totalHours / 24);
    const remShiftsNeeded = meta.min24ShiftsFloor - current24Equiv;
    if (remShiftsNeeded > 0 && !(workerDriverEnabled && meta.person.primaryPool === 'SRC')) {
      let remAvail = meta.futureAvailDaysAfter[dayIndex];
      if (
        personSegs.length > 0 &&
        st.lastShiftHours >= 16 &&
        dayIndex + 1 <= daysInMonth &&
        !meta.leaveDays.has(dayIndex + 1) &&
        !meta.trainingDays.has(dayIndex + 1) &&
        !meta.dontWantDays.has(dayIndex + 1)
      ) {
        remAvail = Math.max(0, remAvail - 1);
      }
      const maxPossibleFutureShifts = Math.ceil((remAvail + 1) / 2);
      if (remShiftsNeeded > maxPossibleFutureShifts) {
        return null;
      }
    }
  }

  return nextStates;
}

/**
 * Scores a candidate daily assignment on day `dayIndex` (Lower penalty = Better candidate).
 * Strictly enforces:
 * 1. Reaching each person's monthly target hours (`effectiveRequiredHours`)
 * 2. Protecting `wantsOvertime === false` personnel from unnecessary overtime (e.g., Ayşen Tuna 88h target)
 * 3. Balanced overtime distribution among `wantsOvertime === true` personnel (prioritizing lower-hour eligible personnel)
 * 4. Reasonable +12h priority margin for `overtimePriority === true` personnel
 * 5. 24-hour shift integrity & minimum günaşırı
 */
function getEffectiveOvertimeBalanceScope(
  data: StationWorkspaceData
): 'WITHIN_POOL' | 'ALL_STATION' {
  return data.settings.overtimeBalanceScope === 'ALL_STATION' ? 'ALL_STATION' : 'WITHIN_POOL';
}

function personWantsSupportForRole(p: Person | undefined, role: RoleType): boolean {
  if (!p) return false;
  if (role === 'SRC' && p.primaryPool !== 'SRC') {
    return Boolean(p.wantsDriverSupport);
  }
  if (role !== 'SRC' && p.primaryPool === 'SRC') {
    return Boolean(p.wantsHealthSupport);
  }
  return false;
}

/**
 * Support routing priority tier for cross-pool segments:
 * 0 = Own-pool shift (not support)
 * 1 = Wanted support + Support Priority ("Destek İstiyor" + "Öncelikli Destek")
 * 2 = Wanted support ("Destek İstiyor")
 * 3 = Unwanted support (capable via canSRC/canYSP/canES, but did not opt into support)
 */
function getSupportTier(
  p: Person | undefined,
  role: RoleType,
  isSupport: boolean
): 0 | 1 | 2 | 3 {
  if (!isSupport || !p) return 0;
  if (personWantsSupportForRole(p, role)) {
    return p.supportPriority ? 1 : 2;
  }
  return 3;
}

/**
 * Evaluates cross-pool support distribution fairness:
 * - Non-volunteers (Tier 3) are always heavily penalized compared to volunteers (Tier 1 & 2).
 * - Among volunteers (`wantsDriverSupport` / `wantsHealthSupport`), `supportPriority` ("Öncelikli Destek")
 *   should NOT receive ALL support shifts — instead they receive a gentle "+1 notch" (+1 tık) advantage
 *   (bias = 0.6) while spreading shifts evenly across all volunteers:
 *     - 1 shift  (1 Pri, 1 Reg) -> Pri=1, Reg=0  (+1 tık)
 *     - 2 shifts (1 Pri, 1 Reg) -> Pri=1, Reg=1  (tamamı tek kişiye gitmez)
 *     - 3 shifts (1 Pri, 1 Reg) -> Pri=2, Reg=1  (+1 tık)
 *     - 4 shifts (1 Pri, 1 Reg) -> Pri=2, Reg=2
 *     - 4 shifts (1 Pri, 2 Reg) -> Pri=2, Reg1=1, Reg2=1 (+1 tık)
 */
function computeSupportFairnessMetrics(
  assignments: DailyAssignment[],
  personMap: Map<string, Person>,
  personnel: Person[]
): {
  unwantedSupportCount: number;
  prioritySupportCount: number;
  supportFairnessPenalty: number;
} {
  const srcSupCounts = new Map<string, number>();
  const healthSupCounts = new Map<string, number>();
  let unwantedSupportCount = 0;
  let prioritySupportCount = 0;

  for (const day of assignments) {
    for (const seg of [...day.es, ...day.ysp, ...day.src]) {
      if (!seg.isSupport || isWorkerDriverId(seg.personId)) continue;
      const p = personMap.get(seg.personId);
      const tier = getSupportTier(p, seg.role, true);
      if (tier === 1) prioritySupportCount++;
      if (tier === 3) unwantedSupportCount++;
      if (seg.role === 'SRC') {
        srcSupCounts.set(seg.personId, (srcSupCounts.get(seg.personId) || 0) + 1);
      } else {
        healthSupCounts.set(seg.personId, (healthSupCounts.get(seg.personId) || 0) + 1);
      }
    }
  }

  let penalty = unwantedSupportCount * 10_000;

  // SRC support fairness among health staff who opted into `wantsDriverSupport`
  const srcVolunteers = personnel.filter(
    (p) => p.primaryPool === 'ES_YSP' && p.canSRC && p.wantsDriverSupport
  );
  for (const p of srcVolunteers) {
    const c = srcSupCounts.get(p.id) || 0;
    const bias = p.supportPriority ? 0.6 : 0;
    const diff = c - bias;
    penalty += Math.round(diff * diff * 100);
  }

  // Health (ES/YSP) support fairness among drivers who opted into `wantsHealthSupport`
  const healthVolunteers = personnel.filter(
    (p) => p.primaryPool === 'SRC' && (p.canYSP || p.canES) && p.wantsHealthSupport
  );
  for (const p of healthVolunteers) {
    const c = healthSupCounts.get(p.id) || 0;
    const bias = p.supportPriority ? 0.6 : 0;
    const diff = c - bias;
    penalty += Math.round(diff * diff * 100);
  }

  return {
    unwantedSupportCount,
    prioritySupportCount,
    supportFairnessPenalty: penalty,
  };
}

function scoreDailyCandidate(
  dayIndex: number,
  esSegs: AssignmentSegment[],
  yspSegs: AssignmentSegment[],
  srcSegs: AssignmentSegment[],
  nextStates: Map<string, PersonDynamicState>,
  prevStates: Map<string, PersonDynamicState>,
  metaMap: Map<string, PrecomputedPersonMeta>,
  data: StationWorkspaceData,
  teamHistoryCounts: Map<string, number>,
  sortedConflictPairs: NormalizedConflictPair[],
  conflictPairCounts: Map<string, number>,
  jitterSeed: number,
  diversityAvoidMap?: Map<string, number>,
  strongJitter = false
): number {
  let penalty = 0;
  const allSegs = [...esSegs, ...yspSegs, ...srcSegs].filter((s) => !isWorkerDriverId(s.personId));
  const workedIds = allSegs.map((s) => s.personId);

  // 1. Tier / Split / Support penalties (Strictly avoid cross-pool support unless unavoidable;
  // when support IS required, spread fairly across volunteers with a +1 notch edge for supportPriority)
  const dateStrToday = makeDateStr(data.settings.year, data.settings.month, dayIndex);
  const isWorkerDayToday =
    isClassicWorkerDriverMode(data.settings) && isWorkerDriverWorkday(dateStrToday, data.settings);
  for (const s of allSegs) {
    if (s.isSupport) {
      const supPerson = metaMap.get(s.personId)?.person;
      const supTier = getSupportTier(supPerson, s.role, true);
      if (supTier === 3) {
        penalty += 135000;
      } else {
        const prevSup = prevStates.get(s.personId)?.supportCount ?? 0;
        const priBias = supPerson?.supportPriority ? 0.6 : 0;
        penalty += 74000 + Math.round((prevSup - priBias) * 12000);
      }
    }
    if (s.hours < 24) {
      const isExpectedWorkerSrcNight = isWorkerDayToday && s.role === 'SRC' && s.hours === 16;
      const personMetaForSplit = metaMap.get(s.personId);
      const hasPartialDontWantToday = Boolean(personMetaForSplit?.partialDontWantSpecs.has(dayIndex));
      if (!isExpectedWorkerSrcNight) {
        const wmToday = getPersonWorkModelOnDate(s.personId, dateStrToday, data);
        const isExplicitSplitModel = wmToday && wmToday !== '24';
        penalty += isExplicitSplitModel ? 1500 : 500000;
      }
      if (hasPartialDontWantToday) {
        // Person has a partial-day DONT_WANT on this day (e.g., 09:00–17:00 DONT_WANT) and is taking
        // a non-overlapping complementary shift (e.g., 17:00–09:00 16h):
        // Penalize heavily so the person is left completely off whenever any other eligible colleague can cover the shift,
        // while allowing this fallback when no other candidate exists ("liste dönmediği zaman başka uygun kimse yoksa").
        penalty += 380000;
      }
    }
  }

  // 2. Urgency reward for personnel approaching max 9-day gap or pre-leave 3-day window
  for (const s of allSegs) {
    const prevSt = prevStates.get(s.personId)!;
    const meta = metaMap.get(s.personId)!;

    if (prevSt.idleDaysCount >= 7) {
      penalty -= 3500 * (prevSt.idleDaysCount - 5);
    } else if (prevSt.idleDaysCount >= 5) {
      penalty -= 600 * prevSt.idleDaysCount;
    }

    // Strongly encourage working within [lvStart - 4, lvStart - 2] (normal 24h shift)
    // so the max-3-empty-days-before-leave rule is satisfied without needing a daytime split on lvStart - 1
    for (const lvStart of meta.leaveStartDays) {
      if (lvStart < 5 && !meta.hasPreviousDuties) continue;
      if (prevSt.lastActiveOrExemptDayIndex < lvStart - 4) {
        const dist = lvStart - dayIndex;
        if (dist === 4) penalty -= 2500;
        else if (dist === 3) penalty -= 5000;
        else if (dist === 2) penalty -= 12000;
        else if (dist === 1) penalty -= 600000;
      }
    }
  }

  // 3. Penalize leaving someone at idleDaysCount >= 8 or 9
  for (const [, nextSt] of nextStates.entries()) {
    if (nextSt.idleDaysCount === 9) {
      penalty += 5000;
    } else if (nextSt.idleDaysCount === 8) {
      penalty += 1800;
    }
  }

  // 4. Target Hours, No-Overtime Protection, Balanced Overtime, Annual-Leave Sensitivity & Priority Scoring
  for (const s of allSegs) {
    const nextSt = nextStates.get(s.personId)!;
    const prevSt = prevStates.get(s.personId)!;
    const meta = metaMap.get(s.personId)!;
    const p = meta.person;
    const personReqHours = meta.stationTargetHours;
    const leaveHoursReduction = Math.max(
      meta.leaveDeductedHours,
      Math.max(0, data.settings.requiredHours - meta.effectiveRequiredHours)
    );
    const hasAnnualLeave = leaveHoursReduction > 0 || meta.leaveDays.size > 0;

    const isMandatoryToday = meta.mandatoryDays.has(dayIndex);
    const futureMandHours = meta.futureMandatoryHoursAfter[dayIndex];
    const committedHoursWithoutToday =
      prevSt.totalHours + (isMandatoryToday ? 0 : futureMandHours);
    const committedHoursWithToday = nextSt.totalHours + futureMandHours;

    const explicitTargetOt =
      typeof p.targetOvertimeHours === 'number' &&
      !isNaN(p.targetOvertimeHours) &&
      p.targetOvertimeHours >= 0
        ? p.targetOvertimeHours
        : null;

    const isWorkerDriverMin16Src =
      isClassicWorkerDriverMode(data.settings) &&
      p.primaryPool === 'SRC' &&
      Boolean(p.driverMin16Hours);
    const futureMandShiftsForScore = Math.ceil(futureMandHours / 24);
    const effectiveCommittedWithoutToday = isWorkerDriverMin16Src
      ? (prevSt.shiftCount + (isMandatoryToday ? 0 : futureMandShiftsForScore)) * 24
      : committedHoursWithoutToday;
    const effectiveCommittedWithToday = isWorkerDriverMin16Src
      ? (nextSt.shiftCount + futureMandShiftsForScore) * 24
      : committedHoursWithToday;

    if (isWorkerDriverMin16Src && s.hours === 16) {
      // Strongly prefer assigning 24h Sunday/holiday shifts (or fewer 16h shifts) to driverMin16Hours driver
      penalty += 4500;
    }

    if (effectiveCommittedWithoutToday < personReqHours) {
      const deficitHours = personReqHours - effectiveCommittedWithoutToday;
      const shiftsStillNeeded = Math.ceil(deficitHours / 24);
      const remAvail = Math.max(1, meta.futureAvailDaysAfter[dayIndex]);
      const maxFutureShifts = Math.max(1, Math.ceil(remAvail / 2.2));
      const urgencyRatio = shiftsStillNeeded / maxFutureShifts;

      penalty -= 18000 + Math.round(urgencyRatio * 22000) + Math.min(24, deficitHours) * 200;
      if (shiftsStillNeeded >= maxFutureShifts) {
        penalty -= 60000;
      }
      if (hasAnnualLeave && effectiveCommittedWithToday > personReqHours && shiftsStillNeeded < maxFutureShifts) {
        const overshootOt = effectiveCommittedWithToday - personReqHours;
        penalty += overshootOt * 220;
      }
      if (explicitTargetOt !== null && explicitTargetOt > 0) {
        const overtimeAfter = Math.max(0, effectiveCommittedWithToday - personReqHours);
        if (overtimeAfter <= explicitTargetOt + 8) {
          penalty -= 2200 + Math.min(3600, explicitTargetOt * 60);
        }
      } else if (p.overtimePriority && !hasAnnualLeave) {
        penalty -= 1200;
      }
    } else {
      // Person has ALREADY met or exceeded their monthly target hours (including future mandatory shifts).
      const overtimeBefore = Math.max(0, effectiveCommittedWithoutToday - personReqHours);
      const overtimeAfter = Math.max(0, effectiveCommittedWithToday - personReqHours);

      if (explicitTargetOt !== null) {
        const distBefore = Math.abs(overtimeBefore - explicitTargetOt);
        const distAfter = Math.abs(overtimeAfter - explicitTargetOt);
        if (distAfter < distBefore) {
          // Assigning this shift brings the person CLOSER to their specified targetOvertimeHours
          const improvement = distBefore - distAfter;
          penalty -= improvement * 480 + (distAfter <= 8 ? 3500 : 1200);
        } else {
          // Assigning this shift moves the person FURTHER away from their targetOvertimeHours (overshoot)
          const overshoot = Math.max(0, overtimeAfter - explicitTargetOt);
          penalty += 26000 + (distAfter - distBefore) * 950 + overshoot * overshoot * 35;
        }
      } else if (!p.wantsOvertime || p.driverMin16Hours) {
        // Strictly protect "Fazla Mesai İstemiyor" & "Min 16 Saat" personnel from getting extra shifts beyond target
        penalty += (p.driverMin16Hours ? 220000 : 120000) + overtimeAfter * 6500;
      } else {
        // Sensitive Overtime Prioritization & Annual-Leave Overtime Reduction:
        // - If a person used annual leave (and their required monthly hours dropped), their overtime offset
        //   is calibrated (`minPossible24Overtime - 28`) so at `ceil(req/24)` shifts their adjusted overtime is 28
        //   (above 24h full-month colleagues so they don't take extra shifts, and below 34h/48h so they never shadow high overtime).
        // - `overtimePriority === true` (without annual leave): gets a +14h offset ("bir tık daha fazla mesai").
        const minPossible24Ot = Math.max(
          0,
          Math.ceil(personReqHours / 24) * 24 - personReqHours
        );
        const leaveOffset = minPossible24Ot - 28;
        const otTargetOffset = p.overtimePriority
          ? hasAnnualLeave
            ? leaveOffset + 6
            : 14
          : hasAnnualLeave
          ? leaveOffset
          : 0;
        const effectiveOt = Math.max(0, overtimeAfter - otTargetOffset);
        penalty += 11000 + effectiveOt * 380 + effectiveOt * effectiveOt * 22;

        if (p.overtimePriority && !hasAnnualLeave && overtimeAfter <= 36) {
          penalty -= 3200;
        }
        if (hasAnnualLeave) {
          penalty += 8500 + overtimeAfter * 420;
        }
      }
    }

    // Equal base hour-load balancing while below target
    if (committedHoursWithToday <= personReqHours) {
      const baseLoadRatio = committedHoursWithToday / Math.max(24, personReqHours);
      penalty += Math.round(baseLoadRatio * baseLoadRatio * 750);
    }

    // Priority #3: Strong Günaşırı Avoidance ("Gereksiz günaşırı dağıtmalardan kaçın, şartlar el veriyorsa günaşırı olmadan dağıt")
    // - `wantsEveryOtherDay`: does not mind up to 3 legal günaşırı shifts; prioritized when günaşırı is needed to rotate the schedule.
    // - `minimizeEveryOtherDay` & Standard: heavily penalized so günaşırı is strictly avoided whenever ANY rested colleague is available.
    if (nextSt.everyOtherCount > prevSt.everyOtherCount) {
      if (p.minimizeEveryOtherDay) {
        penalty += 65000 * nextSt.everyOtherCount;
      } else if (p.wantsEveryOtherDay) {
        penalty -= 650;
      } else {
        penalty += 38000 * nextSt.everyOtherCount + (prevSt.everyOtherCount >= 1 ? 15000 : 0);
      }
    } else if (s.hours >= 16 && meta.mandatoryDays.has(dayIndex + 2)) {
      if (p.minimizeEveryOtherDay) {
        penalty += 65000;
      } else if (p.wantsEveryOtherDay) {
        penalty -= 450;
      } else {
        penalty += 38000;
      }
    }
  }

  // Ensure AABT is in E.S. and ATT (4 Modül) is in YSP whenever they work together on a 24h shift
  if (
    esSegs.length === 1 &&
    yspSegs.length === 1 &&
    esSegs[0].hours === 24 &&
    yspSegs[0].hours === 24
  ) {
    const esPerson = metaMap.get(esSegs[0].personId)?.person;
    const yspPerson = metaMap.get(yspSegs[0].personId)?.person;
    if (
      esPerson &&
      yspPerson &&
      esPerson.title === 'ATT_4_MODUL' &&
      yspPerson.title === 'AABT' &&
      yspPerson.canES
    ) {
      penalty += 50000;
    }
  }

  // Note: E.S. and YSP title balancing (esCount vs yspCount) is intentionally deferred to the
  // final stage (`assignAndBalanceEsYspRolesLast`) AFTER the monthly shift schedule is constructed,
  // so that E.S./YSP title counts never force any personnel into günaşırı or worse shift progression.

  // 5. Conflict Pairs (Anlaşamayan Personeller — Öncelik ve Birlikte Nöbet Sınırı)
  for (let rankIdx = 0; rankIdx < sortedConflictPairs.length; rankIdx++) {
    const cp = sortedConflictPairs[rankIdx];
    if (arePersonsWorkingTogetherOnDay(cp.person1, cp.person2, allSegs, dayIndex)) {
      const priorityWeight = Math.max(1, sortedConflictPairs.length - rankIdx);
      const limitBasePenalty =
        cp.maxTogether === 0
          ? 1000000
          : cp.maxTogether === 1
          ? 18000
          : cp.maxTogether === 2
          ? 12000
          : 7500;
      const prevCount = conflictPairCounts.get(cp.id) || 0;
      penalty += (limitBasePenalty + priorityWeight * 5000) * (prevCount + 1);
    }
  }

  // 6. Team Repetition (Ekip Tekrarı - Section 18, evaluated on unordered personnel sets so title order does not skew pairing)
  const teamKey = [...workedIds].sort().join('|');
  const esYspIds = [...esSegs.map((x) => x.personId), ...yspSegs.map((x) => x.personId)].sort();
  const esYspPairKey = `PAIR:${esYspIds.join('|')}`;
  const prevTeamCount = teamHistoryCounts.get(teamKey) || 0;
  const prevPairCount = teamHistoryCounts.get(esYspPairKey) || 0;
  if (prevTeamCount > 0) {
    penalty += prevTeamCount * 1400;
  }
  if (prevPairCount > 0) {
    penalty += prevPairCount * 750;
  }

  // 7. Controlled deterministic tie-breaking jitter for multi-restart diversification
  if (jitterSeed > 0) {
    let hash = dayIndex * 31 + jitterSeed * 97;
    for (let i = 0; i < teamKey.length; i++) {
      hash = (hash * 33 + teamKey.charCodeAt(i)) % 10007;
    }
    penalty += strongJitter ? (hash % 1800) + ((hash * 7) % 600) : hash % 95;
  }

  // 8. Diversity avoidance penalty when searching for distinct alternative combinations
  if (diversityAvoidMap && diversityAvoidMap.size > 0) {
    const exactTeamPrior = diversityAvoidMap.get(`${dayIndex}|T:${teamKey}`) || 0;
    if (exactTeamPrior > 0) {
      penalty += exactTeamPrior * 2800;
    }
    for (const pid of workedIds) {
      const personDayPrior = diversityAvoidMap.get(`${dayIndex}|P:${pid}`) || 0;
      if (personDayPrior > 0) {
        penalty += personDayPrior * 650;
      }
    }
  }

  return penalty;
}

interface RolePairCandidate {
  es: AssignmentSegment[];
  ysp: AssignmentSegment[];
  splitMode: '24' | '12+12' | '8+16';
  usedSupport: boolean;
  tier: number; // 1 = own+24, 2 = own+12+12, 3 = own+8+16, 4 = support
}

interface SrcCandidate {
  src: AssignmentSegment[];
  splitMode: '24' | '12+12' | '8+16';
  usedSupport: boolean;
  tier: number; // 0 = fixed, 1 = own+24, 2 = own+12+12, 3 = own+8+16, 4 = support
}

/**
 * Generates valid E.S. + YSP candidates for a given day:
 * By default (`allowUnforcedSplits = false`), strictly generates ONLY 24-hour shifts
 * (own pool 24h and support 24h) unless an explicit split WorkModel is active today or no 24h candidate exists.
 * 24-hour shifts are NEVER split into 12+12 or 8+16 to satisfy Minimum Günaşırı.
 */
function generateEsYspCandidatesForDay(
  dayIndex: number,
  dateStr: string,
  states: Map<string, PersonDynamicState>,
  metaMap: Map<string, PrecomputedPersonMeta>,
  data: StationWorkspaceData,
  minimizeEveryOtherCap = 3,
  allowUnforcedSplits = false,
  allowReluctantOvertime = false
): RolePairCandidate[] {
  const candidates: RolePairCandidate[] = [];
  const allPersonnel = data.personnel;

  const ownPool = allPersonnel.filter((p) => p.primaryPool === 'ES_YSP');
  const supportPool = allPersonnel.filter((p) => p.primaryPool === 'SRC' && (p.canES || p.canYSP));

  // Helper to check if a single segment is valid
  const isSegOk = (
    p: Person,
    role: 'ES' | 'YSP',
    startTime: '09:00' | '17:00' | '21:00',
    endTime: '09:00' | '17:00' | '21:00',
    hours: 24 | 16 | 12 | 8,
    isSupport: boolean
  ): AssignmentSegment | null => {
    const seg: AssignmentSegment = {
      personId: p.id,
      role,
      startTime,
      endTime,
      hours,
      isSupport,
    };
    const st = states.get(p.id)!;
    const meta = metaMap.get(p.id)!;
    return canAssignSegment(
      seg,
      dayIndex,
      dateStr,
      st,
      meta,
      data,
      minimizeEveryOtherCap,
      allowReluctantOvertime
    )
      ? seg
      : null;
  };

  // Helper: builds valid 24-hour coverage options for a single role ('ES' or 'YSP')
  const buildSingleRoleOptions = (
    role: 'ES' | 'YSP'
  ): Array<{
    segs: AssignmentSegment[];
    splitMode: '24' | '12+12' | '8+16';
    usedSupport: boolean;
    tier: number;
  }> => {
    const fixedForRole = data.workModels.filter(
      (wm) => wm.date === dateStr && wm.role === role && Boolean(wm.hours)
    );

    if (fixedForRole.length > 0) {
      const fixedSegs: AssignmentSegment[] = [];
      for (const wm of fixedForRole) {
        const p = metaMap.get(wm.personId)?.person;
        if (!p) return [];
        const isSup = p.primaryPool !== 'ES_YSP';
        const stTime = (wm.startTime as '09:00' | '17:00' | '21:00') || '09:00';
        const endTime =
          (wm.endTime as '09:00' | '17:00' | '21:00') ||
          (wm.hours === 8 ? '17:00' : wm.hours === 12 && stTime === '09:00' ? '21:00' : '09:00');
        const seg = isSegOk(p, role, stTime, endTime, wm.hours, isSup);
        if (!seg) return [];
        fixedSegs.push(seg);
      }

      const totalFixedHours = fixedSegs.reduce((acc, s) => acc + s.hours, 0);
      if (totalFixedHours === 24) {
        fixedSegs.sort((a, b) => a.startTime.localeCompare(b.startTime));
        return [
          {
            segs: fixedSegs,
            splitMode:
              fixedSegs.length === 1 ? '24' : fixedSegs[0].hours === 12 ? '12+12' : '8+16',
            usedSupport: fixedSegs.some((s) => s.isSupport),
            tier: 0,
          },
        ];
      }

      // Single partial fixed shift (e.g. Gündüz 12, Gece 12, 16, or 8) -> fill complementary half!
      if (fixedSegs.length === 1 && fixedSegs[0].hours < 24) {
        const fSeg = fixedSegs[0];
        let compStart: '09:00' | '17:00' | '21:00' = '21:00';
        let compEnd: '09:00' | '17:00' | '21:00' = '09:00';
        let compHours: 16 | 12 | 8 = 12;
        let splitMode: '12+12' | '8+16' = '12+12';
        let fixedIsFirst = true;

        if (fSeg.hours === 12 && fSeg.startTime === '09:00') {
          compStart = '21:00';
          compEnd = '09:00';
          compHours = 12;
          splitMode = '12+12';
          fixedIsFirst = true;
        } else if (fSeg.hours === 12 && fSeg.startTime === '21:00') {
          compStart = '09:00';
          compEnd = '21:00';
          compHours = 12;
          splitMode = '12+12';
          fixedIsFirst = false;
        } else if (fSeg.hours === 8) {
          compStart = '17:00';
          compEnd = '09:00';
          compHours = 16;
          splitMode = '8+16';
          fixedIsFirst = true;
        } else if (fSeg.hours === 16) {
          compStart = '09:00';
          compEnd = '17:00';
          compHours = 8;
          splitMode = '8+16';
          fixedIsFirst = false;
        }

        const roleOpts: Array<{
          segs: AssignmentSegment[];
          splitMode: '24' | '12+12' | '8+16';
          usedSupport: boolean;
          tier: number;
        }> = [];

        const compOwn = ownPool
          .filter((p) => p.id !== fSeg.personId)
          .map((p) => isSegOk(p, role, compStart, compEnd, compHours, false))
          .filter((x): x is AssignmentSegment => x !== null);

        for (const cSeg of compOwn) {
          roleOpts.push({
            segs: fixedIsFirst ? [fSeg, cSeg] : [cSeg, fSeg],
            splitMode,
            usedSupport: fSeg.isSupport,
            tier: 2,
          });
        }

        if (compHours >= 12 && supportPool.length > 0) {
          const compSup = supportPool
            .filter((p) => p.id !== fSeg.personId)
            .map((p) => isSegOk(p, role, compStart, compEnd, compHours, true))
            .filter((x): x is AssignmentSegment => x !== null);
          for (const cSeg of compSup) {
            roleOpts.push({
              segs: fixedIsFirst ? [fSeg, cSeg] : [cSeg, fSeg],
              splitMode,
              usedSupport: true,
              tier: 4,
            });
          }
        }

        return roleOpts;
      }

      return [];
    }

    // No fixed shift for this role on dateStr -> standard 24h priority
    const opts: Array<{
      segs: AssignmentSegment[];
      splitMode: '24' | '12+12' | '8+16';
      usedSupport: boolean;
      tier: number;
    }> = [];

    for (const p of ownPool) {
      const seg = isSegOk(p, role, '09:00', '09:00', 24, false);
      if (seg) {
        opts.push({ segs: [seg], splitMode: '24', usedSupport: false, tier: 1 });
      }
    }
    for (const p of supportPool) {
      const seg = isSegOk(p, role, '09:00', '09:00', 24, true);
      if (seg) {
        opts.push({ segs: [seg], splitMode: '24', usedSupport: true, tier: 4 });
      }
    }

    const hasSplitWorkModelToday = ownPool.some((p) => {
      const wm = getPersonWorkModelOnDate(p.id, dateStr, data);
      if (wm && wm !== '24') return true;
      const pm = metaMap.get(p.id);
      if (!pm) return false;
      if (
        pm.wantDays.has(dayIndex) &&
        (pm.dayBeforeLeaveStarts.has(dayIndex) || pm.dayBeforeTrainingStarts.has(dayIndex))
      ) {
        return true;
      }
      const pSt = states.get(p.id);
      if (
        pSt &&
        pm.dayBeforeLeaveStarts.has(dayIndex) &&
        pm.leaveStartDays.some(
          (lvStart) =>
            lvStart - 1 === dayIndex &&
            (lvStart >= 5 || pm.hasPreviousDuties) &&
            pSt.lastActiveOrExemptDayIndex < lvStart - 4
        )
      ) {
        return true;
      }
      return false;
    });

    if (!allowUnforcedSplits && !hasSplitWorkModelToday && opts.length > 0) {
      return opts;
    }

    // Fallback splits when 24h is not possible or allowUnforcedSplits is true
    const day12 = ownPool
      .map((p) => isSegOk(p, role, '09:00', '21:00', 12, false))
      .filter((x): x is AssignmentSegment => x !== null);
    const night12 = ownPool
      .map((p) => isSegOk(p, role, '21:00', '09:00', 12, false))
      .filter((x): x is AssignmentSegment => x !== null);
    for (const s1 of day12) {
      for (const s2 of night12) {
        if (s1.personId === s2.personId) continue;
        opts.push({ segs: [s1, s2], splitMode: '12+12', usedSupport: false, tier: 2 });
      }
    }

    const day8 = ownPool
      .map((p) => isSegOk(p, role, '09:00', '17:00', 8, false))
      .filter((x): x is AssignmentSegment => x !== null);
    const night16 = ownPool
      .map((p) => isSegOk(p, role, '17:00', '09:00', 16, false))
      .filter((x): x is AssignmentSegment => x !== null);
    for (const s1 of day8) {
      for (const s2 of night16) {
        if (s1.personId === s2.personId) continue;
        opts.push({ segs: [s1, s2], splitMode: '8+16', usedSupport: false, tier: 3 });
      }
    }

    return opts;
  };

  const esOptions = buildSingleRoleOptions('ES');
  const yspOptions = buildSingleRoleOptions('YSP');
  const neverConflictPairs = getSortedNormalizedConflictPairs(data.conflictPairs).filter(
    (cp) => cp.mode === 'NEVER' || cp.maxTogether === 0
  );
  const fixedRolePersonIdsToday = new Set(
    data.workModels
      .filter((w) => w.date === dateStr && Boolean(w.role && w.hours))
      .map((w) => w.personId)
  );
  const seenFlexible24Pairs = new Set<string>();

  for (const eOpt of esOptions) {
    for (const yOpt of yspOptions) {
      const combSegs = [...eOpt.segs, ...yOpt.segs];
      const ids = combSegs.map((s) => s.personId);
      if (new Set(ids).size < ids.length) continue;

      // Strictly prune if a "Hiç Birlikte Olmasın" (NEVER) pair overlaps in ES + YSP
      let violatesNeverPair = false;
      for (const cp of neverConflictPairs) {
        if (arePersonsWorkingTogetherOnDay(cp.person1, cp.person2, combSegs, dayIndex)) {
          violatesNeverPair = true;
          break;
        }
      }
      if (violatesNeverPair) continue;

      const splitMode: '24' | '12+12' | '8+16' =
        eOpt.splitMode === '8+16' || yOpt.splitMode === '8+16'
          ? '8+16'
          : eOpt.splitMode === '12+12' || yOpt.splitMode === '12+12'
          ? '12+12'
          : '24';

      // Priority rule: "Önce dağılımı yap, sonra unvanları dağıt" & "AABT ve ATT (4 Modül) birlikte nöbet tutacaksa E.S. daima AABT olur"
      // If two 24h personnel can work in BOTH directions and neither has a fixed role on dateStr:
      // - If one is ATT_4_MODUL in E.S. and the other is AABT in YSP, skip this inverted orientation so AABT is always E.S.!
      // - If both have the same E.S.-eligible title (AABT+AABT or ATT_4_MODUL+ATT_4_MODUL), emit only ONE canonical pair for {p1, p2}.
      if (
        splitMode === '24' &&
        eOpt.segs.length === 1 &&
        yOpt.segs.length === 1 &&
        eOpt.segs[0].hours === 24 &&
        yOpt.segs[0].hours === 24
      ) {
        const esPid = eOpt.segs[0].personId;
        const yspPid = yOpt.segs[0].personId;
        const esP = metaMap.get(esPid)?.person;
        const yspP = metaMap.get(yspPid)?.person;
        if (
          esP &&
          yspP &&
          canTitleBeES(esP.title) &&
          esP.canES &&
          esP.canYSP &&
          canTitleBeES(yspP.title) &&
          yspP.canES &&
          yspP.canYSP &&
          !fixedRolePersonIdsToday.has(esPid) &&
          !fixedRolePersonIdsToday.has(yspPid)
        ) {
          if (esP.title === 'ATT_4_MODUL' && yspP.title === 'AABT') {
            continue;
          }
          const pairKey = esPid < yspPid ? `${esPid}|${yspPid}` : `${yspPid}|${esPid}`;
          if (seenFlexible24Pairs.has(pairKey)) {
            continue;
          }
          seenFlexible24Pairs.add(pairKey);
        }
      }

      candidates.push({
        es: eOpt.segs,
        ysp: yOpt.segs,
        splitMode,
        usedSupport: eOpt.usedSupport || yOpt.usedSupport,
        tier: Math.max(eOpt.tier, yOpt.tier),
      });
    }
  }

  return candidates;
}

/**
 * Generates valid SRC candidates for a given day:
 * By default (`allowUnforcedSplits = false`), strictly generates ONLY 24-hour shifts
 * unless FixedSRC or an explicit split WorkModel is active today or no 24h candidate exists.
 */
function generateSrcCandidatesForDay(
  dayIndex: number,
  dateStr: string,
  states: Map<string, PersonDynamicState>,
  metaMap: Map<string, PrecomputedPersonMeta>,
  data: StationWorkspaceData,
  minimizeEveryOtherCap = 3,
  allowUnforcedSplits = false,
  allowReluctantOvertime = false
): SrcCandidate[] {
  const candidates: SrcCandidate[] = [];
  const allPersonnel = data.personnel;
  const ownSrcPool = allPersonnel.filter((p) => p.primaryPool === 'SRC' && p.canSRC);
  const supportSrcPool = allPersonnel.filter((p) => p.primaryPool === 'ES_YSP' && p.canSRC);

  const isSegOk = (
    p: Person,
    startTime: '09:00' | '17:00' | '21:00',
    endTime: '09:00' | '17:00' | '21:00',
    hours: 24 | 16 | 12 | 8,
    isSupport: boolean
  ): AssignmentSegment | null => {
    const seg: AssignmentSegment = {
      personId: p.id,
      role: 'SRC',
      startTime,
      endTime,
      hours,
      isSupport,
    };
    const st = states.get(p.id)!;
    const meta = metaMap.get(p.id)!;
    return canAssignSegment(
      seg,
      dayIndex,
      dateStr,
      st,
      meta,
      data,
      minimizeEveryOtherCap,
      allowReluctantOvertime
    )
      ? seg
      : null;
  };

  // Dual 12h İşçi Sürücü mode: on Tuesday, Wednesday, Friday, Saturday two worker drivers cover the full 24h
  // (one 09:00–21:00 Day 12h, the other 21:00–09:00 Night 12h, swapped between Tue/Wed and Fri/Sat).
  if (isDualWorkerDriverMode(data.settings)) {
    const pair = getDualWorkerDriverShiftPair(dateStr, data.settings);
    if (pair) {
      const daySeg: AssignmentSegment = {
        personId: pair.day12PersonId,
        role: 'SRC',
        startTime: '09:00',
        endTime: '21:00',
        hours: 12,
        isSupport: false,
      };
      const nightSeg: AssignmentSegment = {
        personId: pair.night12PersonId,
        role: 'SRC',
        startTime: '21:00',
        endTime: '09:00',
        hours: 12,
        isSupport: false,
      };
      return [
        {
          src: [daySeg, nightSeg],
          splitMode: '12+12',
          usedSupport: false,
          tier: 0,
        },
      ];
    }
  }

  // Classic İşçi Sürücü mode: on non-Sunday, non-holiday workdays, İşçi Sürücü works 09:00–17:00 (8h)
  // and SRC pool (or driver-support) covers the remaining 16 hours (17:00–09:00).
  const isWorkerDay =
    isClassicWorkerDriverMode(data.settings) && isWorkerDriverWorkday(dateStr, data.settings);

  if (isWorkerDay) {
    const workerSeg: AssignmentSegment = {
      personId: WORKER_DRIVER_ID,
      role: 'SRC',
      startTime: '09:00',
      endTime: '17:00',
      hours: 8,
      isSupport: false,
    };

    const fixedTodayWorker = data.fixedSRC.filter((f) => f.date === dateStr);
    if (fixedTodayWorker.length > 0) {
      const f = fixedTodayWorker[0];
      const p = metaMap.get(f.personId)?.person;
      if (!p) return [];
      const isSup = p.primaryPool !== 'SRC';
      const nightSeg = isSegOk(p, '17:00', '09:00', 16, isSup);
      if (!nightSeg) return [];
      return [
        {
          src: [workerSeg, nightSeg],
          splitMode: '8+16',
          usedSupport: isSup,
          tier: 0,
        },
      ];
    }

    for (const p of ownSrcPool) {
      const nightSeg = isSegOk(p, '17:00', '09:00', 16, false);
      if (nightSeg) {
        candidates.push({
          src: [workerSeg, nightSeg],
          splitMode: '8+16',
          usedSupport: false,
          tier: 1,
        });
      }
    }

    if (supportSrcPool.length > 0) {
      for (const p of supportSrcPool) {
        const nightSeg = isSegOk(p, '17:00', '09:00', 16, true);
        if (nightSeg) {
          candidates.push({
            src: [workerSeg, nightSeg],
            splitMode: '8+16',
            usedSupport: true,
            tier: 4,
          });
        }
      }
    }

    return candidates;
  }

  // Check if user fixed SRC on this date
  const fixedToday = data.fixedSRC.filter((f) => f.date === dateStr);
  if (fixedToday.length > 0) {
    const fixedSegs: AssignmentSegment[] = [];
    for (const f of fixedToday) {
      const p = metaMap.get(f.personId)?.person;
      if (!p) return [];
      const isSup = p.primaryPool !== 'SRC';
      const stTime =
        (f.startTime as '09:00' | '17:00' | '21:00') ||
        (f.hours === 16 ? '17:00' : '09:00');
      const endTime =
        (f.endTime as '09:00' | '17:00' | '21:00') ||
        (f.hours === 8 ? '17:00' : f.hours === 12 && stTime === '09:00' ? '21:00' : '09:00');
      const seg = isSegOk(p, stTime, endTime, f.hours, isSup);
      if (!seg) return [];
      fixedSegs.push(seg);
    }
    const totalFixed = fixedSegs.reduce((acc, s) => acc + s.hours, 0);
    if (totalFixed === 24) {
      fixedSegs.sort((a, b) => a.startTime.localeCompare(b.startTime));
      return [
        {
          src: fixedSegs,
          splitMode: fixedSegs.length === 1 ? '24' : fixedSegs[0].hours === 12 ? '12+12' : '8+16',
          usedSupport: fixedSegs.some((s) => s.isSupport),
          tier: 0,
        },
      ];
    }

    // Single partial fixed SRC shift (e.g. Gündüz 12, Gece 12, 16, or 8) -> fill complementary half!
    if (fixedSegs.length === 1 && fixedSegs[0].hours < 24) {
      const fSeg = fixedSegs[0];
      let compStart: '09:00' | '17:00' | '21:00' = '21:00';
      let compEnd: '09:00' | '17:00' | '21:00' = '09:00';
      let compHours: 16 | 12 | 8 = 12;
      let splitMode: '12+12' | '8+16' = '12+12';
      let fixedIsFirst = true;

      if (fSeg.hours === 12 && fSeg.startTime === '09:00') {
        compStart = '21:00';
        compEnd = '09:00';
        compHours = 12;
        splitMode = '12+12';
        fixedIsFirst = true;
      } else if (fSeg.hours === 12 && fSeg.startTime === '21:00') {
        compStart = '09:00';
        compEnd = '21:00';
        compHours = 12;
        splitMode = '12+12';
        fixedIsFirst = false;
      } else if (fSeg.hours === 8) {
        compStart = '17:00';
        compEnd = '09:00';
        compHours = 16;
        splitMode = '8+16';
        fixedIsFirst = true;
      } else if (fSeg.hours === 16) {
        compStart = '09:00';
        compEnd = '17:00';
        compHours = 8;
        splitMode = '8+16';
        fixedIsFirst = false;
      }

      const compOwn = ownSrcPool
        .filter((p) => p.id !== fSeg.personId)
        .map((p) => isSegOk(p, compStart, compEnd, compHours, false))
        .filter((x): x is AssignmentSegment => x !== null);

      for (const cSeg of compOwn) {
        candidates.push({
          src: fixedIsFirst ? [fSeg, cSeg] : [cSeg, fSeg],
          splitMode,
          usedSupport: fSeg.isSupport,
          tier: 0,
        });
      }

      if (compHours >= 12 && supportSrcPool.length > 0) {
        const compSup = supportSrcPool
          .filter((p) => p.id !== fSeg.personId)
          .map((p) => isSegOk(p, compStart, compEnd, compHours, true))
          .filter((x): x is AssignmentSegment => x !== null);
        for (const cSeg of compSup) {
          candidates.push({
            src: fixedIsFirst ? [fSeg, cSeg] : [cSeg, fSeg],
            splitMode,
            usedSupport: true,
            tier: 0,
          });
        }
      }

      return candidates;
    }

    return [];
  }

  // Tier 1: Own SRC pool + 24h
  for (const p of ownSrcPool) {
    const seg = isSegOk(p, '09:00', '09:00', 24, false);
    if (seg) {
      candidates.push({
        src: [seg],
        splitMode: '24',
        usedSupport: false,
        tier: 1,
      });
    }
  }

  // Tier 4 (24h Support): Support from ES_YSP pool with canSRC = true (24h intact shift!)
  if (supportSrcPool.length > 0) {
    for (const p of supportSrcPool) {
      const seg = isSegOk(p, '09:00', '09:00', 24, true);
      if (seg) {
        candidates.push({
          src: [seg],
          splitMode: '24',
          usedSupport: true,
          tier: 4,
        });
      }
    }
  }

  const hasSplitWorkModelToday = ownSrcPool.some((p) => {
    const wm = getPersonWorkModelOnDate(p.id, dateStr, data);
    if (wm && wm !== '24') return true;
    const pm = metaMap.get(p.id);
    if (!pm) return false;
    if (
      pm.wantDays.has(dayIndex) &&
      (pm.dayBeforeLeaveStarts.has(dayIndex) || pm.dayBeforeTrainingStarts.has(dayIndex))
    ) {
      return true;
    }
    const pSt = states.get(p.id);
    if (
      pSt &&
      pm.dayBeforeLeaveStarts.has(dayIndex) &&
      pm.leaveStartDays.some(
        (lvStart) =>
          lvStart - 1 === dayIndex &&
          (lvStart >= 5 || pm.hasPreviousDuties) &&
          pSt.lastActiveOrExemptDayIndex < lvStart - 4
      )
    ) {
      return true;
    }
    return false;
  });

  // Rule 1, 4 & 5: Do NOT generate 12+12 or 8+16 splits when 24h candidates exist unless explicitly forced!
  if (!allowUnforcedSplits && !hasSplitWorkModelToday && candidates.length > 0) {
    return candidates;
  }

  // Tier 2: Own SRC pool + 12+12
  {
    const day12 = ownSrcPool
      .map((p) => isSegOk(p, '09:00', '21:00', 12, false))
      .filter((x): x is AssignmentSegment => x !== null);
    const night12 = ownSrcPool
      .map((p) => isSegOk(p, '21:00', '09:00', 12, false))
      .filter((x): x is AssignmentSegment => x !== null);
    for (const s1 of day12) {
      for (const s2 of night12) {
        if (s1.personId === s2.personId) continue;
        candidates.push({
          src: [s1, s2],
          splitMode: '12+12',
          usedSupport: false,
          tier: 2,
        });
      }
    }
  }

  // Tier 3: Own SRC pool + 8+16
  {
    const day8 = ownSrcPool
      .map((p) => isSegOk(p, '09:00', '17:00', 8, false))
      .filter((x): x is AssignmentSegment => x !== null);
    const night16 = ownSrcPool
      .map((p) => isSegOk(p, '17:00', '09:00', 16, false))
      .filter((x): x is AssignmentSegment => x !== null);
    for (const s1 of day8) {
      for (const s2 of night16) {
        if (s1.personId === s2.personId) continue;
        candidates.push({
          src: [s1, s2],
          splitMode: '8+16',
          usedSupport: false,
          tier: 3,
        });
      }
    }
  }

  // Fallback split support only if candidates is still empty
  if (supportSrcPool.length > 0 && candidates.length === 0) {
    const ownDay12 = ownSrcPool
      .map((p) => isSegOk(p, '09:00', '21:00', 12, false))
      .filter((x): x is AssignmentSegment => x !== null);
    const supNight12 = supportSrcPool
      .map((p) => isSegOk(p, '21:00', '09:00', 12, true))
      .filter((x): x is AssignmentSegment => x !== null);
    for (const s1 of ownDay12) {
      for (const s2 of supNight12) {
        if (s1.personId === s2.personId) continue;
        candidates.push({
          src: [s1, s2],
          splitMode: '12+12',
          usedSupport: true,
          tier: 4,
        });
      }
    }

    const supDay12 = supportSrcPool
      .map((p) => isSegOk(p, '09:00', '21:00', 12, true))
      .filter((x): x is AssignmentSegment => x !== null);
    const ownNight12 = ownSrcPool
      .map((p) => isSegOk(p, '21:00', '09:00', 12, false))
      .filter((x): x is AssignmentSegment => x !== null);
    for (const s1 of supDay12) {
      for (const s2 of ownNight12) {
        if (s1.personId === s2.personId) continue;
        candidates.push({
          src: [s1, s2],
          splitMode: '12+12',
          usedSupport: true,
          tier: 4,
        });
      }
    }

    const ownDay8 = ownSrcPool
      .map((p) => isSegOk(p, '09:00', '17:00', 8, false))
      .filter((x): x is AssignmentSegment => x !== null);
    const supNight16 = supportSrcPool
      .map((p) => isSegOk(p, '17:00', '09:00', 16, true))
      .filter((x): x is AssignmentSegment => x !== null);
    for (const s1 of ownDay8) {
      for (const s2 of supNight16) {
        if (s1.personId === s2.personId) continue;
        candidates.push({
          src: [s1, s2],
          splitMode: '8+16',
          usedSupport: true,
          tier: 4,
        });
      }
    }
  }

  return candidates;
}

/**
 * Repairs a candidate schedule so that NO person remains below their `effectiveRequiredHours`
 * (`totalHours >= effectiveRequiredHours`), following the strict unified priority hierarchy:
 * 1. Phase 1 (Zero Splits — 24h Priority): Transfer intact 24-hour shifts (1-hop direct,
 *    1-hop with same-day E.S.<->YSP swap, or 2-hop relay) from any donor who has
 *    `donor.totalHours - 24 >= donor.effectiveRequiredHours`.
 * 2. Phase 2 (Minimum Mandatory Split ONLY when mathematically unavoidable):
 *    Only if a person is still below `effectiveRequiredHours` and no donor has >=24h spare
 *    capacity above their own `effectiveRequiredHours`, split a single 24h shift (`12+12` or `8+16`)
 *    from a donor with spare hours (`donor.totalHours - giveHours >= donor.effectiveRequiredHours`)
 *    so that BOTH donor and receiver satisfy `totalHours >= effectiveRequiredHours`.
 */
function repairScheduleToMeetRequiredHours(
  initialAssignments: DailyAssignment[],
  data: StationWorkspaceData
): DailyAssignment[] {
  let working = cloneAssignmentsDeep(initialAssignments);
  const personMap = new Map<string, Person>(data.personnel.map((p) => [p.id, p]));
  const fixedSrcKeys = new Set([
    ...data.fixedSRC.map((f) => `${f.date}|${f.personId}`),
    ...data.workModels
      .filter((wm) => Boolean(wm.date && wm.role && wm.hours))
      .map((wm) => `${wm.date}|${wm.personId}`),
    ...data.preferences
      .filter((pr) => pr.type === 'WANT' && Boolean(pr.hours && pr.hours < 24))
      .map((pr) => `${pr.date}|${pr.personId}`),
  ]);
  const roles: Array<{ key: 'es' | 'ysp' | 'src'; role: RoleType }> = [
    { key: 'es', role: 'ES' },
    { key: 'ysp', role: 'YSP' },
    { key: 'src', role: 'SRC' },
  ];

  const recomputeDayFlags = (day: DailyAssignment) => {
    day.splitModeES_YSP =
      day.es.length > 1 || day.ysp.length > 1
        ? day.es.some((s) => s.hours === 8) || day.ysp.some((s) => s.hours === 8)
          ? '8+16'
          : '12+12'
        : '24';
    day.splitModeSRC =
      day.src.length > 1 ? (day.src.some((s) => s.hours === 8) ? '8+16' : '12+12') : '24';
    day.usedSupportES_YSP = [...day.es, ...day.ysp].some((s) => s.isSupport);
    day.usedSupportSRC = day.src.some((s) => s.isSupport);
  };

  const makeSeg = (
    personId: string,
    role: RoleType,
    startTime: '09:00' | '17:00' | '21:00',
    endTime: '09:00' | '17:00' | '21:00',
    hours: 24 | 16 | 12 | 8
  ): AssignmentSegment => {
    const p = personMap.get(personId);
    const isSupport =
      p !== undefined &&
      ((role === 'SRC' && p.primaryPool !== 'SRC') ||
        (role !== 'SRC' && p.primaryPool === 'SRC'));
    return { personId, role, startTime, endTime, hours, isSupport };
  };

  // Helper: tries to replace `donorId`'s 24h shift on `dayIdx` (`roleKey`) with `recvId` (24h),
  // optionally swapping ES <-> YSP on `dayIdx` if `roleKey === 'es'` and `recvId` cannot be ES
  // but day's YSP is an AABT who can be ES.
  const tryIntact24ReplacementOnDay = (
    sched: DailyAssignment[],
    dayIdx: number,
    roleKey: 'es' | 'ysp' | 'src',
    donorId: string,
    recvId: string
  ): DailyAssignment[] | null => {
    const day = sched[dayIdx];
    const segs = day[roleKey];
    if (segs.length !== 1 || segs[0].personId !== donorId || segs[0].hours !== 24) return null;
    if (fixedSrcKeys.has(`${day.date}|${donorId}`)) return null;

    const recvPerson = personMap.get(recvId);
    if (!recvPerson) return null;
    const role: RoleType = roleKey === 'es' ? 'ES' : roleKey === 'ysp' ? 'YSP' : 'SRC';

    // Option 1: Direct replacement in same role
    // (Skip direct replacement if it would put ATT_4_MODUL in ES alongside an unlocked AABT in YSP, or AABT in YSP alongside an unlocked ATT_4_MODUL in ES)
    const partnerSeg = roleKey === 'es' ? (day.ysp.length === 1 ? day.ysp[0] : null) : roleKey === 'ysp' ? (day.es.length === 1 ? day.es[0] : null) : null;
    const partnerP = partnerSeg ? personMap.get(partnerSeg.personId) : undefined;
    const partnerLocked = partnerSeg ? fixedSrcKeys.has(`${day.date}|${partnerSeg.personId}`) : false;
    const wouldInvertAabtAtt4 =
      partnerP &&
      !partnerLocked &&
      ((role === 'ES' && recvPerson.title === 'ATT_4_MODUL' && recvPerson.canYSP && partnerP.title === 'AABT' && partnerP.canES) ||
        (role === 'YSP' && recvPerson.title === 'AABT' && recvPerson.canES && partnerP.title === 'ATT_4_MODUL' && partnerP.canYSP));

    if (
      !wouldInvertAabtAtt4 &&
      ((role === 'ES' && canTitleBeES(recvPerson.title) && recvPerson.canES) ||
        (role === 'YSP' && recvPerson.canYSP) ||
        (role === 'SRC' && recvPerson.canSRC))
    ) {
      const cand = cloneAssignmentsDeep(sched);
      cand[dayIdx][roleKey] = [makeSeg(recvId, role, '09:00', '09:00', 24)];
      recomputeDayFlags(cand[dayIdx]);
      if (validateCoreScheduleRules(cand, data).length === 0) {
        return cand;
      }
    }

    // Option 2: If donor is on ES, recv can do YSP, and day's YSP can do ES -> swap day's YSP to ES and put recv on YSP
    if (roleKey === 'es' && recvPerson.canYSP && day.ysp.length === 1 && day.ysp[0].hours === 24 && !partnerLocked) {
      const yspPerson = personMap.get(day.ysp[0].personId);
      const swapInvertsAabtAtt4 =
        yspPerson &&
        yspPerson.title === 'ATT_4_MODUL' &&
        recvPerson.title === 'AABT' &&
        recvPerson.canES;
      if (yspPerson && canTitleBeES(yspPerson.title) && yspPerson.canES && !swapInvertsAabtAtt4) {
        const cand = cloneAssignmentsDeep(sched);
        cand[dayIdx].es = [makeSeg(yspPerson.id, 'ES', '09:00', '09:00', 24)];
        cand[dayIdx].ysp = [makeSeg(recvId, 'YSP', '09:00', '09:00', 24)];
        recomputeDayFlags(cand[dayIdx]);
        if (validateCoreScheduleRules(cand, data).length === 0) {
          return cand;
        }
      }
    }

    // Option 3: If donor is on YSP, recv can do ES, and day's ES can do YSP -> swap day's ES to YSP and put recv on ES
    if (
      roleKey === 'ysp' &&
      canTitleBeES(recvPerson.title) &&
      recvPerson.canES &&
      day.es.length === 1 &&
      day.es[0].hours === 24 &&
      !partnerLocked
    ) {
      const esPerson = personMap.get(day.es[0].personId);
      const swapInvertsAabtAtt4 =
        esPerson &&
        esPerson.title === 'AABT' &&
        esPerson.canES &&
        recvPerson.title === 'ATT_4_MODUL';
      if (esPerson && esPerson.canYSP && !swapInvertsAabtAtt4) {
        const cand = cloneAssignmentsDeep(sched);
        cand[dayIdx].es = [makeSeg(recvId, 'ES', '09:00', '09:00', 24)];
        cand[dayIdx].ysp = [makeSeg(esPerson.id, 'YSP', '09:00', '09:00', 24)];
        recomputeDayFlags(cand[dayIdx]);
        if (validateCoreScheduleRules(cand, data).length === 0) {
          return cand;
        }
      }
    }

    return null;
  };

  const computeEoAndSupportCost = (sched: DailyAssignment[]): number => {
    const sums = computeMonthlySummaries(sched, data);
    const eoCost = sums
      .filter((s) => !s.wantsEveryOtherDay)
      .reduce((acc, s) => acc + s.everyOtherCount * (s.minimizeEveryOtherDay ? 25000 : 12000), 0);
    let supCost = 0;
    for (const day of sched) {
      for (const seg of [...day.es, ...day.ysp, ...day.src]) {
        if (!seg.isSupport) continue;
        const tier = getSupportTier(personMap.get(seg.personId), seg.role, true);
        supCost += tier === 1 ? 3500 : tier === 2 ? 5500 : 12000;
      }
    }
    return eoCost + supCost;
  };

  const noTrimWorkerDriverMode =
    Boolean(data.settings.workerDriverEnabled) && !isWorkerDriverCompleteTo24Enabled(data.settings);
  let noTrimSrcFloorStep = 0;
  if (noTrimWorkerDriverMode) {
    const { year, month } = data.settings;
    const daysInMonth = getDaysInMonth(year, month);
    const isDualMode = isDualWorkerDriverMode(data.settings);
    const workerTotalHours = isDualMode
      ? getDualWorkerDriverMonthStats(year, month, data.settings).totalHours
      : getWorkerDriverMonthStats(year, month, data.settings).totalHours;
    const initialSums = computeMonthlySummaries(working, data);
    const srcSums = initialSums.filter((s) => s.primaryPool === 'SRC');
    const totalAvailableSrcHours = daysInMonth * 24 - workerTotalHours;
    const sumSrcReqs = srcSums.reduce(
      (acc, s) => acc + (s.effectiveRequiredHours ?? s.normalHours),
      0
    );
    if (srcSums.length > 0 && totalAvailableSrcHours < sumSrcReqs) {
      noTrimSrcFloorStep =
        Math.ceil((sumSrcReqs - totalAvailableSrcHours) / srcSums.length / 8) * 8 +
        (isDualMode ? 24 : 16);
    }
  }
  const getRepairFloor = (s: PersonMonthlySummary): number => {
    const baseReq = s.effectiveRequiredHours ?? s.normalHours;
    if (noTrimWorkerDriverMode && s.primaryPool === 'SRC' && noTrimSrcFloorStep > 0) {
      return Math.max(0, baseReq - noTrimSrcFloorStep);
    }
    return baseReq;
  };

  // PHASE 1: Intact 24-Hour Shift Transfers (1-hop & 2-hop relay — ZERO splits)
  for (let iter = 0; iter < 25; iter++) {
    const summaries = computeMonthlySummaries(working, data);
    const deficitList = summaries
      .filter((s) => s.totalHours < getRepairFloor(s))
      .sort(
        (a, b) =>
          (getRepairFloor(b) - b.totalHours) -
          (getRepairFloor(a) - a.totalHours)
      );

    if (deficitList.length === 0) {
      break;
    }

    const donors24 = summaries
      .filter((s) => s.totalHours - 24 >= (s.effectiveRequiredHours ?? s.normalHours))
      .sort((a, b) => {
        const aTarget = typeof a.targetOvertimeHours === 'number' ? a.targetOvertimeHours : null;
        const bTarget = typeof b.targetOvertimeHours === 'number' ? b.targetOvertimeHours : null;
        const aProtected = aTarget !== null && a.overtimeHours <= aTarget ? 1 : 0;
        const bProtected = bTarget !== null && b.overtimeHours <= bTarget ? 1 : 0;
        if (aProtected !== bProtected) return aProtected - bProtected;
        const aHasLeave =
          (a.leaveDeductedHours ?? 0) > 0 ||
          (a.effectiveRequiredHours ?? a.normalHours) < data.settings.requiredHours
            ? 1
            : 0;
        const bHasLeave =
          (b.leaveDeductedHours ?? 0) > 0 ||
          (b.effectiveRequiredHours ?? b.normalHours) < data.settings.requiredHours
            ? 1
            : 0;
        if (aHasLeave !== bHasLeave) return bHasLeave - aHasLeave; // prefer taking excess from annual-leave users first
        const aExcess = aTarget !== null ? a.overtimeHours - aTarget : a.overtimeHours;
        const bExcess = bTarget !== null ? b.overtimeHours - bTarget : b.overtimeHours;
        return bExcess - aExcess;
      });

    let applied24 = false;
    const baseCost = computeEoAndSupportCost(working);

    // 1A: 1-hop intact 24h transfer from a donor with >=24h spare capacity (preferring 0 added günaşırı & 0 added support)
    for (const defPerson of deficitList) {
      let bestHop1Cand: DailyAssignment[] | null = null;
      let bestHop1Cost = Infinity;

      donorHop1Loop: for (const donor of donors24) {
        if (donor.personId === defPerson.personId) continue;
        const poolPenalty = donor.primaryPool === defPerson.primaryPool ? 0 : 4000;
        for (let dIdx = 0; dIdx < working.length; dIdx++) {
          for (const { key } of roles) {
            const cand = tryIntact24ReplacementOnDay(
              working,
              dIdx,
              key,
              donor.personId,
              defPerson.personId
            );
            if (cand) {
              const candCost = computeEoAndSupportCost(cand) + poolPenalty;
              if (candCost < bestHop1Cost) {
                bestHop1Cand = cand;
                bestHop1Cost = candCost;
                if (candCost <= baseCost) {
                  break donorHop1Loop;
                }
              }
            }
          }
        }
      }

      if (bestHop1Cand) {
        working = bestHop1Cand;
        applied24 = true;
        break;
      }
    }

    if (applied24) continue;

    // 1B: 2-hop relay intact 24h transfer (donor -> mid on d1, mid -> defPerson on d2)
    for (const defPerson of deficitList) {
      let bestHop2Cand: DailyAssignment[] | null = null;
      let bestHop2Cost = Infinity;

      hop2SearchLoop: for (const donor of donors24) {
        if (donor.personId === defPerson.personId) continue;
        for (const mid of summaries) {
          if (mid.personId === donor.personId || mid.personId === defPerson.personId) continue;
          for (let d1 = 0; d1 < working.length; d1++) {
            for (const { key: k1 } of roles) {
              if (
                working[d1][k1].length !== 1 ||
                working[d1][k1][0].personId !== donor.personId ||
                working[d1][k1][0].hours !== 24
              ) {
                continue;
              }
              for (let d2 = 0; d2 < working.length; d2++) {
                if (d2 === d1) continue;
                for (const { key: k2 } of roles) {
                  if (
                    working[d2][k2].length !== 1 ||
                    working[d2][k2][0].personId !== mid.personId ||
                    working[d2][k2][0].hours !== 24
                  ) {
                    continue;
                  }
                  const step1 = tryIntact24ReplacementOnDay(
                    working,
                    d1,
                    k1,
                    donor.personId,
                    mid.personId
                  );
                  if (!step1) continue;
                  const step2 = tryIntact24ReplacementOnDay(
                    step1,
                    d2,
                    k2,
                    mid.personId,
                    defPerson.personId
                  );
                  if (step2) {
                    const cCost = computeEoAndSupportCost(step2);
                    if (cCost < bestHop2Cost) {
                      bestHop2Cand = step2;
                      bestHop2Cost = cCost;
                      if (cCost <= baseCost) {
                        break hop2SearchLoop;
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }

      if (bestHop2Cand) {
        working = bestHop2Cand;
        applied24 = true;
        break;
      }
    }

    if (!applied24) break;
  }

  // Helper: tries to split `donorId`'s 24h shift on `dayIdx` (`roleKey`) between `donorId` and `recvId`
  // using 12+12 (or 8+16 if deficit <= 8), with optional ES<->YSP swap on `dayIdx`.
  const trySplitOnDay = (
    sched: DailyAssignment[],
    dayIdx: number,
    roleKey: 'es' | 'ysp' | 'src',
    donorId: string,
    recvId: string,
    deficitHours: number,
    donorSpareHours: number
  ): DailyAssignment[] | null => {
    const day = sched[dayIdx];
    const segs = day[roleKey];
    if (segs.length !== 1 || segs[0].personId !== donorId || segs[0].hours !== 24) return null;
    if (fixedSrcKeys.has(`${day.date}|${donorId}`)) return null;

    // Build split patterns to try:
    // If deficit <= 12 and donorSpare >= 12, 12+12 is preferred (works for both own-pool and support).
    // If deficit <= 8 and donorSpare >= 8, 8+16 is also valid for non-support segments.
    const splitConfigs: Array<{
      firstId: string;
      firstStart: '09:00' | '17:00' | '21:00';
      firstEnd: '09:00' | '17:00' | '21:00';
      firstHours: 16 | 12 | 8;
      secondId: string;
      secondStart: '09:00' | '17:00' | '21:00';
      secondEnd: '09:00' | '17:00' | '21:00';
      secondHours: 16 | 12 | 8;
    }> = [];

    if (donorSpareHours >= 16 && deficitHours === 16) {
      splitConfigs.push({
        firstId: donorId,
        firstStart: '09:00',
        firstEnd: '17:00',
        firstHours: 8,
        secondId: recvId,
        secondStart: '17:00',
        secondEnd: '09:00',
        secondHours: 16,
      });
    }

    if (donorSpareHours >= 8 && deficitHours <= 8) {
      splitConfigs.push({
        firstId: recvId,
        firstStart: '09:00',
        firstEnd: '17:00',
        firstHours: 8,
        secondId: donorId,
        secondStart: '17:00',
        secondEnd: '09:00',
        secondHours: 16,
      });
    }

    if (donorSpareHours >= 12 && (deficitHours <= 12 || deficitHours === 16)) {
      splitConfigs.push(
        {
          firstId: donorId,
          firstStart: '09:00',
          firstEnd: '21:00',
          firstHours: 12,
          secondId: recvId,
          secondStart: '21:00',
          secondEnd: '09:00',
          secondHours: 12,
        },
        {
          firstId: recvId,
          firstStart: '09:00',
          firstEnd: '21:00',
          firstHours: 12,
          secondId: donorId,
          secondStart: '21:00',
          secondEnd: '09:00',
          secondHours: 12,
        }
      );
    }

    const baseRole: RoleType = roleKey === 'es' ? 'ES' : roleKey === 'ysp' ? 'YSP' : 'SRC';

    for (const cfg of splitConfigs) {
      // Option 1: Split directly in `roleKey`
      {
        const cand = cloneAssignmentsDeep(sched);
        const s1 = makeSeg(cfg.firstId, baseRole, cfg.firstStart, cfg.firstEnd, cfg.firstHours);
        const s2 = makeSeg(cfg.secondId, baseRole, cfg.secondStart, cfg.secondEnd, cfg.secondHours);
        if ((!s1.isSupport || s1.hours >= 12) && (!s2.isSupport || s2.hours >= 12)) {
          cand[dayIdx][roleKey] = [s1, s2];
          recomputeDayFlags(cand[dayIdx]);
          if (
            validateCoreScheduleRules(cand, data).length === 0 &&
            validate24HourPriorityAndSplits(cand, data, 0).length === 0
          ) {
            return cand;
          }
        }
      }

      // Option 2: If donor was on ES, and day's YSP is an AABT with canES, move day's YSP to ES (24h)
      // and split YSP between donor and recv!
      if (roleKey === 'es' && day.ysp.length === 1 && day.ysp[0].hours === 24) {
        const yspP = personMap.get(day.ysp[0].personId);
        if (yspP && canTitleBeES(yspP.title) && yspP.canES) {
          const cand = cloneAssignmentsDeep(sched);
          const s1 = makeSeg(cfg.firstId, 'YSP', cfg.firstStart, cfg.firstEnd, cfg.firstHours);
          const s2 = makeSeg(cfg.secondId, 'YSP', cfg.secondStart, cfg.secondEnd, cfg.secondHours);
          if ((!s1.isSupport || s1.hours >= 12) && (!s2.isSupport || s2.hours >= 12)) {
            cand[dayIdx].es = [makeSeg(yspP.id, 'ES', '09:00', '09:00', 24)];
            cand[dayIdx].ysp = [s1, s2];
            recomputeDayFlags(cand[dayIdx]);
            if (
              validateCoreScheduleRules(cand, data).length === 0 &&
              validate24HourPriorityAndSplits(cand, data, 0).length === 0
            ) {
              return cand;
            }
          }
        }
      }
    }

    return null;
  };

  // PHASE 2: Mandatory Minimum Split (ONLY when no donor has 24h spare capacity to transfer a full 24h shift)
  for (let iter = 0; iter < 10; iter++) {
    const summaries = computeMonthlySummaries(working, data);
    const deficitList = summaries
      .filter((s) => s.totalHours < getRepairFloor(s))
      .sort(
        (a, b) =>
          (getRepairFloor(b) - b.totalHours) -
          (getRepairFloor(a) - a.totalHours)
      );

    if (deficitList.length === 0) {
      break;
    }

    let splitApplied = false;

    splitLoop: for (const defPerson of deficitList) {
      if (noTrimWorkerDriverMode && defPerson.primaryPool === 'SRC') {
        continue;
      }
      const deficitHours = getRepairFloor(defPerson) - defPerson.totalHours;

      // Donors who have enough spare hours above their own effectiveRequiredHours.
      // Never split the final 4th shift of a wantsOvertime === false person whose totalHours <= ceil(req / 24) * 24.
      const splitDonors = summaries
        .filter((s) => {
          const req = s.effectiveRequiredHours ?? s.normalHours;
          const spare = s.totalHours - req;
          if (!s.wantsOvertime && s.totalHours <= Math.ceil(req / 24) * 24) {
            return false;
          }
          return s.personId !== defPerson.personId && spare >= Math.min(8, deficitHours);
        })
        .sort((a, b) => {
          const aSamePool = a.primaryPool === defPerson.primaryPool ? 0 : 1;
          const bSamePool = b.primaryPool === defPerson.primaryPool ? 0 : 1;
          if (aSamePool !== bSamePool) return aSamePool - bSamePool;
          const aTarget = typeof a.targetOvertimeHours === 'number' ? a.targetOvertimeHours : null;
          const bTarget = typeof b.targetOvertimeHours === 'number' ? b.targetOvertimeHours : null;
          const aProtected = aTarget !== null && a.overtimeHours <= aTarget ? 1 : 0;
          const bProtected = bTarget !== null && b.overtimeHours <= bTarget ? 1 : 0;
          if (aProtected !== bProtected) return aProtected - bProtected;
          const aExcess = aTarget !== null ? a.overtimeHours - aTarget : a.overtimeHours;
          const bExcess = bTarget !== null ? b.overtimeHours - bTarget : b.overtimeHours;
          return bExcess - aExcess;
        });

      // 2A: Direct split between donor and defPerson on one of donor's 24h days (prefer 0 new günaşırı and 0 new support)
      const baseSplitCost = computeEoAndSupportCost(working);
      let bestSplit2ACand: DailyAssignment[] | null = null;
      let bestSplit2ACost = Infinity;
      split2ALoop: for (const donor of splitDonors) {
        const donorSpare =
          donor.totalHours - (donor.effectiveRequiredHours ?? donor.normalHours);
        for (let dIdx = 0; dIdx < working.length; dIdx++) {
          for (const { key } of roles) {
            const cand = trySplitOnDay(
              working,
              dIdx,
              key,
              donor.personId,
              defPerson.personId,
              deficitHours,
              donorSpare
            );
            if (cand) {
              const candCost = computeEoAndSupportCost(cand);
              if (candCost < bestSplit2ACost) {
                bestSplit2ACand = cand;
                bestSplit2ACost = candCost;
                if (candCost <= baseSplitCost) {
                  break split2ALoop;
                }
              }
            }
          }
        }
      }
      if (bestSplit2ACand) {
        working = bestSplit2ACand;
        splitApplied = true;
        break splitLoop;
      }

      // 2B: Relay + split: donor transfers 24h on d1 to `mid`, and `mid` splits a 24h shift on d2 with `defPerson`
      for (const donor of splitDonors) {
        const donorSpare =
          donor.totalHours - (donor.effectiveRequiredHours ?? donor.normalHours);
        if (donorSpare < 8) continue;
        for (const mid of summaries) {
          if (mid.personId === donor.personId || mid.personId === defPerson.personId) continue;
          const midSpareAfter24 =
            mid.totalHours + 24 - (mid.effectiveRequiredHours ?? mid.normalHours);
          if (midSpareAfter24 < deficitHours || donor.totalHours - 24 < (donor.effectiveRequiredHours ?? donor.normalHours)) {
            continue;
          }
          for (let d1 = 0; d1 < working.length; d1++) {
            for (const { key: k1 } of roles) {
              const step1 = tryIntact24ReplacementOnDay(
                working,
                d1,
                k1,
                donor.personId,
                mid.personId
              );
              if (!step1) continue;
              for (let d2 = 0; d2 < step1.length; d2++) {
                if (d2 === d1) continue;
                for (const { key: k2 } of roles) {
                  const step2 = trySplitOnDay(
                    step1,
                    d2,
                    k2,
                    mid.personId,
                    defPerson.personId,
                    deficitHours,
                    midSpareAfter24
                  );
                  if (step2) {
                    working = step2;
                    splitApplied = true;
                    break splitLoop;
                  }
                }
              }
            }
          }
        }
      }
    }

    if (!splitApplied) break;
  }

  // PHASE 3: Intact 24-hour excess drain for "Fazla Mesai İstemiyor" (`wantsOvertime === false`) personnel.
  // If any `wantsOvertime === false` person has a removable 24-hour shift (`totalHours - 24 >= effectiveRequiredHours`,
  // e.g. 5 shifts = 120h when target is 88h -> 120 - 24 = 96 >= 88), transfer that intact 24h shift to an
  // overtime-willing (`wantsOvertime === true`) colleague so the no-overtime person stays at 4 shifts (96h).
  for (let iter = 0; iter < 8; iter++) {
    const summaries = computeMonthlySummaries(working, data);
    const reluctantWithRemovable24 = summaries
      .filter((s) => {
        const reqH = s.effectiveRequiredHours ?? s.normalHours;
        return !s.wantsOvertime && s.totalHours - 24 >= reqH;
      })
      .sort((a, b) => b.overtimeHours - a.overtimeHours);

    if (reluctantWithRemovable24.length === 0) break;

    const otReceivers = summaries
      .filter((s) => s.wantsOvertime)
      .sort((a, b) => {
        const aHasLeave =
          (a.leaveDeductedHours ?? 0) > 0 ||
          (a.effectiveRequiredHours ?? a.normalHours) < data.settings.requiredHours
            ? 1
            : 0;
        const bHasLeave =
          (b.leaveDeductedHours ?? 0) > 0 ||
          (b.effectiveRequiredHours ?? b.normalHours) < data.settings.requiredHours
            ? 1
            : 0;
        if (aHasLeave !== bHasLeave) {
          return aHasLeave - bHasLeave; // non-leave personnel receive overtime first
        }
        if (a.overtimePriority !== b.overtimePriority) {
          return a.overtimePriority ? -1 : 1;
        }
        return a.overtimeHours !== b.overtimeHours
          ? a.overtimeHours - b.overtimeHours
          : a.totalHours - b.totalHours;
      });

    let drained = false;
    const baseDrainCost = computeEoAndSupportCost(working);
    for (const rel of reluctantWithRemovable24) {
      let bestDrainCand: DailyAssignment[] | null = null;
      let bestDrainCost = Infinity;

      drainRecvLoop: for (const recv of otReceivers) {
        if (recv.personId === rel.personId) continue;
        // Prefer same primaryPool so we don't introduce cross-pool driver support unless unavoidable
        if (recv.primaryPool !== rel.primaryPool) continue;
        for (let dIdx = 0; dIdx < working.length; dIdx++) {
          for (const { key } of roles) {
            const cand = tryIntact24ReplacementOnDay(
              working,
              dIdx,
              key,
              rel.personId,
              recv.personId
            );
            if (cand && validateMinimumRequiredHours(cand, data).length === 0) {
              const candCost = computeEoAndSupportCost(cand);
              if (candCost < bestDrainCost) {
                bestDrainCand = cand;
                bestDrainCost = candCost;
                if (candCost <= baseDrainCost) {
                  break drainRecvLoop;
                }
              }
            }
          }
        }
      }

      if (bestDrainCand) {
        working = bestDrainCand;
        drained = true;
        break;
      }
    }
    if (!drained) break;
  }

  return working;
}

/**
 * Final-Stage E.S. & YSP Title Assignment & Balancing Pass ("Unvanları En Son Dağıt"):
 * Runs ONLY AFTER the monthly shift distribution (who works on which day) is completely finalized.
 * Never changes who works on any day (preserving all rest intervals, günaşırı counts, gaps, and hours).
 * Assigns/swaps E.S. and YSP titles on flexible AABT+AABT days using both 1-day flips and 2-day
 * simultaneous flips (augmenting paths) so each AABT's E.S. and YSP counts are as balanced as possible.
 */
function assignAndBalanceEsYspRolesLast(
  schedule: DailyAssignment[],
  data: StationWorkspaceData
): DailyAssignment[] {
  let working = cloneAssignmentsDeep(schedule);
  const personMap = new Map<string, Person>(data.personnel.map((p) => [p.id, p]));
  const fixedRoleKeys = new Set(
    data.workModels
      .filter((w) => Boolean(w.date && w.role && w.hours))
      .map((w) => `${w.date}|${w.personId}`)
  );

  // Flexible days that can swap `day.es <-> day.ysp` with ZERO change to anyone's hours or 16h counts:
  // - 'FULL_24': unlocked 24h ES + 24h YSP same-tier pair (AABT+AABT or ATT_4_MODUL+ATT_4_MODUL)
  // - 'WORKER_UPGRADED': unlocked İşçi Sürücü upgraded day (24h healthA vs 8h E.S.-capable driver + 16h healthB)
  //   where swapping ES <-> YSP keeps healthA at 24h, healthB at 16h, and driver at 8h+16h=24h,
  //   so health personnel's E.S./YSP counts can be tightly equalized without worrying about driver's E.S./YSP split.
  type FlexibleDay = { dIdx: number; kind: 'FULL_24' | 'WORKER_UPGRADED' };

  const swapFullDayRoles = (day: DailyAssignment) => {
    const oldEs = day.es;
    const oldYsp = day.ysp;
    day.es = oldYsp.map((seg) => ({ ...seg, role: 'ES' as const }));
    day.ysp = oldEs.map((seg) => ({ ...seg, role: 'YSP' as const }));
  };

  // Strictly evaluate E.S.-YSP distribution ONLY for health personnel (`primaryPool === 'ES_YSP'`).
  // Drivers' (`primaryPool === 'SRC'`) own E.S./YSP balance is intentionally ignored!
  const healthIdSet = new Set(
    data.personnel.filter((p) => p.primaryPool === 'ES_YSP').map((p) => p.id)
  );
  const aabtIds = data.personnel
    .filter((p) => p.title === 'AABT' && p.canES && p.canYSP && p.primaryPool === 'ES_YSP')
    .map((p) => p.id);
  const att4Ids = data.personnel
    .filter((p) => p.title === 'ATT_4_MODUL' && p.canES && p.canYSP && p.primaryPool === 'ES_YSP')
    .map((p) => p.id);

  const evaluateGroupBalance = (
    groupIds: string[],
    esCounts: Map<string, number>,
    yspCounts: Map<string, number>,
    weightScale: number
  ): number => {
    if (groupIds.length === 0) return 0;

    let groupScore = 0;
    let totalGroupEs = 0;
    let totalGroupRoles = 0;
    const esVals: number[] = [];
    const yspVals: number[] = [];

    for (const pid of groupIds) {
      const esC = esCounts.get(pid) || 0;
      const yspC = yspCounts.get(pid) || 0;
      totalGroupEs += esC;
      totalGroupRoles += esC + yspC;
      esVals.push(esC);
      yspVals.push(yspC);
    }

    const avgEsRatio = totalGroupRoles > 0 ? totalGroupEs / totalGroupRoles : 0.5;

    // 1. Personal E.S. vs YSP balance + proportional share alignment for each health worker
    for (const pid of groupIds) {
      const esC = esCounts.get(pid) || 0;
      const yspC = yspCounts.get(pid) || 0;
      const totalC = esC + yspC;
      const diff = Math.abs(esC - yspC);
      groupScore += diff * diff * 550 * weightScale;
      if (diff > 1) {
        groupScore += (diff - 1) * 1600 * weightScale;
      }
      // Also align each health worker's E.S. count closely with the group's natural E.S. ratio
      // (important when plain ATT/ATT_4_MODUL colleagues take extra YSP shifts or someone had annual leave)
      const expectedEs = totalC * avgEsRatio;
      const ratioDev = Math.abs(esC - expectedEs);
      groupScore += ratioDev * ratioDev * 1400 * weightScale;
    }

    // 2. Group-wide E.S. spread AND YSP spread across health personnel
    if (groupIds.length > 1) {
      const maxEs = Math.max(...esVals);
      const minEs = Math.min(...esVals);
      const maxYsp = Math.max(...yspVals);
      const minYsp = Math.min(...yspVals);
      const esSpread = maxEs - minEs;
      const yspSpread = maxYsp - minYsp;

      groupScore += esSpread * 1200 * weightScale;
      if (esSpread > 1) {
        groupScore += (esSpread - 1) * 2400 * weightScale;
      }
      groupScore += yspSpread * 1200 * weightScale;
      if (yspSpread > 1) {
        groupScore += (yspSpread - 1) * 2400 * weightScale;
      }
      for (const c of esVals) {
        groupScore += c * c * 160 * weightScale;
      }
      for (const c of yspVals) {
        groupScore += c * c * 160 * weightScale;
      }
    }

    return groupScore;
  };

  const evaluateTitleBalanceScore = (cand: DailyAssignment[]): number => {
    const esCounts = new Map<string, number>();
    const yspCounts = new Map<string, number>();
    for (const pid of healthIdSet) {
      esCounts.set(pid, 0);
      yspCounts.set(pid, 0);
    }

    const directedPairCounts = new Map<string, number>();
    for (const day of cand) {
      for (const s of day.es) {
        if (healthIdSet.has(s.personId)) {
          esCounts.set(s.personId, (esCounts.get(s.personId) || 0) + 1);
        }
      }
      for (const s of day.ysp) {
        if (healthIdSet.has(s.personId)) {
          yspCounts.set(s.personId, (yspCounts.get(s.personId) || 0) + 1);
        }
      }
      // Track directed E.S. -> YSP pair repetition ONLY among health-pool (ES_YSP) pairs
      if (day.es.length === 1 && day.ysp.length === 1) {
        const esId = day.es[0].personId;
        const yspId = day.ysp[0].personId;
        if (healthIdSet.has(esId) && healthIdSet.has(yspId)) {
          const dirKey = `${esId}->${yspId}`;
          directedPairCounts.set(dirKey, (directedPairCounts.get(dirKey) || 0) + 1);
        }
      }
    }

    let score = 0;
    score += evaluateGroupBalance(aabtIds, esCounts, yspCounts, 1.0);
    score += evaluateGroupBalance(att4Ids, esCounts, yspCounts, 0.9);

    // Alternate E.S. / YSP roles when the same two health peers work together more than once
    for (const [, count] of directedPairCounts.entries()) {
      if (count > 1) {
        score += (count - 1) * 350;
      }
    }

    return score;
  };

  const flipDayRoles = (cand: DailyAssignment[], flex: FlexibleDay) => {
    const day = cand[flex.dIdx];
    if (flex.kind === 'FULL_24') {
      const oldEsId = day.es[0].personId;
      const oldEsSup = day.es[0].isSupport;
      const oldYspId = day.ysp[0].personId;
      const oldYspSup = day.ysp[0].isSupport;
      day.es[0].personId = oldYspId;
      day.es[0].isSupport = oldYspSup;
      day.ysp[0].personId = oldEsId;
      day.ysp[0].isSupport = oldEsSup;
    } else {
      swapFullDayRoles(day);
    }
  };

  const collectFlexibleDaysAndNormalize = (cand: DailyAssignment[]): FlexibleDay[] => {
    const flexList: FlexibleDay[] = [];
    for (let d = 0; d < cand.length; d++) {
      const day = cand[d];
      if (
        day.es.length === 1 &&
        day.ysp.length === 1 &&
        day.es[0].hours === 24 &&
        day.ysp[0].hours === 24
      ) {
        const esId = day.es[0].personId;
        const yspId = day.ysp[0].personId;
        if (
          fixedRoleKeys.has(`${day.date}|${esId}`) ||
          fixedRoleKeys.has(`${day.date}|${yspId}`)
        ) {
          continue;
        }
        const esP = personMap.get(esId);
        const yspP = personMap.get(yspId);
        if (!esP || !yspP) continue;

        if (
          (!canTitleBeES(esP.title) || !esP.canES) &&
          canTitleBeES(yspP.title) &&
          yspP.canES &&
          esP.canYSP
        ) {
          day.es[0].personId = yspId;
          day.es[0].isSupport = yspP.primaryPool === 'SRC';
          day.ysp[0].personId = esId;
          day.ysp[0].isSupport = esP.primaryPool === 'SRC';
        } else if (
          esP.title === 'ATT_4_MODUL' &&
          yspP.title === 'AABT' &&
          yspP.canES &&
          esP.canYSP
        ) {
          day.es[0].personId = yspId;
          day.es[0].isSupport = yspP.primaryPool === 'SRC';
          day.ysp[0].personId = esId;
          day.ysp[0].isSupport = esP.primaryPool === 'SRC';
        } else if (esP.title === 'AABT' && esP.canES && yspP.title === 'ATT_4_MODUL') {
          continue;
        } else if (
          esP.title === yspP.title &&
          canTitleBeES(esP.title) &&
          esP.canES &&
          esP.canYSP &&
          yspP.canES &&
          yspP.canYSP
        ) {
          flexList.push({ dIdx: d, kind: 'FULL_24' });
        }
      } else if (
        (day.es.length === 1 &&
          day.es[0].hours === 24 &&
          day.ysp.length === 2 &&
          day.src.length === 2) ||
        (day.ysp.length === 1 &&
          day.ysp[0].hours === 24 &&
          day.es.length === 2 &&
          day.src.length === 2)
      ) {
        const isEsSplit = day.es.length === 2;
        const singleSeg = isEsSplit ? day.ysp[0] : day.es[0];
        const splitSegs = isEsSplit ? day.es : day.ysp;
        const seg8 = splitSegs.find((s) => s.hours === 8 && s.startTime === '09:00' && s.endTime === '17:00');
        const seg16 = splitSegs.find((s) => s.hours === 16 && s.startTime === '17:00' && s.endTime === '09:00');
        if (!seg8 || !seg16) continue;
        const src16 = day.src.find(
          (s) => s.personId === seg8.personId && s.hours === 16 && s.startTime === '17:00' && s.endTime === '09:00'
        );
        if (!src16) continue;

        if (
          fixedRoleKeys.has(`${day.date}|${singleSeg.personId}`) ||
          fixedRoleKeys.has(`${day.date}|${seg8.personId}`) ||
          fixedRoleKeys.has(`${day.date}|${seg16.personId}`)
        ) {
          continue;
        }

        const healthA = personMap.get(singleSeg.personId);
        const healthB = personMap.get(seg16.personId);
        const driverP = personMap.get(seg8.personId);
        if (!healthA || !healthB || !driverP) continue;

        const driverCanBoth =
          canTitleBeES(driverP.title) && driverP.canES && driverP.canYSP;
        const healthACanEs = canTitleBeES(healthA.title) && healthA.canES;
        const healthBCanEs = canTitleBeES(healthB.title) && healthB.canES;
        const orient1Legal = healthACanEs && driverP.canYSP && healthB.canYSP;
        const orient2Legal = driverCanBoth && healthBCanEs && healthA.canYSP;

        // Hard Rule: When AABT and ATT (4 Modül) work together, AABT is ALWAYS E.S.
        // - If healthA (24h single segment) is AABT and healthB (16h night segment) is ATT_4_MODUL (or driver is ATT_4_MODUL),
        //   healthA (24h AABT) MUST be in E.S., and the 8+16 split MUST be in YSP (`isEsSplit === false`).
        if (
          healthA.title === 'AABT' &&
          (healthB.title === 'ATT_4_MODUL' || driverP.title === 'ATT_4_MODUL')
        ) {
          if (isEsSplit && orient1Legal) {
            swapFullDayRoles(day);
          }
          continue;
        }
        // - If healthA (24h single segment) is ATT_4_MODUL and healthB (16h night segment) is AABT:
        //   if the 8h driver is also AABT (so orient2 puts AABTs in E.S. and ATT_4_MODUL in 24h YSP), ensure `isEsSplit === true`.
        if (healthA.title === 'ATT_4_MODUL' && healthB.title === 'AABT') {
          if (!isEsSplit && orient2Legal && driverP.title === 'AABT') {
            swapFullDayRoles(day);
          }
          continue;
        }

        if (!orient1Legal || !orient2Legal) continue;

        if (
          healthA.title === healthB.title &&
          driverP.title === healthA.title &&
          canTitleBeES(healthA.title)
        ) {
          flexList.push({ dIdx: d, kind: 'WORKER_UPGRADED' });
        }
      } else if (
        day.es.length === 2 &&
        day.ysp.length === 2 &&
        day.es[0].hours === 12 &&
        day.es[1].hours === 12 &&
        day.ysp[0].hours === 12 &&
        day.ysp[1].hours === 12
      ) {
        // Also normalize any 12+12 slot where AABT and ATT_4_MODUL work the exact same 12h window
        for (let k = 0; k < 2; k++) {
          const esSeg = day.es[k];
          const yspSeg = day.ysp[k];
          if (esSeg.startTime !== yspSeg.startTime || esSeg.hours !== yspSeg.hours) continue;
          if (
            fixedRoleKeys.has(`${day.date}|${esSeg.personId}`) ||
            fixedRoleKeys.has(`${day.date}|${yspSeg.personId}`)
          ) {
            continue;
          }
          const esP = personMap.get(esSeg.personId);
          const yspP = personMap.get(yspSeg.personId);
          if (
            esP &&
            yspP &&
            esP.title === 'ATT_4_MODUL' &&
            yspP.title === 'AABT' &&
            yspP.canES &&
            esP.canYSP
          ) {
            const tmpId = esSeg.personId;
            const tmpSup = esSeg.isSupport;
            esSeg.personId = yspSeg.personId;
            esSeg.isSupport = yspSeg.isSupport;
            yspSeg.personId = tmpId;
            yspSeg.isSupport = tmpSup;
          }
        }
      } else if (
        (day.es.length === 1 && day.es[0].hours === 24 && day.ysp.length === 2) ||
        (day.ysp.length === 1 && day.ysp[0].hours === 24 && day.es.length === 2)
      ) {
        // Non-worker 24h vs 12+12 (or 8+16) split day: if 24h person is AABT and split has ATT_4_MODUL (or vice versa),
        // ensure AABT is on E.S. when the 24h person is AABT and split is in E.S.
        const isEsSplit = day.es.length === 2;
        if (isEsSplit) {
          const ysp24 = day.ysp[0];
          const ysp24P = personMap.get(ysp24.personId);
          const esHasNonAabt = day.es.some((s) => personMap.get(s.personId)?.title !== 'AABT');
          const allEsCanYsp = day.es.every((s) => personMap.get(s.personId)?.canYSP);
          const anyLocked =
            fixedRoleKeys.has(`${day.date}|${ysp24.personId}`) ||
            day.es.some((s) => fixedRoleKeys.has(`${day.date}|${s.personId}`));
          if (
            !anyLocked &&
            ysp24P &&
            ysp24P.title === 'AABT' &&
            ysp24P.canES &&
            esHasNonAabt &&
            allEsCanYsp
          ) {
            swapFullDayRoles(day);
          }
        }
      }
    }
    return flexList;
  };

  const optimizeFlipsInPlace = (cand: DailyAssignment[]): number => {
    const flexList = collectFlexibleDaysAndNormalize(cand);
    let score = evaluateTitleBalanceScore(cand);
    if (flexList.length === 0) return score;

    for (let pass = 0; pass < 25; pass++) {
      let improved = false;

      // 1-day flips
      for (const flex of flexList) {
        flipDayRoles(cand, flex);
        const nextScore = evaluateTitleBalanceScore(cand);
        if (nextScore < score - 1e-6) {
          score = nextScore;
          improved = true;
        } else {
          flipDayRoles(cand, flex);
        }
      }

      // 2-day simultaneous flips (transfers 1 ES title from A to C via shared partner B without changing B's balance)
      for (let i = 0; i < flexList.length; i++) {
        for (let j = i + 1; j < flexList.length; j++) {
          const f1 = flexList[i];
          const f2 = flexList[j];
          flipDayRoles(cand, f1);
          flipDayRoles(cand, f2);
          const nextScore = evaluateTitleBalanceScore(cand);
          if (nextScore < score - 1e-6) {
            score = nextScore;
            improved = true;
          } else {
            flipDayRoles(cand, f1);
            flipDayRoles(cand, f2);
          }
        }
      }

      if (!improved) break;
    }

    return score;
  };

  let bestScore = optimizeFlipsInPlace(working);

  // Stage 2: If health-pool (ES_YSP) AABTs still have E.S. or YSP spread > 1
  // (e.g., one AABT happened to be paired with plain ATTs on almost every shift),
  // perform strictly constraint-preserving same-duration swaps (24h<->24h or 16h<->16h)
  // between high-ES and low-ES ES_YSP AABTs with ZERO change to hours, 16h counts, günaşırı, WANTs, or conflicts.
  const measureHealthAabtSpread = (cand: DailyAssignment[]) => {
    const esMap = new Map<string, number>();
    const yspMap = new Map<string, number>();
    for (const id of aabtIds) {
      esMap.set(id, 0);
      yspMap.set(id, 0);
    }
    for (const day of cand) {
      for (const s of day.es) {
        if (esMap.has(s.personId)) esMap.set(s.personId, (esMap.get(s.personId) || 0) + 1);
      }
      for (const s of day.ysp) {
        if (yspMap.has(s.personId)) yspMap.set(s.personId, (yspMap.get(s.personId) || 0) + 1);
      }
    }
    const esVals = aabtIds.map((id) => esMap.get(id) || 0);
    const yspVals = aabtIds.map((id) => yspMap.get(id) || 0);
    return {
      esMap,
      yspMap,
      esSpread: esVals.length > 1 ? Math.max(...esVals) - Math.min(...esVals) : 0,
      yspSpread: yspVals.length > 1 ? Math.max(...yspVals) - Math.min(...yspVals) : 0,
    };
  };

  if (aabtIds.length > 1 && runFinalValidator(working, data).length === 0) {
    const wantKeys = new Set(
      data.preferences.filter((r) => r.type === 'WANT').map((r) => `${r.date}|${r.personId}`)
    );
    const conflictPairSet = new Set(
      data.conflictPairs.map((cp) =>
        cp.person1 < cp.person2
          ? `${cp.person1}|${cp.person2}`
          : `${cp.person2}|${cp.person1}`
      )
    );

    const countConflicts = (cand: DailyAssignment[]): number => {
      if (conflictPairSet.size === 0) return 0;
      let total = 0;
      for (const day of cand) {
        const ids = Array.from(
          new Set([...day.es, ...day.ysp, ...day.src].map((s) => s.personId))
        );
        for (let i = 0; i < ids.length; i++) {
          for (let j = i + 1; j < ids.length; j++) {
            const k = ids[i] < ids[j] ? `${ids[i]}|${ids[j]}` : `${ids[j]}|${ids[i]}`;
            if (conflictPairSet.has(k)) total++;
          }
        }
      }
      return total;
    };

    const getEoMetrics = (cand: DailyAssignment[]) => {
      const sums = computeMonthlySummaries(cand, data);
      let allEo = 0;
      let avoidViol = 0;
      let minEo = 0;
      for (const s of sums) {
        if (!s.wantsEveryOtherDay) allEo += s.everyOtherCount;
        if (s.avoidEveryOtherDay && s.everyOtherCount > 0) avoidViol += s.everyOtherCount;
        if (s.minimizeEveryOtherDay) minEo += s.everyOtherCount;
      }
      return { allEo, avoidViol, minEo };
    };

    const dayHasPerson = (day: DailyAssignment, pid: string): boolean =>
      day.es.some((s) => s.personId === pid) ||
      day.ysp.some((s) => s.personId === pid) ||
      day.src.some((s) => s.personId === pid);

    for (let round = 0; round < 6; round++) {
      const spreadInfo = measureHealthAabtSpread(working);
      if (spreadInfo.esSpread <= 1 && spreadInfo.yspSpread <= 1) break;

      const baseEo = getEoMetrics(working);
      const baseConflicts = countConflicts(working);

      const sortedByEsDesc = [...aabtIds].sort(
        (a, b) => (spreadInfo.esMap.get(b) || 0) - (spreadInfo.esMap.get(a) || 0)
      );
      const sortedByEsAsc = [...sortedByEsDesc].reverse();

      const highSet = new Set(sortedByEsDesc.slice(0, 2));
      const lowSet = new Set(sortedByEsAsc.slice(0, 2));

      let bestSwapCand: DailyAssignment[] | null = null;
      let bestSwapScore = bestScore;

      type SlotRef = { personId: string; dIdx: number; role: 'ES' | 'YSP'; segIdx: number; hours: number };
      const allHealthSlots: SlotRef[] = [];
      const focusDays = new Set<number>();

      for (let d = 0; d < working.length; d++) {
        const day = working[d];
        for (const role of ['ES', 'YSP'] as const) {
          const arr = role === 'ES' ? day.es : day.ysp;
          for (let sIdx = 0; sIdx < arr.length; sIdx++) {
            const seg = arr[sIdx];
            const pid = seg.personId;
            if (!healthIdSet.has(pid)) continue;
            if (highSet.has(pid) || lowSet.has(pid)) {
              focusDays.add(d);
            }
            if (seg.hours !== 24 && seg.hours !== 16) continue;
            if (fixedRoleKeys.has(`${day.date}|${pid}`) || wantKeys.has(`${day.date}|${pid}`)) {
              continue;
            }
            if (day.src.some((s) => s.personId === pid)) continue;
            allHealthSlots.push({ personId: pid, dIdx: d, role, segIdx: sIdx, hours: seg.hours });
          }
        }
      }

      const worksAdjacent = (dIdx: number, pid: string, excludeDay: number): boolean => {
        if (dIdx - 1 >= 0 && dIdx - 1 !== excludeDay && dayHasPerson(working[dIdx - 1], pid)) return true;
        if (dIdx + 1 < working.length && dIdx + 1 !== excludeDay && dayHasPerson(working[dIdx + 1], pid)) return true;
        return false;
      };

      for (let i = 0; i < allHealthSlots.length; i++) {
        const s1 = allHealthSlots[i];
        for (let j = i + 1; j < allHealthSlots.length; j++) {
          const s2 = allHealthSlots[j];
          if (s1.personId === s2.personId || s1.dIdx === s2.dIdx || s1.hours !== s2.hours) continue;
          if (!focusDays.has(s1.dIdx) && !focusDays.has(s2.dIdx)) continue;
          if (dayHasPerson(working[s1.dIdx], s2.personId) || dayHasPerson(working[s2.dIdx], s1.personId)) {
            continue;
          }
          // O(1) adjacent-day pre-check before cloning
          if (
            worksAdjacent(s1.dIdx, s2.personId, s2.dIdx) ||
            worksAdjacent(s2.dIdx, s1.personId, s1.dIdx)
          ) {
            continue;
          }

          const cand = cloneAssignmentsDeep(working);
          const seg1 = s1.role === 'ES' ? cand[s1.dIdx].es[s1.segIdx] : cand[s1.dIdx].ysp[s1.segIdx];
          const seg2 = s2.role === 'ES' ? cand[s2.dIdx].es[s2.segIdx] : cand[s2.dIdx].ysp[s2.segIdx];
          seg1.personId = s2.personId;
          seg2.personId = s1.personId;

          const candScore = optimizeFlipsInPlace(cand);
          if (candScore >= bestSwapScore - 1e-6) continue;
          if (countConflicts(cand) > baseConflicts) continue;
          if (runFinalValidator(cand, data).length > 0) continue;
          const candEo = getEoMetrics(cand);
          if (
            candEo.avoidViol > baseEo.avoidViol ||
            candEo.minEo > baseEo.minEo ||
            candEo.allEo > baseEo.allEo
          ) {
            continue;
          }

          bestSwapScore = candScore;
          bestSwapCand = cand;
        }
      }

      if (!bestSwapCand) break;
      working = bestSwapCand;
      bestScore = bestSwapScore;
    }
  }

  if (runFinalValidator(working, data).length === 0) {
    return working;
  }
  return schedule;
}

/**
 * İşçi Sürücü Optimization Engine:
 * When `data.settings.workerDriverEnabled` is active:
 * - On every non-Sunday, non-holiday workday, İşçi Sürücü covers 09:00–17:00 (8h) SRC,
 *   leaving 17:00–09:00 (16h) SRC for SRC-pool drivers or driver-support personnel.
 * - Because SRC drivers prefer 24h shifts over 16h shifts:
 *   1. Upgrades SRC drivers' 16h shifts into continuous 24h shifts (8h YSP 09:00–17:00 + 16h SRC 17:00–09:00)
 *      by trimming 8 hours (09:00–17:00) equally / evenly from health personnel on that day
 *      (health person works 16h YSP 17:00–09:00).
 *   2. Redistributes remaining 16h SRC night shifts from SRC drivers to driver-support volunteers
 *      (Tier 1: Öncelikli Destek -> Tier 2: Sürücü Destek İstiyor -> Tier 3: canSRC if ALL_STATION),
 *      including atomic compound moves (e.g. 2 upgrades +16h & 1 support transfer -16h = 0h net change
 *      while eliminating 3 sixteen-hour shifts on the driver!).
 *   3. Strictly preserves equal/near-equal 8h trim distribution across health staff (maxTrim - minTrim <= 1),
 *      balanced monthly overtime across all personnel, 0 avoidable günaşırı, and all 16 hard rules.
 */
function applyWorkerDriverOptimization(
  initialAssignments: DailyAssignment[],
  data: StationWorkspaceData,
  phaseAOnly = false
): DailyAssignment[] {
  if (!isClassicWorkerDriverMode(data.settings)) return initialAssignments;

  let working = cloneAssignmentsDeep(initialAssignments);
  const personMap = new Map<string, Person>(data.personnel.map((p) => [p.id, p]));
  const healthPersonnelIds = data.personnel
    .filter((p) => p.primaryPool === 'ES_YSP')
    .map((p) => p.id);
  const srcPersonnelIds = data.personnel
    .filter((p) => p.primaryPool === 'SRC')
    .map((p) => p.id);

  // When 8-hour health trimming / 24h driver completion is DISABLED (`workerDriverCompleteTo24 === false`):
  // Do NOT trim any 8h shifts from health personnel! Health staff keep full 24h shifts, and SRC drivers
  // work 16h shifts on İşçi Sürücü workdays (+ 24h on Sundays/holidays). Only balance SRC shifts cleanly
  // among SRC drivers so their total hours and 16h shift counts stay closely equalized.
  if (!isWorkerDriverCompleteTo24Enabled(data.settings)) {
    if (phaseAOnly || srcPersonnelIds.length <= 1) return working;

    const lockedKeys = new Set([
      ...data.fixedSRC.map((f) => `${f.date}|${f.personId}`),
      ...data.workModels
        .filter((w) => Boolean(w.date && w.role && w.hours))
        .map((w) => `${w.date}|${w.personId}`),
      ...data.preferences
        .filter((pr) => pr.type === 'WANT')
        .map((pr) => `${pr.date}|${pr.personId}`),
    ]);
    const srcIdSet = new Set(srcPersonnelIds);

    const dayHasPersonLocal = (sched: DailyAssignment[], dIdx: number, pid: string): boolean => {
      if (dIdx < 0 || dIdx >= sched.length) return false;
      const d = sched[dIdx];
      return (
        d.es.some((s) => s.personId === pid) ||
        d.ysp.some((s) => s.personId === pid) ||
        d.src.some((s) => s.personId === pid)
      );
    };

    const min16DriverIdSetNoTrim = new Set(
      data.personnel
        .filter((p) => p.primaryPool === 'SRC' && Boolean(p.driverMin16Hours))
        .map((p) => p.id)
    );

    const scoreSrcDriversNoTrim = (sched: DailyAssignment[]) => {
      const sums = computeMonthlySummaries(sched, data);
      const srcSums = sums.filter((s) => srcIdSet.has(s.personId));
      const nonMin16SrcSums = srcSums.filter((s) => !min16DriverIdSetNoTrim.has(s.personId));
      const min16SrcSums = srcSums.filter((s) => min16DriverIdSetNoTrim.has(s.personId));
      const eqSrcSums = nonMin16SrcSums.length > 0 ? nonMin16SrcSums : srcSums;

      const deltas = eqSrcSums.map((s) => s.totalHours - (s.effectiveRequiredHours ?? s.normalHours));
      const shift16s = eqSrcSums.map((s) => s.shift16Count ?? 0);
      const deltaSpread = deltas.length > 1 ? Math.max(...deltas) - Math.min(...deltas) : 0;
      const s16Spread = shift16s.length > 1 ? Math.max(...shift16s) - Math.min(...shift16s) : 0;
      const meanDelta = deltas.reduce((a, b) => a + b, 0) / Math.max(1, deltas.length);
      const deltaVar = deltas.reduce((acc, v) => acc + (v - meanDelta) * (v - meanDelta), 0);

      let min16InversionExcess = 0;
      let min16Total16Count = 0;
      let min16OvertimeHours = 0;
      const minNonMin16Shift16 =
        nonMin16SrcSums.length > 0
          ? Math.min(...nonMin16SrcSums.map((s) => s.shift16Count ?? 0))
          : Infinity;
      for (const ms of min16SrcSums) {
        const c16 = ms.shift16Count ?? 0;
        min16Total16Count += c16;
        min16OvertimeHours += ms.overtimeHours;
        if (Number.isFinite(minNonMin16Shift16) && c16 > minNonMin16Shift16) {
          min16InversionExcess += c16 - minNonMin16Shift16;
        }
      }

      const eoTotal = sums
        .filter((s) => !s.wantsEveryOtherDay)
        .reduce((acc, s) => acc + s.everyOtherCount, 0);
      const avoidViol = sums
        .filter((s) => s.avoidEveryOtherDay && s.everyOtherCount > 0)
        .reduce((acc, s) => acc + s.everyOtherCount, 0);
      const minEoTotal = sums
        .filter((s) => s.minimizeEveryOtherDay)
        .reduce((acc, s) => acc + s.everyOtherCount, 0);
      return {
        score:
          min16InversionExcess * 500_000 +
          min16OvertimeHours * 18_000 +
          min16Total16Count * 35_000 +
          deltaSpread * 5000 +
          deltaVar * 40 +
          s16Spread * 800 +
          eoTotal * 120,
        deltaSpread,
        min16InversionExcess,
        eoTotal,
        avoidViol,
        minEoTotal,
        srcSums,
      };
    };

    const mustPassValid = runFinalValidator(working, data).length === 0;
    const isLegalNoTrim = (cand: DailyAssignment[]): boolean =>
      mustPassValid
        ? runFinalValidator(cand, data).length === 0
        : validateCoreScheduleRules(cand, data).length === 0;

    for (let iter = 0; iter < 25; iter++) {
      const base = scoreSrcDriversNoTrim(working);
      if (base.deltaSpread <= 8 && base.min16InversionExcess === 0 && min16DriverIdSetNoTrim.size === 0) {
        break;
      }

      let bestCand: DailyAssignment[] | null = null;
      let bestEval = base;

      const sortedDesc = [...base.srcSums].sort((a, b) => {
        const aMin16 = min16DriverIdSetNoTrim.has(a.personId) ? 1 : 0;
        const bMin16 = min16DriverIdSetNoTrim.has(b.personId) ? 1 : 0;
        if (aMin16 !== bMin16) return bMin16 - aMin16;
        return (
          b.totalHours -
          (b.effectiveRequiredHours ?? b.normalHours) -
          (a.totalHours - (a.effectiveRequiredHours ?? a.normalHours))
        );
      });
      const donors = sortedDesc;
      const receivers = [...base.srcSums]
        .filter((s) => !min16DriverIdSetNoTrim.has(s.personId) || s.totalHours < (s.effectiveRequiredHours ?? s.normalHours))
        .sort(
          (a, b) =>
            a.totalHours -
            (a.effectiveRequiredHours ?? a.normalHours) -
            (b.totalHours - (b.effectiveRequiredHours ?? b.normalHours))
        );

      // 1) Direct 16h or 24h SRC shift transfer from higher-delta driver to lower-delta driver
      for (const donor of donors) {
        for (const recv of receivers) {
          if (donor.personId === recv.personId) continue;
          for (let d = 0; d < working.length; d++) {
            const day = working[d];
            if (lockedKeys.has(`${day.date}|${donor.personId}`)) continue;
            if (dayHasPersonLocal(working, d, recv.personId)) continue;
            const sIdx = day.src.findIndex(
              (s) => s.personId === donor.personId && (s.hours === 16 || s.hours === 24)
            );
            if (sIdx === -1) continue;

            const cand = cloneAssignmentsDeep(working);
            cand[d].src[sIdx].personId = recv.personId;
            cand[d].src[sIdx].isSupport = false;
            const ev = scoreSrcDriversNoTrim(cand);
            if (ev.score >= bestEval.score - 1e-6) continue;
            if (ev.avoidViol > base.avoidViol || ev.minEoTotal > base.minEoTotal || ev.eoTotal > base.eoTotal) {
              continue;
            }
            if (!isLegalNoTrim(cand)) continue;
            bestEval = ev;
            bestCand = cand;
          }
        }
      }

      // 2) Fine-grain ±8h swap: donor's 24h Sunday/holiday SRC <-> receiver's 16h workday SRC
      for (const donor of donors) {
        for (const recv of receivers) {
          if (donor.personId === recv.personId) continue;
          for (let d24 = 0; d24 < working.length; d24++) {
            const day24 = working[d24];
            if (lockedKeys.has(`${day24.date}|${donor.personId}`)) continue;
            if (dayHasPersonLocal(working, d24, recv.personId)) continue;
            const idx24 = day24.src.findIndex(
              (s) => s.personId === donor.personId && s.hours === 24
            );
            if (idx24 === -1) continue;

            for (let d16 = 0; d16 < working.length; d16++) {
              if (d16 === d24) continue;
              const day16 = working[d16];
              if (lockedKeys.has(`${day16.date}|${recv.personId}`)) continue;
              if (dayHasPersonLocal(working, d16, donor.personId)) continue;
              const idx16 = day16.src.findIndex(
                (s) => s.personId === recv.personId && s.hours === 16
              );
              if (idx16 === -1) continue;

              const cand = cloneAssignmentsDeep(working);
              cand[d24].src[idx24].personId = recv.personId;
              cand[d24].src[idx24].isSupport = false;
              cand[d16].src[idx16].personId = donor.personId;
              cand[d16].src[idx16].isSupport = false;
              const ev = scoreSrcDriversNoTrim(cand);
              if (ev.score >= bestEval.score - 1e-6) continue;
              if (ev.avoidViol > base.avoidViol || ev.minEoTotal > base.minEoTotal || ev.eoTotal > base.eoTotal) {
                continue;
              }
              if (!isLegalNoTrim(cand)) continue;
              bestEval = ev;
              bestCand = cand;
            }
          }
        }
      }

      if (!bestCand) break;
      working = bestCand;
    }

    return working;
  }

  const lockedWorkModelKeys = new Set(
    data.workModels
      .filter((w) => Boolean(w.date && w.role && w.hours))
      .map((w) => `${w.date}|${w.personId}`)
  );
  const lockedFixedSrcKeys = new Set(data.fixedSRC.map((f) => `${f.date}|${f.personId}`));
  const wantKeys = new Set(
    data.preferences
      .filter((pr) => pr.type === 'WANT')
      .map((pr) => `${pr.date}|${pr.personId}`)
  );

  type UpgradeMode = 'YSP' | 'ES_DIRECT' | 'ES_SWAP';

  const isWorkingOnDay = (sched: DailyAssignment[], dIdx: number, pid: string): boolean => {
    if (dIdx < 0 || dIdx >= sched.length) return false;
    const d = sched[dIdx];
    return (
      d.es.some((s) => s.personId === pid) ||
      d.ysp.some((s) => s.personId === pid) ||
      d.src.some((s) => s.personId === pid)
    );
  };

  const recomputeDayFlagsLocal = (day: DailyAssignment) => {
    day.splitModeES_YSP =
      day.es.length > 1 || day.ysp.length > 1
        ? [...day.es, ...day.ysp].some((s) => s.hours === 8 || s.hours === 16)
          ? '8+16'
          : '12+12'
        : '24';
    day.splitModeSRC =
      day.src.length > 1
        ? day.src.some((s) => s.hours === 8 || s.hours === 16)
          ? '8+16'
          : '12+12'
        : '24';
    day.usedSupportES_YSP = [...day.es, ...day.ysp].some((s) => s.isSupport);
    day.usedSupportSRC = day.src.some((s) => s.isSupport);
  };

  // Returns standalone (non-upgraded) 16h SRC night segment on a worker-driver workday, if any
  const getStandalone16hSrcNightSeg = (day: DailyAssignment): AssignmentSegment | null => {
    if (!isWorkerDriverWorkday(day.date, data.settings)) return null;
    if (day.src.length !== 2) return null;
    const hasWd = day.src.some((s) => isWorkerDriverId(s.personId) && s.hours === 8);
    if (!hasWd) return null;
    const nightSeg = day.src.find(
      (s) => !isWorkerDriverId(s.personId) && s.hours === 16 && s.startTime === '17:00'
    );
    if (!nightSeg) return null;
    const alreadyUpgraded = [...day.ysp, ...day.es].some(
      (s) => s.personId === nightSeg.personId && s.hours === 8 && s.startTime === '09:00'
    );
    return alreadyUpgraded ? null : nightSeg;
  };

  const getHealthTrimCounts = (sched: DailyAssignment[]): Map<string, number> => {
    const counts = new Map<string, number>();
    for (const hid of healthPersonnelIds) counts.set(hid, 0);
    for (const day of sched) {
      for (const segList of [day.ysp, day.es]) {
        if (segList.length === 2) {
          const hasDriverComp = segList.some((s) => isDriver24hCompletionSegment(s, day, data));
          if (hasDriverComp) {
            const trimmedSeg = segList.find((s) => s.hours === 16 && s.startTime === '17:00');
            if (trimmedSeg && counts.has(trimmedSeg.personId)) {
              counts.set(trimmedSeg.personId, (counts.get(trimmedSeg.personId) || 0) + 1);
            }
          }
        }
      }
    }
    return counts;
  };

  // Per-person maximum 8h trim cap map (for health personnel where user specified `max8HourTrimCount`)
  const maxTrimCapMap = new Map<string, number>();
  for (const p of data.personnel) {
    if (
      p.primaryPool === 'ES_YSP' &&
      typeof p.max8HourTrimCount === 'number' &&
      !isNaN(p.max8HourTrimCount) &&
      p.max8HourTrimCount >= 0
    ) {
      maxTrimCapMap.set(p.id, Math.floor(p.max8HourTrimCount));
    }
  }
  const getPersonMaxTrimCap = (personId: string): number => {
    const cap = maxTrimCapMap.get(personId);
    return typeof cap === 'number' ? cap : Infinity;
  };
  const uncappedHealthIds = healthPersonnelIds.filter((id) => !maxTrimCapMap.has(id));
  const min16DriverIdSet = new Set(
    data.personnel
      .filter((p) => p.primaryPool === 'SRC' && Boolean(p.driverMin16Hours))
      .map((p) => p.id)
  );

  // Try upgrading driver D's 16h SRC shift on dayIdx to 24h by trimming 8h from health person H on dayIdx.
  // Supports:
  // - 'YSP': driver 8h YSP (09:00–17:00) + yspP 16h YSP (17:00–09:00)
  // - 'ES_DIRECT': when driver is AABT or ATT (4 Modül), driver 8h E.S. (09:00–17:00) + esP 16h E.S. (17:00–09:00)
  // - 'ES_SWAP': when driver is plain ATT and day's YSP can be E.S., promote yspP -> 24h E.S. and trim esP into 16h YSP
  const buildUpgradeCandidate = (
    base: DailyAssignment[],
    dayIdx: number,
    driverId: string,
    mode: UpgradeMode,
    currentTrimsMap?: Map<string, number>
  ): { cand: DailyAssignment[]; trimmedHealthId: string } | null => {
    const day = base[dayIdx];
    if (!isWorkerDriverWorkday(day.date, data.settings)) return null;
    if (day.es.length !== 1 || day.es[0].hours !== 24) return null;
    if (day.ysp.length !== 1 || day.ysp[0].hours !== 24) return null;
    const nightSrc = getStandalone16hSrcNightSeg(day);
    if (!nightSrc || nightSrc.personId !== driverId) return null;

    const drv = personMap.get(driverId);
    const esP = personMap.get(day.es[0].personId);
    const yspP = personMap.get(day.ysp[0].personId);
    if (!drv || !esP || !yspP) return null;

    const targetHealthId = mode === 'YSP' ? yspP.id : esP.id;
    const maxCap = getPersonMaxTrimCap(targetHealthId);
    if (maxCap <= 0) return null;
    if (Number.isFinite(maxCap)) {
      const trimsNow = currentTrimsMap ?? getHealthTrimCounts(base);
      if ((trimsNow.get(targetHealthId) || 0) >= maxCap) return null;
    }

    const cand = cloneAssignmentsDeep(base);
    if (mode === 'YSP') {
      if (yspP.primaryPool !== 'ES_YSP') return null;
      if (lockedWorkModelKeys.has(`${day.date}|${yspP.id}`)) return null;
      cand[dayIdx].ysp = [
        {
          personId: driverId,
          role: 'YSP',
          startTime: '09:00',
          endTime: '17:00',
          hours: 8,
          isSupport: false,
        },
        {
          personId: yspP.id,
          role: 'YSP',
          startTime: '17:00',
          endTime: '09:00',
          hours: 16,
          isSupport: false,
        },
      ];
      recomputeDayFlagsLocal(cand[dayIdx]);
      return { cand, trimmedHealthId: yspP.id };
    } else if (mode === 'ES_DIRECT') {
      if (!canTitleBeES(drv.title)) return null;
      if (esP.primaryPool !== 'ES_YSP') return null;
      if (lockedWorkModelKeys.has(`${day.date}|${esP.id}`)) return null;
      cand[dayIdx].es = [
        {
          personId: driverId,
          role: 'ES',
          startTime: '09:00',
          endTime: '17:00',
          hours: 8,
          isSupport: false,
        },
        {
          personId: esP.id,
          role: 'ES',
          startTime: '17:00',
          endTime: '09:00',
          hours: 16,
          isSupport: false,
        },
      ];
      recomputeDayFlagsLocal(cand[dayIdx]);
      return { cand, trimmedHealthId: esP.id };
    } else {
      // ES_SWAP fallback (when driver cannot serve as E.S. directly)
      if (canTitleBeES(drv.title)) return null;
      if (esP.primaryPool !== 'ES_YSP') return null;
      if (lockedWorkModelKeys.has(`${day.date}|${esP.id}`)) return null;
      if (lockedWorkModelKeys.has(`${day.date}|${yspP.id}`)) return null;
      if (!canTitleBeES(yspP.title) || !yspP.canES) return null;
      cand[dayIdx].es = [
        {
          personId: yspP.id,
          role: 'ES',
          startTime: '09:00',
          endTime: '09:00',
          hours: 24,
          isSupport: yspP.primaryPool === 'SRC',
        },
      ];
      cand[dayIdx].ysp = [
        {
          personId: driverId,
          role: 'YSP',
          startTime: '09:00',
          endTime: '17:00',
          hours: 8,
          isSupport: false,
        },
        {
          personId: esP.id,
          role: 'YSP',
          startTime: '17:00',
          endTime: '09:00',
          hours: 16,
          isSupport: false,
        },
      ];
      recomputeDayFlagsLocal(cand[dayIdx]);
      return { cand, trimmedHealthId: esP.id };
    }
  };

  // Revert an upgraded workday back to a standalone 16h SRC night shift + 24h health shift (YSP or ES)
  const buildRevertUpgradeCandidate = (
    base: DailyAssignment[],
    dayIdx: number
  ): { cand: DailyAssignment[]; driverId: string; restoredHealthId: string } | null => {
    const day = base[dayIdx];
    if (!isWorkerDriverWorkday(day.date, data.settings)) return null;

    for (const slot of ['ysp', 'es'] as const) {
      const segs = day[slot];
      if (segs.length !== 2) continue;
      const dayComp = segs.find((s) => s.hours === 8 && s.startTime === '09:00');
      const nightHealth = segs.find((s) => s.hours === 16 && s.startTime === '17:00');
      if (!dayComp || !nightHealth) continue;
      const driverId = dayComp.personId;
      const restoredHealthId = nightHealth.personId;
      const drv = personMap.get(driverId);
      const hlth = personMap.get(restoredHealthId);
      if (!drv || drv.primaryPool !== 'SRC') continue;
      if (!hlth || hlth.primaryPool !== 'ES_YSP') continue;
      const hasMatchingNightSrc = day.src.some(
        (s) => s.personId === driverId && s.hours === 16 && s.startTime === '17:00'
      );
      if (!hasMatchingNightSrc) continue;

      const cand = cloneAssignmentsDeep(base);
      cand[dayIdx][slot] = [
        {
          personId: restoredHealthId,
          role: slot === 'es' ? 'ES' : 'YSP',
          startTime: '09:00',
          endTime: '09:00',
          hours: 24,
          isSupport: false,
        },
      ];
      recomputeDayFlagsLocal(cand[dayIdx]);
      return { cand, driverId, restoredHealthId };
    }
    return null;
  };

  // Try transferring a driver's standalone 16h SRC night shift on dayIdx to a driver-support health worker S
  const build16hSupportTransferCandidate = (
    base: DailyAssignment[],
    dayIdx: number,
    driverId: string,
    supportPersonId: string
  ): DailyAssignment[] | null => {
    const day = base[dayIdx];
    const nightSrc = getStandalone16hSrcNightSeg(day);
    if (!nightSrc || nightSrc.personId !== driverId) return null;
    if (lockedFixedSrcKeys.has(`${day.date}|${driverId}`)) return null;
    if (wantKeys.has(`${day.date}|${driverId}`)) return null;
    const sp = personMap.get(supportPersonId);
    if (!sp || sp.primaryPool !== 'ES_YSP' || !sp.canSRC) return null;
    // Fast O(1) day & consecutive-day filter (16h/24h shifts require 24h rest before & after)
    if (
      isWorkingOnDay(base, dayIdx, supportPersonId) ||
      isWorkingOnDay(base, dayIdx - 1, supportPersonId) ||
      isWorkingOnDay(base, dayIdx + 1, supportPersonId)
    ) {
      return null;
    }

    const cand = cloneAssignmentsDeep(base);
    const sIdx = cand[dayIdx].src.findIndex(
      (s) => s.personId === driverId && s.hours === 16 && s.startTime === '17:00'
    );
    if (sIdx < 0) return null;
    cand[dayIdx].src[sIdx] = {
      personId: supportPersonId,
      role: 'SRC',
      startTime: '17:00',
      endTime: '09:00',
      hours: 16,
      isSupport: true,
    };
    recomputeDayFlagsLocal(cand[dayIdx]);
    return cand;
  };

  // Build valid 24h health-shift relays (ES or YSP, with automatic ES<->YSP partner flip when needed)
  // from `donorHealthId` to any of `targetReceiverIds` so a driver-support volunteer can hand off a
  // 24h health shift to a trimmed colleague atomically!
  const buildHealth24hRelayCandidates = (
    base: DailyAssignment[],
    donorHealthId: string,
    targetReceiverIds: string[],
    maxPerReceiver = 2
  ): DailyAssignment[][] => {
    const results: DailyAssignment[][] = [];
    for (const recvId of targetReceiverIds) {
      if (recvId === donorHealthId) continue;
      const recvP = personMap.get(recvId);
      if (!recvP || recvP.primaryPool !== 'ES_YSP') continue;

      let foundForRecv = 0;
      for (let dIdx = 0; dIdx < base.length && foundForRecv < maxPerReceiver; dIdx++) {
        const day = base[dIdx];
        if (day.es.length !== 1 || day.ysp.length !== 1) continue;
        if (day.es[0].hours !== 24 || day.ysp[0].hours !== 24) continue;
        if (
          isWorkingOnDay(base, dIdx, recvId) ||
          isWorkingOnDay(base, dIdx - 1, recvId) ||
          isWorkingOnDay(base, dIdx + 1, recvId)
        ) {
          continue;
        }

        const isDonorEs = day.es[0].personId === donorHealthId;
        const isDonorYsp = day.ysp[0].personId === donorHealthId;
        if (!isDonorEs && !isDonorYsp) continue;
        if (lockedWorkModelKeys.has(`${day.date}|${donorHealthId}`)) continue;
        if (wantKeys.has(`${day.date}|${donorHealthId}`)) continue;

        const partnerId = isDonorEs ? day.ysp[0].personId : day.es[0].personId;
        const partnerP = personMap.get(partnerId);
        if (!partnerP) continue;

        const cand = cloneAssignmentsDeep(base);
        const recvCanBeEs = canTitleBeES(recvP.title) && recvP.canES;
        const partnerCanBeEs = canTitleBeES(partnerP.title) && partnerP.canES;
        const partnerLocked = lockedWorkModelKeys.has(`${day.date}|${partnerId}`);

        if (isDonorEs) {
          // If recv can be ES (and isn't ATT_4_MODUL paired with an unlocked AABT), put recv in ES
          if (
            recvCanBeEs &&
            !(recvP.title === 'ATT_4_MODUL' && partnerP.title === 'AABT' && partnerCanBeEs && !partnerLocked)
          ) {
            cand[dIdx].es[0].personId = recvId;
            cand[dIdx].es[0].isSupport = false;
          } else if (partnerCanBeEs && !partnerLocked && recvP.canYSP) {
            // Flip partner -> ES and assign recv -> YSP
            cand[dIdx].es[0] = {
              personId: partnerId,
              role: 'ES',
              startTime: '09:00',
              endTime: '09:00',
              hours: 24,
              isSupport: partnerP.primaryPool === 'SRC',
            };
            cand[dIdx].ysp[0] = {
              personId: recvId,
              role: 'YSP',
              startTime: '09:00',
              endTime: '09:00',
              hours: 24,
              isSupport: false,
            };
          } else {
            continue;
          }
        } else {
          // Donor was YSP
          if (
            recvP.canYSP &&
            !(partnerP.title === 'ATT_4_MODUL' && recvP.title === 'AABT' && recvCanBeEs && !partnerLocked && partnerP.canYSP)
          ) {
            cand[dIdx].ysp[0].personId = recvId;
            cand[dIdx].ysp[0].isSupport = false;
          } else if (recvCanBeEs && !partnerLocked && partnerP.canYSP) {
            cand[dIdx].es[0] = {
              personId: recvId,
              role: 'ES',
              startTime: '09:00',
              endTime: '09:00',
              hours: 24,
              isSupport: false,
            };
            cand[dIdx].ysp[0] = {
              personId: partnerId,
              role: 'YSP',
              startTime: '09:00',
              endTime: '09:00',
              hours: 24,
              isSupport: partnerP.primaryPool === 'SRC',
            };
          } else {
            continue;
          }
        }

        recomputeDayFlagsLocal(cand[dIdx]);
        if (validateCoreScheduleRules(cand, data).length === 0) {
          results.push(cand);
          foundForRecv++;
        }
      }
    }
    return results;
  };

  // Identify driver-support candidates ranked by priority:
  // Tier 1: wantsDriverSupport + supportPriority
  // Tier 2: wantsDriverSupport
  // Tier 3 (only if ALL_STATION): canSRC
  const balanceScope = getEffectiveOvertimeBalanceScope(data);
  const volunteerDriverSupports = data.personnel.filter(
    (p) => p.primaryPool === 'ES_YSP' && p.canSRC && p.wantsDriverSupport
  );
  const driverSupportCandidates = (
    volunteerDriverSupports.length > 0
      ? volunteerDriverSupports
      : data.personnel.filter(
          (p) => p.primaryPool === 'ES_YSP' && p.canSRC && balanceScope === 'ALL_STATION'
        )
  ).sort((a, b) => {
    const tierA = getSupportTier(a, 'SRC', true);
    const tierB = getSupportTier(b, 'SRC', true);
    if (tierA !== tierB) return tierA - tierB;
    return a.name.localeCompare(b.name, 'tr-TR');
  });

  // Compute effective minimum hours floor per person (matches validateMinimumRequiredHours exactly)
  const initialSumsForFloor = computeMonthlySummaries(working, data);
  const totalRegularMonthHours = initialSumsForFloor.reduce((acc, s) => acc + s.totalHours, 0);
  const totalEffectiveRequiredHours = initialSumsForFloor.reduce(
    (acc, s) => acc + (s.effectiveRequiredHours ?? s.normalHours),
    0
  );
  let workerDeficitFloorStep = 0;
  if (totalRegularMonthHours < totalEffectiveRequiredHours && initialSumsForFloor.length > 0) {
    const deficitPerPerson =
      (totalEffectiveRequiredHours - totalRegularMonthHours) / initialSumsForFloor.length;
    workerDeficitFloorStep = Math.ceil(deficitPerPerson / 8) * 8 + 8;
  }
  const minAllowedFloorMap = new Map<string, number>();
  for (const s of initialSumsForFloor) {
    const req = s.effectiveRequiredHours ?? s.normalHours;
    minAllowedFloorMap.set(s.personId, Math.max(0, req - workerDeficitFloorStep));
  }

  // Helper: evaluate worker-driver schedule quality (lower is better)
  const evaluateWorkerDriverQuality = (sched: DailyAssignment[], allowEveryOther = false) => {
    const sums = computeMonthlySummaries(sched, data);
    const trims = getHealthTrimCounts(sched);
    const equalityHealthPoolIds =
      uncappedHealthIds.length > 0 ? uncappedHealthIds : healthPersonnelIds;
    const trimVals = equalityHealthPoolIds.map((id) => trims.get(id) || 0);
    const maxTrim = trimVals.length > 0 ? Math.max(...trimVals) : 0;
    const minTrim = trimVals.length > 0 ? Math.min(...trimVals) : 0;
    const trimSpread = maxTrim - minTrim;

    let trimCapViolationExcess = 0;
    for (const [hid, cap] of maxTrimCapMap.entries()) {
      const c = trims.get(hid) || 0;
      if (c > cap) {
        trimCapViolationExcess += c - cap;
      }
    }

    let driver16Count = 0;
    let maxDriverShiftCount = 0;
    let totalEveryOther = 0;
    let avoidViolations = 0;
    let minEoTotal = 0;
    let nonWantOt = 0;
    let belowFloorHours = 0;
    let belowReqHours = 0;

    const all16Vals: number[] = [];
    const health16Vals: number[] = [];
    const uncappedHealth16Vals: number[] = [];
    const driver16Vals: number[] = [];
    const uncappedDriver16Vals: number[] = [];
    const allShiftCounts: number[] = [];

    const nonMin16Driver16Vals: number[] = [];
    const min16Driver16Vals: number[] = [];
    let min16Driver16Count = 0;
    let min16DriverOvertimeHours = 0;

    for (const s of sums) {
      const req = s.effectiveRequiredHours ?? s.normalHours;
      const floor = minAllowedFloorMap.get(s.personId) ?? req;
      if (s.totalHours < floor) belowFloorHours += floor - s.totalHours;
      if (s.totalHours < req) belowReqHours += req - s.totalHours;
      const s16 = s.shift16Count ?? 0;
      allShiftCounts.push(s.shiftCount);
      if (s.primaryPool === 'SRC') {
        const isMin16Drv = min16DriverIdSet.has(s.personId);
        if (!isMin16Drv) {
          all16Vals.push(s16);
          nonMin16Driver16Vals.push(s16);
        } else {
          min16Driver16Vals.push(s16);
          min16Driver16Count += s16;
          min16DriverOvertimeHours += s.overtimeHours;
        }
        driver16Count += s16;
        driver16Vals.push(s16);
        const maxFeasible16AtShiftCount = Math.floor((24 * s.shiftCount - floor) / 8);
        if (
          !isMin16Drv &&
          (s16 < maxFeasible16AtShiftCount || s.totalHours - 8 >= floor)
        ) {
          uncappedDriver16Vals.push(s16);
        }
        if (s.shiftCount > maxDriverShiftCount) maxDriverShiftCount = s.shiftCount;
      } else {
        health16Vals.push(s16);
        if (!maxTrimCapMap.has(s.personId)) {
          all16Vals.push(s16);
          uncappedHealth16Vals.push(s16);
        } else {
          const cap = maxTrimCapMap.get(s.personId)!;
          if ((trims.get(s.personId) || 0) < cap) {
            uncappedHealth16Vals.push(s16);
          }
        }
      }
      if (s.avoidEveryOtherDay) avoidViolations += s.everyOtherCount;
      if (s.minimizeEveryOtherDay) minEoTotal += s.everyOtherCount;
      if (!s.wantsEveryOtherDay) totalEveryOther += s.everyOtherCount;
      if ((!s.wantsOvertime || s.driverMin16Hours) && s.overtimeHours > 0) {
        nonWantOt += s.overtimeHours;
      }
    }

    const eqHealth16Source =
      uncappedHealthIds.length > 0
        ? sums
            .filter((s) => s.primaryPool === 'ES_YSP' && !maxTrimCapMap.has(s.personId))
            .map((s) => s.shift16Count ?? 0)
        : health16Vals;

    const maxAll16 = all16Vals.length > 0 ? Math.max(...all16Vals) : 0;
    const minAll16 = all16Vals.length > 0 ? Math.min(...all16Vals) : 0;
    const all16Spread = maxAll16 - minAll16;
    const avgAll16 =
      all16Vals.length > 0 ? all16Vals.reduce((a, b) => a + b, 0) / all16Vals.length : 0;
    const sumSq16 = all16Vals.reduce((acc, v) => acc + (v - avgAll16) * (v - avgAll16), 0);

    const maxHealth16 = health16Vals.length > 0 ? Math.max(...health16Vals) : 0;
    const minHealth16 =
      uncappedHealth16Vals.length > 0
        ? Math.min(...uncappedHealth16Vals)
        : health16Vals.length > 0
        ? Math.min(...health16Vals)
        : 0;
    const eqMaxHealth16 = eqHealth16Source.length > 0 ? Math.max(...eqHealth16Source) : 0;
    const eqMinHealth16 = eqHealth16Source.length > 0 ? Math.min(...eqHealth16Source) : 0;
    const health16Spread = eqMaxHealth16 - eqMinHealth16;

    const eqDriver16Source =
      nonMin16Driver16Vals.length > 0 ? nonMin16Driver16Vals : driver16Vals;
    const maxDriver16 = eqDriver16Source.length > 0 ? Math.max(...eqDriver16Source) : 0;
    const minDriver16 = eqDriver16Source.length > 0 ? Math.min(...eqDriver16Source) : 0;
    const effectiveMinDriver16 =
      uncappedDriver16Vals.length > 0 ? Math.min(...uncappedDriver16Vals) : minDriver16;
    const driver16Spread = maxDriver16 - minDriver16;

    // Enforce "Sürücüler İçin Min 16 Saat": any driver with driverMin16Hours active must have the
    // minimum 16h shift count among all drivers (min16Drv <= minNonMin16Drv) and as few 16h shifts as possible!
    let min16DriverInversionExcess = 0;
    if (min16Driver16Vals.length > 0 && nonMin16Driver16Vals.length > 0) {
      const lowestRegularDriver16 = Math.min(...nonMin16Driver16Vals);
      for (const m16 of min16Driver16Vals) {
        if (m16 > lowestRegularDriver16) {
          min16DriverInversionExcess += m16 - lowestRegularDriver16;
        }
      }
    }

    // Hard preference rule: in İşçi Sürücü mode, regular SRC drivers' 16h shift count must be >= every health worker's 16h shift count
    // (drivers with `driverMin16Hours` are explicitly permitted to have fewer 16h shifts!).
    const maxHealthOverDriver16 =
      eqDriver16Source.length > 0 && health16Vals.length > 0
        ? Math.max(0, maxHealth16 - minDriver16)
        : 0;
    let healthOverDriver16Excess = 0;
    let uncappedHealthOverDriver16Excess = 0;
    if (eqDriver16Source.length > 0 && health16Vals.length > 0) {
      for (const h16 of health16Vals) {
        if (h16 > minDriver16) {
          healthOverDriver16Excess += h16 - minDriver16;
        }
        if (h16 > effectiveMinDriver16) {
          uncappedHealthOverDriver16Excess += h16 - effectiveMinDriver16;
        }
      }
    }

    const maxShiftCount = allShiftCounts.length > 0 ? Math.max(...allShiftCounts) : 0;
    const minShiftCount = allShiftCounts.length > 0 ? Math.min(...allShiftCounts) : 0;
    const shiftCountSpread = maxShiftCount - minShiftCount;
    const avgShiftCount =
      allShiftCounts.length > 0
        ? allShiftCounts.reduce((a, b) => a + b, 0) / allShiftCounts.length
        : 0;
    const sumSqShiftCount = allShiftCounts.reduce(
      (acc, v) => acc + (v - avgShiftCount) * (v - avgShiftCount),
      0
    );

    const otWanters = sums.filter((s) => s.wantsOvertime && !s.driverMin16Hours);
    const balanceCohort = otWanters.length > 0 ? otWanters : sums;
    const getNetDelta = (s: PersonMonthlySummary) =>
      s.totalHours - (s.effectiveRequiredHours ?? s.normalHours);

    const allNets = balanceCohort.map(getNetDelta);
    const esNets = balanceCohort.filter((s) => s.primaryPool === 'ES_YSP').map(getNetDelta);
    const srcNets = balanceCohort.filter((s) => s.primaryPool === 'SRC').map(getNetDelta);

    const globalNetSpread = allNets.length > 1 ? Math.max(...allNets) - Math.min(...allNets) : 0;
    const esNetSpread = esNets.length > 1 ? Math.max(...esNets) - Math.min(...esNets) : 0;
    const srcNetSpread = srcNets.length > 1 ? Math.max(...srcNets) - Math.min(...srcNets) : 0;

    const avgNet =
      allNets.length > 0 ? allNets.reduce((a, b) => a + b, 0) / allNets.length : 0;
    const avgEsNet =
      esNets.length > 0 ? esNets.reduce((a, b) => a + b, 0) / esNets.length : avgNet;
    const avgSrcNet =
      srcNets.length > 0 ? srcNets.reduce((a, b) => a + b, 0) / srcNets.length : avgNet;

    let sumSqNet = 0;
    for (const s of balanceCohort) {
      const leaveRed = getPersonLeaveHoursReduction(s, data.settings.requiredHours);
      const baseAvg =
        balanceScope === 'WITHIN_POOL'
          ? s.primaryPool === 'SRC'
            ? avgSrcNet
            : avgEsNet
          : avgNet;
      const target =
        typeof s.targetOvertimeHours === 'number'
          ? s.targetOvertimeHours
          : leaveRed > 0
          ? baseAvg - 12
          : s.overtimePriority
          ? baseAvg + 8
          : baseAvg;
      const diff = getNetDelta(s) - target;
      sumSqNet += diff * diff;
    }

    const supportFairness = computeSupportFairnessMetrics(sched, personMap, data.personnel);
    const volunteerSpreadPenalty = Math.max(
      0,
      supportFairness.supportFairnessPenalty - supportFairness.unwantedSupportCount * 10_000
    );
    // Keep priority support (+1 notch) fair and strongly prefer wantsDriverSupport over unwanted Tier 3
    const supportTierPenalty =
      supportFairness.unwantedSupportCount * 95_000 + volunteerSpreadPenalty * 25;

    const globalWeight = balanceScope === 'ALL_STATION' ? 420 : 140;
    const globalExcessWeight = balanceScope === 'ALL_STATION' ? 6_000 : 1_800;
    const poolWeight = balanceScope === 'ALL_STATION' ? 280 : 480;
    const minEoWeight = allowEveryOther ? 11_000 : 140_000;
    const totalEoWeight = allowEveryOther ? 8_500 : 90_000;

    // Reward freeing low-16h health workers who are trapped at their hours floor and cannot be trimmed yet
    let trappedLow16Count = 0;
    const low16Cutoff = Math.floor(avgAll16);
    if (all16Spread > 1 && low16Cutoff > 0) {
      for (const s of sums) {
        if (s.primaryPool !== 'ES_YSP') continue;
        const cap = getPersonMaxTrimCap(s.personId);
        if ((trims.get(s.personId) || 0) >= cap) continue;
        const req = s.effectiveRequiredHours ?? s.normalHours;
        const floor = minAllowedFloorMap.get(s.personId) ?? req;
        if ((s.shift16Count ?? 0) < low16Cutoff && s.totalHours - 8 < floor) {
          trappedLow16Count++;
        }
      }
    }

    // Score prioritizes:
    // 1. Zero trimCapViolationExcess, zero floor violation, zero avoidEveryOtherDay violation, no overtime on !wantsOvertime / driverMin16Hours
    // 2. Strictly enforce driverMin16Hours driver having the minimum 16h shifts among drivers (min16DriverInversionExcess === 0)
    // 3. Strictly enforce regular driver16 >= health16 (health worker NEVER has more 16h shifts than a regular driver)
    // 4. Close monthly hours / overtime across personnel
    // 5. Equalizing 8h trims / 16h shift counts across uncapped health personnel & lowering drivers' total shift counts
    // 6. Fair driver-support distribution (wantsDriverSupport with +1 notch for supportPriority)
    const score =
      trimCapViolationExcess * 5_000_000 +
      belowFloorHours * 200_000 +
      belowReqHours * 1_000 +
      avoidViolations * 1_000_000 +
      min16DriverInversionExcess * 650_000 +
      min16DriverOvertimeHours * 18_000 +
      min16Driver16Count * 65_000 +
      maxHealthOverDriver16 * 320_000 +
      healthOverDriver16Excess * 150_000 +
      uncappedHealthOverDriver16Excess * 150_000 +
      minEoTotal * minEoWeight +
      totalEveryOther * totalEoWeight +
      nonWantOt * 1_800 +
      Math.max(0, globalNetSpread - 16) * globalExcessWeight +
      globalNetSpread * globalWeight +
      Math.max(0, esNetSpread - 16) * 3_500 +
      Math.max(0, srcNetSpread - 16) * 3_500 +
      (esNetSpread + srcNetSpread) * poolWeight +
      sumSqNet * 24 +
      Math.max(0, all16Spread - 1) * 48_000 +
      all16Spread * 6_500 +
      Math.round(sumSq16 * 5_500) +
      Math.max(0, health16Spread - 1) * 18_000 +
      Math.max(0, trimSpread - 1) * 28_000 +
      Math.max(0, driver16Spread - 1) * 35_000 +
      Math.max(0, shiftCountSpread - 1) * 32_000 +
      shiftCountSpread * 5_000 +
      maxDriverShiftCount * 14_000 +
      Math.round(sumSqShiftCount * 4_000) +
      driver16Count * 11_000 +
      trappedLow16Count * 14_000 +
      trimSpread * 600 +
      supportTierPenalty;

    return {
      sums,
      trims,
      maxTrim,
      minTrim,
      trimSpread,
      trimCapViolationExcess,
      all16Spread,
      maxAll16,
      minAll16,
      maxHealth16,
      minHealth16,
      health16Spread,
      maxDriver16,
      minDriver16,
      driver16Spread,
      min16DriverInversionExcess,
      min16Driver16Count,
      maxHealthOverDriver16,
      healthOverDriver16Excess,
      uncappedHealthOverDriver16Excess,
      shiftCountSpread,
      maxDriverShiftCount,
      driver16Count,
      totalEveryOther,
      avoidViolations,
      minEoTotal,
      nonWantOt,
      belowFloorHours,
      belowReqHours,
      globalNetSpread,
      esNetSpread,
      srcNetSpread,
      score,
    };
  };

  // PHASE A: Ensure every SRC driver reaches their legal minimum hours floor via 8h health->driver upgrades first
  for (let step = 0; step < 30; step++) {
    const sums = computeMonthlySummaries(working, data);
    const currentTrims = getHealthTrimCounts(working);
    const deficitDrivers = sums
      .filter((s) => {
        if (s.primaryPool !== 'SRC') return false;
        const floor = minAllowedFloorMap.get(s.personId) ?? (s.effectiveRequiredHours ?? s.normalHours);
        return s.totalHours < floor;
      })
      .sort((a, b) => {
        const aMin16 = min16DriverIdSet.has(a.personId) ? 0 : 1;
        const bMin16 = min16DriverIdSet.has(b.personId) ? 0 : 1;
        if (aMin16 !== bMin16) return aMin16 - bMin16;
        return a.totalHours - b.totalHours;
      });
    if (deficitDrivers.length === 0) break;

    const sumMap = new Map(sums.map((s) => [s.personId, s]));
    const activeHealthForMin = healthPersonnelIds.filter(
      (id) => (currentTrims.get(id) || 0) < getPersonMaxTrimCap(id)
    );
    const health16Vals = (activeHealthForMin.length > 0 ? activeHealthForMin : healthPersonnelIds).map(
      (id) => sumMap.get(id)?.shift16Count ?? 0
    );
    const currentMinHealth16 = health16Vals.length > 0 ? Math.min(...health16Vals) : 0;
    const baseEo = sums
      .filter((s) => !s.wantsEveryOtherDay)
      .reduce((a, s) => a + s.everyOtherCount, 0);

    let bestCand: DailyAssignment[] | null = null;
    let bestRank = Infinity;

    for (const drv of deficitDrivers) {
      for (let dIdx = 0; dIdx < working.length; dIdx++) {
        const nightSrc = getStandalone16hSrcNightSeg(working[dIdx]);
        if (!nightSrc || nightSrc.personId !== drv.personId) continue;

        for (const mode of ['YSP', 'ES_DIRECT', 'ES_SWAP'] as const) {
          const built = buildUpgradeCandidate(working, dIdx, drv.personId, mode, currentTrims);
          if (!built) continue;
          if (validateCoreScheduleRules(built.cand, data).length > 0) continue;
          const nextSums = computeMonthlySummaries(built.cand, data);
          const nextEo = nextSums
            .filter((s) => !s.wantsEveryOtherDay)
            .reduce((a, s) => a + s.everyOtherCount, 0);
          if (nextEo > baseEo) continue;

          const hSum = sumMap.get(built.trimmedHealthId);
          const hReq = hSum ? hSum.effectiveRequiredHours ?? hSum.normalHours : 0;
          const hFloor = minAllowedFloorMap.get(built.trimmedHealthId) ?? hReq;
          // Never push a health worker below their legal floor during Phase A
          if (hSum && hSum.totalHours - 8 < hFloor) continue;
          const dropsHealthBelowReq = hSum && hSum.totalHours - 8 < hReq ? 1 : 0;
          const h16Before = hSum?.shift16Count ?? 0;
          const exceedsMin16 = Math.max(0, h16Before - currentMinHealth16);
          const drv16After = Math.max(0, (drv.shift16Count ?? 0) - 1);
          const isMin16Drv = min16DriverIdSet.has(drv.personId);
          const causesDriverHealthInversion =
            !isMin16Drv && h16Before + 1 > drv16After ? 1 : 0;
          const isWantDay = wantKeys.has(`${working[dIdx].date}|${built.trimmedHealthId}`) ? 1 : 0;
          const hSpare = hSum ? hSum.totalHours - hFloor : 0;
          const swapPenalty = mode === 'ES_SWAP' ? 1_200 : 0;
          const min16PriorityBonus = isMin16Drv ? -150_000 : 0;

          const rank =
            min16PriorityBonus +
            causesDriverHealthInversion * 600_000 +
            exceedsMin16 * 250_000 +
            dropsHealthBelowReq * 40_000 +
            h16Before * 25_000 +
            isWantDay * 5_000 +
            swapPenalty -
            hSpare * 140 +
            (drv.totalHours - (minAllowedFloorMap.get(drv.personId) ?? 0)) * 20;

          if (rank < bestRank) {
            bestRank = rank;
            bestCand = built.cand;
          }
        }
      }
    }

    if (!bestCand) break;
    working = bestCand;
  }

  // Re-run intact shift balancing if any health worker dipped slightly during Phase A
  const fixedSrcKeysAll = new Set([
    ...data.fixedSRC.map((f) => `${f.date}|${f.personId}`),
    ...data.workModels
      .filter((w) => Boolean(w.date && w.role && w.hours))
      .map((w) => `${w.date}|${w.personId}`),
  ]);

  if (runFinalValidator(working, data).length > 0) {
    const repaired = repairScheduleToMeetRequiredHours(working, data);
    if (runFinalValidator(repaired, data).length === 0) {
      working = repaired;
    }
  }

  if (phaseAOnly) {
    return working;
  }

  // PHASE B: Jointly reduce SRC drivers' shift counts, equalize 16h shifts across ALL staff,
  // and keep monthly hours/overtime closely balanced via:
  //   1) Single 8h Health->Driver upgrade ('YSP', 'ES_DIRECT' for AABT/ATT_4_MODUL drivers, or 'ES_SWAP')
  //   2) Single 16h SRC->Driver-Support transfer (+ optional atomic 24h health relay S -> low-hours H)
  //   3) Atomic Compound Move on Driver D:
  //      (1 or 2 Upgrades on D) + (1 Transfer of D's 16h SRC to S) + (optional 24h health relay S -> low-hours H)
  //      -> drops D's total shift count by 1 & eliminates 2–3 sixteen-hour shifts with ~0h net jump!
  //   4) 16h Rebalance Move: Revert 1 upgrade on a maxHealth16 person + apply 1 upgrade on a minHealth16 person
  //   5) Direct 24h Health Relay (high-netDelta health -> low-netDelta health)
  // Runs Stage B1 (0 new günaşırı) first, then Stage B2 (allows günaşırı on non-avoidEveryOtherDay if imbalance remains).
  const mustPassFinalValidator = runFinalValidator(working, data).length === 0;

  const isLegalCandidate = (cand: DailyAssignment[]): boolean => {
    if (mustPassFinalValidator) {
      return runFinalValidator(cand, data).length === 0;
    }
    return validateCoreScheduleRules(cand, data).length === 0;
  };

  const runPhaseBStage = (allowEveryOther: boolean, maxIters: number) => {
    let currentEval = evaluateWorkerDriverQuality(working, allowEveryOther);

    for (let iter = 0; iter < maxIters; iter++) {
      let bestCand: DailyAssignment[] | null = null;
      let bestEval = currentEval;
      const sumMap = new Map(currentEval.sums.map((s) => [s.personId, s]));

      const getHealthNetDelta = (pid: string) => {
        const s = sumMap.get(pid);
        return s ? s.totalHours - (s.effectiveRequiredHours ?? s.normalHours) : 0;
      };
      const lowNetHealthIds = [...healthPersonnelIds]
        .sort((a, b) => {
          const dNet = getHealthNetDelta(a) - getHealthNetDelta(b);
          if (dNet !== 0) return dNet;
          return (sumMap.get(a)?.shift16Count ?? 0) - (sumMap.get(b)?.shift16Count ?? 0);
        })
        .slice(0, 4);

      const acceptIfBetter = (cand: DailyAssignment[]) => {
        // Fast reject on score & soft guards BEFORE calling expensive runFinalValidator!
        const ev = evaluateWorkerDriverQuality(cand, allowEveryOther);
        if (ev.score >= bestEval.score) return;
        if (ev.trimCapViolationExcess > currentEval.trimCapViolationExcess) return;
        if (ev.belowFloorHours > currentEval.belowFloorHours) return;
        if (ev.avoidViolations > currentEval.avoidViolations) return;
        // Strict rule: never increase (or introduce) a min16Driver > regularDriver 16h inversion
        if (ev.min16DriverInversionExcess > currentEval.min16DriverInversionExcess) return;
        // Strict rule: never increase (or introduce) a health16 > regularDriver16 inversion
        if (ev.maxHealthOverDriver16 > currentEval.maxHealthOverDriver16) return;
        if (ev.healthOverDriver16Excess > currentEval.healthOverDriver16Excess) return;
        if (ev.uncappedHealthOverDriver16Excess > currentEval.uncappedHealthOverDriver16Excess) return;
        if (!allowEveryOther) {
          if (ev.minEoTotal > currentEval.minEoTotal) return;
          if (ev.totalEveryOther > currentEval.totalEveryOther) return;
        }
        if (ev.nonWantOt > currentEval.nonWantOt) return;
        if (
          balanceScope === 'ALL_STATION' &&
          ev.globalNetSpread > Math.max(24, currentEval.globalNetSpread + 8)
        ) {
          return;
        }
        if (!isLegalCandidate(cand)) return;
        bestEval = ev;
        bestCand = cand;
      };

      const acceptWithOptionalRelay = (cand: DailyAssignment[], supportPersonId: string) => {
        acceptIfBetter(cand);
        // Also try atomic 24h health relay from supportPersonId -> lowest-hours health colleagues
        const sNetAfter = getHealthNetDelta(supportPersonId) + 16;
        const minHealthNet = lowNetHealthIds.length > 0 ? getHealthNetDelta(lowNetHealthIds[0]) : 0;
        if (sNetAfter - minHealthNet >= 16) {
          const targets = lowNetHealthIds.filter((hid) => hid !== supportPersonId).slice(0, 2);
          const relayedList = buildHealth24hRelayCandidates(cand, supportPersonId, targets, 1);
          for (const rc of relayedList) {
            acceptIfBetter(rc);
          }
        }
      };

      // Move 1: Single 8h Health -> Driver Upgrade ('YSP' | 'ES_DIRECT' | 'ES_SWAP')
      for (const drvId of srcPersonnelIds) {
        for (let dIdx = 0; dIdx < working.length; dIdx++) {
          const nightSrc = getStandalone16hSrcNightSeg(working[dIdx]);
          if (!nightSrc || nightSrc.personId !== drvId) continue;

          for (const mode of ['YSP', 'ES_DIRECT', 'ES_SWAP'] as const) {
            const built = buildUpgradeCandidate(working, dIdx, drvId, mode, currentEval.trims);
            if (!built) continue;
            const hSum = sumMap.get(built.trimmedHealthId);
            if (!hSum) continue;
            const hFloor =
              minAllowedFloorMap.get(built.trimmedHealthId) ??
              (hSum.effectiveRequiredHours ?? hSum.normalHours);
            if (hSum.totalHours - 8 < hFloor) continue;
            const h16 = hSum.shift16Count ?? 0;
            if (h16 > currentEval.minHealth16 + 1) continue;
            acceptIfBetter(built.cand);
          }
        }
      }

      // Move 2: Single 16h SRC -> Driver-Support Volunteer Transfer (+ optional 24h health relay)
      if (driverSupportCandidates.length > 0) {
        for (const drvId of srcPersonnelIds) {
          const drvSum = sumMap.get(drvId);
          if (!drvSum) continue;
          const drvFloor =
            minAllowedFloorMap.get(drvId) ??
            (drvSum.effectiveRequiredHours ?? drvSum.normalHours);
          if (drvSum.totalHours - 16 < drvFloor) continue;

          for (let dIdx = 0; dIdx < working.length; dIdx++) {
            const nightSrc = getStandalone16hSrcNightSeg(working[dIdx]);
            if (!nightSrc || nightSrc.personId !== drvId) continue;

            for (const sp of driverSupportCandidates) {
              const cand = build16hSupportTransferCandidate(working, dIdx, drvId, sp.id);
              if (!cand) continue;
              acceptWithOptionalRelay(cand, sp.id);
            }
          }
        }
      }

      // Move 3: Atomic Compound Move on Driver D:
      // (1 Upgrade + 1 Support Transfer [+ Relay]) OR (2 Upgrades + 1 Support Transfer [+ Relay])
      if (driverSupportCandidates.length > 0) {
        for (const drvId of srcPersonnelIds) {
          const drvDays: number[] = [];
          for (let dIdx = 0; dIdx < working.length; dIdx++) {
            const nightSrc = getStandalone16hSrcNightSeg(working[dIdx]);
            if (nightSrc && nightSrc.personId === drvId) {
              drvDays.push(dIdx);
            }
          }
          if (drvDays.length < 2) continue;

          // Collect valid upgrade options per workday for driver D, sorted by lowest shift16Count & highest spare hours
          const upgradeOpts: Array<{
            dayIdx: number;
            mode: UpgradeMode;
            healthId: string;
            rank: number;
          }> = [];
          for (const dIdx of drvDays) {
            for (const mode of ['YSP', 'ES_DIRECT', 'ES_SWAP'] as const) {
              const built = buildUpgradeCandidate(working, dIdx, drvId, mode, currentEval.trims);
              if (!built) continue;
              const hSum = sumMap.get(built.trimmedHealthId);
              if (!hSum) continue;
              const hFloor =
                minAllowedFloorMap.get(built.trimmedHealthId) ??
                (hSum.effectiveRequiredHours ?? hSum.normalHours);
              if (hSum.totalHours - 8 < hFloor) continue;
              const h16 = hSum.shift16Count ?? 0;
              if (h16 > currentEval.minHealth16 + 1) continue;
              if (validateCoreScheduleRules(built.cand, data).length === 0) {
                const trimPerson = personMap.get(built.trimmedHealthId);
                const volunteerBias = trimPerson?.wantsDriverSupport ? 350 : 0;
                const rank =
                  h16 * 1000 +
                  volunteerBias -
                  getHealthNetDelta(built.trimmedHealthId) * 10 +
                  (mode === 'ES_SWAP' ? 50 : 0);
                upgradeOpts.push({ dayIdx: dIdx, mode, healthId: built.trimmedHealthId, rank });
              }
            }
          }
          if (upgradeOpts.length === 0) continue;
          upgradeOpts.sort((a, b) => a.rank - b.rank);

          // Precompute valid (tDay, sp) transfers for driver D once (max 2 days per volunteer)
          const validTransfers: Array<{ tDay: number; spId: string }> = [];
          for (const sp of driverSupportCandidates) {
            let countForSp = 0;
            for (const tDay of drvDays) {
              if (countForSp >= 2) break;
              const tCand = build16hSupportTransferCandidate(working, tDay, drvId, sp.id);
              if (tCand && validateCoreScheduleRules(tCand, data).length === 0) {
                validTransfers.push({ tDay, spId: sp.id });
                countForSp++;
              }
            }
          }
          if (validTransfers.length === 0) continue;

          const maxTryUpgrades = Math.min(upgradeOpts.length, 5);
          const maxTryPairUpgrades = Math.min(upgradeOpts.length, 4);
          for (let u1 = 0; u1 < maxTryUpgrades; u1++) {
            const opt1 = upgradeOpts[u1];
            const step1 = buildUpgradeCandidate(working, opt1.dayIdx, drvId, opt1.mode, currentEval.trims);
            if (!step1) continue;

            // 3A: 1 Upgrade (+8h) + 1 Support Transfer (-16h) [+ Relay] => driver -8h, -1 shift, -2×16h
            for (const tr of validTransfers) {
              if (tr.tDay === opt1.dayIdx) continue;
              const cand11 = build16hSupportTransferCandidate(step1.cand, tr.tDay, drvId, tr.spId);
              if (cand11) acceptWithOptionalRelay(cand11, tr.spId);
            }

            // 3B: 2 Upgrades (+16h) + 1 Support Transfer (-16h) [+ Relay] => driver 0h net, -1 shift, -3×16h!
            if (drvDays.length >= 3 && u1 < maxTryPairUpgrades) {
              for (let u2 = u1 + 1; u2 < maxTryPairUpgrades; u2++) {
                const opt2 = upgradeOpts[u2];
                if (opt2.dayIdx === opt1.dayIdx || opt2.healthId === opt1.healthId) continue;
                const step2 = buildUpgradeCandidate(step1.cand, opt2.dayIdx, drvId, opt2.mode);
                if (!step2) continue;

                for (const tr of validTransfers) {
                  if (tr.tDay === opt1.dayIdx || tr.tDay === opt2.dayIdx) continue;
                  const cand21 = build16hSupportTransferCandidate(step2.cand, tr.tDay, drvId, tr.spId);
                  if (cand21) acceptWithOptionalRelay(cand21, tr.spId);
                }
              }
            }
          }
        }
      }

      // Move 4: 16h Rebalance & Driver>=Health / Min16Driver Repair:
      // Triggered when health16Spread > 1, trimSpread > 1, driver16Spread > 1, trimCapViolationExcess > 0, min16DriverInversionExcess > 0, or any health worker has > minDriver16
      if (
        currentEval.trimCapViolationExcess > 0 ||
        currentEval.min16DriverInversionExcess > 0 ||
        currentEval.min16Driver16Count > 0 ||
        currentEval.trimSpread > 1 ||
        currentEval.health16Spread > 1 ||
        currentEval.driver16Spread > 1 ||
        currentEval.healthOverDriver16Excess > 0
      ) {
        for (let revDay = 0; revDay < working.length; revDay++) {
          const rev = buildRevertUpgradeCandidate(working, revDay);
          if (!rev) continue;
          const restored16 = sumMap.get(rev.restoredHealthId)?.shift16Count ?? 0;
          const restoredTrims = currentEval.trims.get(rev.restoredHealthId) || 0;
          const restoredCap = getPersonMaxTrimCap(rev.restoredHealthId);
          const isCapFix = restoredTrims > restoredCap;
          const revDrv16 = sumMap.get(rev.driverId)?.shift16Count ?? 0;
          const isRevMin16Drv = min16DriverIdSet.has(rev.driverId);
          // Do not revert an upgrade on a driverMin16Hours driver unless it's a mandatory health trim-cap fix!
          if (isRevMin16Drv && !isCapFix) continue;
          const isInversionFix =
            currentEval.healthOverDriver16Excess > 0 &&
            (restored16 > currentEval.minDriver16 || revDrv16 === currentEval.minDriver16);
          const isDriverSpreadFix =
            currentEval.driver16Spread > 1 && revDrv16 === currentEval.minDriver16;
          const isMin16DriverFix =
            !isRevMin16Drv &&
            (currentEval.min16DriverInversionExcess > 0 || currentEval.min16Driver16Count > 0);
          if (
            restored16 < currentEval.maxHealth16 &&
            restoredTrims < currentEval.maxTrim &&
            !isCapFix &&
            !isInversionFix &&
            !isDriverSpreadFix &&
            !isMin16DriverFix
          ) {
            continue;
          }

          // If an inversion or cap excess exists, also allow directly reverting this upgrade
          if (isInversionFix || isCapFix) {
            acceptIfBetter(rev.cand);
          }

          // First try switching the trim on the SAME day to the other health partner
          for (const sameMode of ['YSP', 'ES_DIRECT', 'ES_SWAP'] as const) {
            const sameDayUpgrade = buildUpgradeCandidate(rev.cand, revDay, rev.driverId, sameMode);
            if (
              sameDayUpgrade &&
              sameDayUpgrade.trimmedHealthId !== rev.restoredHealthId &&
              (sumMap.get(sameDayUpgrade.trimmedHealthId)?.shift16Count ?? 0) <= currentEval.minHealth16
            ) {
              acceptIfBetter(sameDayUpgrade.cand);
            }
          }

          // Otherwise apply an upgrade on another workday (preferring min16Driver or drivers with higher 16h counts & minHealth16 health staff)
          for (let addDay = 0; addDay < rev.cand.length; addDay++) {
            if (addDay === revDay) continue;
            const nightSrc = getStandalone16hSrcNightSeg(rev.cand[addDay]);
            if (!nightSrc) continue;
            const targetDrvId = nightSrc.personId;
            if (!srcPersonnelIds.includes(targetDrvId)) continue;
            const isTargetMin16Drv = min16DriverIdSet.has(targetDrvId);
            const targetDrv16 = sumMap.get(targetDrvId)?.shift16Count ?? 0;
            if (isInversionFix && !isTargetMin16Drv && targetDrv16 <= currentEval.minDriver16) continue;
            if (isMin16DriverFix && !isTargetMin16Drv && !isCapFix && !isInversionFix && !isDriverSpreadFix) {
              continue;
            }

            for (const mode of ['YSP', 'ES_DIRECT', 'ES_SWAP'] as const) {
              const added = buildUpgradeCandidate(rev.cand, addDay, targetDrvId, mode);
              if (!added) continue;
              const addedH16 = sumMap.get(added.trimmedHealthId)?.shift16Count ?? 0;
              if (addedH16 > currentEval.minHealth16 && !isTargetMin16Drv) {
                continue;
              }
              acceptIfBetter(added.cand);
            }
          }
        }
      }

      // Move 4B: Direct Driver-to-Driver 16h SRC Transfer or 24h<->16h SRC Swap to minimize 16h shifts & overtime on driverMin16Hours drivers
      if (min16DriverIdSet.size > 0 && currentEval.min16Driver16Count > 0) {
        const regularDriverIds = srcPersonnelIds.filter((id) => !min16DriverIdSet.has(id));
        for (const minDrvId of min16DriverIdSet) {
          const minDrvSum = sumMap.get(minDrvId);
          if (!minDrvSum || (minDrvSum.shift16Count ?? 0) === 0) continue;
          const minDrvFloor =
            minAllowedFloorMap.get(minDrvId) ??
            (minDrvSum.effectiveRequiredHours ?? minDrvSum.normalHours);

          for (let d16 = 0; d16 < working.length; d16++) {
            const nightSrc = getStandalone16hSrcNightSeg(working[d16]);
            if (!nightSrc || nightSrc.personId !== minDrvId) continue;
            if (lockedFixedSrcKeys.has(`${working[d16].date}|${minDrvId}`)) continue;
            if (wantKeys.has(`${working[d16].date}|${minDrvId}`)) continue;

            for (const regDrvId of regularDriverIds) {
              // Option A: If minDrv has >= 16h spare above floor (overtime), transfer the 16h SRC shift directly to regDrv!
              if (
                minDrvSum.totalHours - 16 >= minDrvFloor &&
                !isWorkingOnDay(working, d16, regDrvId) &&
                !isWorkingOnDay(working, d16 - 1, regDrvId) &&
                !isWorkingOnDay(working, d16 + 1, regDrvId)
              ) {
                const cand = cloneAssignmentsDeep(working);
                const sIdx = cand[d16].src.findIndex(
                  (s) => s.personId === minDrvId && s.hours === 16 && s.startTime === '17:00'
                );
                if (sIdx >= 0) {
                  cand[d16].src[sIdx].personId = regDrvId;
                  cand[d16].src[sIdx].isSupport = false;
                  recomputeDayFlagsLocal(cand[d16]);
                  acceptIfBetter(cand);
                }
              }

              // Option B: Swap minDrv's 16h workday SRC on d16 with regDrv's 24h Sunday/holiday SRC on d24
              for (let d24 = 0; d24 < working.length; d24++) {
                if (d24 === d16) continue;
                const day24 = working[d24];
                if (
                  day24.src.length !== 1 ||
                  day24.src[0].hours !== 24 ||
                  day24.src[0].personId !== regDrvId
                ) {
                  continue;
                }
                if (lockedFixedSrcKeys.has(`${day24.date}|${regDrvId}`)) continue;
                if (wantKeys.has(`${day24.date}|${regDrvId}`)) continue;
                if (isWorkingOnDay(working, d24, minDrvId) || isWorkingOnDay(working, d16, regDrvId)) {
                  continue;
                }

                const cand = cloneAssignmentsDeep(working);
                const sIdx = cand[d16].src.findIndex(
                  (s) => s.personId === minDrvId && s.hours === 16 && s.startTime === '17:00'
                );
                if (sIdx >= 0) {
                  cand[d16].src[sIdx].personId = regDrvId;
                  cand[d16].src[sIdx].isSupport = false;
                  cand[d24].src[0].personId = minDrvId;
                  cand[d24].src[0].isSupport = false;
                  recomputeDayFlagsLocal(cand[d16]);
                  recomputeDayFlagsLocal(cand[d24]);
                  acceptIfBetter(cand);
                }
              }
            }
          }
        }
      }

      // Move 5: Direct 24h Health Relay (equalize health staff hours & unlock low-16h staff trapped at floor)
      if (currentEval.esNetSpread >= 16 || currentEval.all16Spread > 1 || currentEval.trimSpread > 1) {
        const highNetHealthIds = [...healthPersonnelIds]
          .sort((a, b) => {
            const dNet = getHealthNetDelta(b) - getHealthNetDelta(a);
            if (dNet !== 0) return dNet;
            return (sumMap.get(b)?.shift16Count ?? 0) - (sumMap.get(a)?.shift16Count ?? 0);
          })
          .slice(0, 3);
        for (const donorId of highNetHealthIds) {
          const donorNet = getHealthNetDelta(donorId);
          const targets = lowNetHealthIds.filter(
            (hid) => hid !== donorId && donorNet - getHealthNetDelta(hid) >= 16
          );
          if (targets.length === 0) continue;
          const relays = buildHealth24hRelayCandidates(working, donorId, targets, 2);
          for (const rc of relays) {
            acceptIfBetter(rc);
          }
        }
      }

      if (!bestCand) {
        const balanced = runNonSplittingOvertimePass(
          working,
          data,
          fixedSrcKeysAll,
          false,
          undefined,
          false,
          allowEveryOther
        );
        if (balanced.transfersCount > 0 && isLegalCandidate(balanced.assignments)) {
          const balEval = evaluateWorkerDriverQuality(balanced.assignments, allowEveryOther);
          if (
            balEval.score < currentEval.score &&
            balEval.trimCapViolationExcess <= currentEval.trimCapViolationExcess &&
            balEval.healthOverDriver16Excess <= currentEval.healthOverDriver16Excess
          ) {
            working = balanced.assignments;
            currentEval = balEval;
            continue;
          }
        }
        break;
      }

      working = bestCand;
      currentEval = bestEval;

      // Keep health & driver overtime balanced between iterations
      const midBal = runNonSplittingOvertimePass(
        working,
        data,
        fixedSrcKeysAll,
        false,
        undefined,
        false,
        allowEveryOther
      );
      if (midBal.transfersCount > 0 && isLegalCandidate(midBal.assignments)) {
        const midEval = evaluateWorkerDriverQuality(midBal.assignments, allowEveryOther);
        if (
          midEval.score <= currentEval.score &&
          midEval.trimCapViolationExcess <= currentEval.trimCapViolationExcess &&
          midEval.healthOverDriver16Excess <= currentEval.healthOverDriver16Excess
        ) {
          working = midBal.assignments;
          currentEval = midEval;
        }
      }
    }

    return currentEval;
  };

  // Stage B1: Exhaust all 0-günaşırı moves first
  const afterB1 = runPhaseBStage(false, 45);

  // Stage B2: If 16h spread, trim spread, driver>=health 16h rule, shift-count spread, or overtime spread still exceeds target,
  // allow controlled günaşırı on non-avoidEveryOtherDay personnel to close the gap
  if (
    afterB1.trimCapViolationExcess > 0 ||
    afterB1.min16DriverInversionExcess > 0 ||
    afterB1.trimSpread > 1 ||
    afterB1.healthOverDriver16Excess > 0 ||
    afterB1.driver16Spread > 1 ||
    afterB1.all16Spread > 1 ||
    afterB1.shiftCountSpread > 1 ||
    (balanceScope === 'ALL_STATION' && afterB1.globalNetSpread > 16)
  ) {
    runPhaseBStage(true, 15);
  }

  return working;
}

/**
 * Post-Solution Optimizer (Stages 29–31):
 * Priority 1: Optimizes schedule progression (reducing any avoidable günaşırı / conflict pairs) and overtime balance.
 * Priority 2 (EN SON): Assigns and balances E.S. and YSP titles across the finalized schedule via `assignAndBalanceEsYspRolesLast`.
 */
function optimizeValidSchedule(
  initialAssignments: DailyAssignment[],
  data: StationWorkspaceData,
  sortedConflictPairs: NormalizedConflictPair[]
): DailyAssignment[] {
  let best = initialAssignments.map((d) => ({
    ...d,
    es: d.es.map((s) => ({ ...s })),
    ysp: d.ysp.map((s) => ({ ...s })),
    src: d.src.map((s) => ({ ...s })),
  }));

  const personMap = new Map<string, Person>(data.personnel.map((p) => [p.id, p]));

  const evaluateScheduleObjective = (schedule: DailyAssignment[]): number => {
    const summaries = computeMonthlySummaries(schedule, data);
    let score = 0;

    // 1. Schedule Flow & Strong Günaşırı Avoidance (Highest priority: "Öncelik liste dağılımı — gereksiz günaşırı dağıtmalardan kaçın")
    // Personnel with `wantsEveryOtherDay` gladly absorb up to 3 legal günaşırı shifts so others don't have to.
    for (const s of summaries) {
      if (s.minimizeEveryOtherDay) {
        score += s.everyOtherCount * 85000 + s.everyOtherCount * s.everyOtherCount * 40000;
      } else if (s.wantsEveryOtherDay) {
        score -= Math.min(3, s.everyOtherCount) * 400;
      } else {
        score += s.everyOtherCount * 48000 + s.everyOtherCount * s.everyOtherCount * 22000;
      }
    }

    // 2. Overtime preferences, targetOvertimeHours, priority, annual leave reduction & scope
    const scope = getEffectiveOvertimeBalanceScope(data);
    const otWanters = summaries.filter((s) => s.wantsOvertime);
    if (scope === 'WITHIN_POOL') {
      for (const poolType of ['ES_YSP', 'SRC'] as const) {
        const poolWanters = otWanters.filter((s) => s.primaryPool === poolType);
        if (poolWanters.length > 1) {
          const adjHours = poolWanters.map(
            (s) => s.overtimeHours - getPersonOvertimeTargetOffset(s, data.settings.requiredHours)
          );
          score += (Math.max(...adjHours) - Math.min(...adjHours)) * 65;
        }
      }
    } else if (otWanters.length > 1) {
      const adjHours = otWanters.map(
        (s) => s.overtimeHours - getPersonOvertimeTargetOffset(s, data.settings.requiredHours)
      );
      const maxOt = Math.max(...adjHours);
      const minOt = Math.min(...adjHours);
      score += (maxOt - minOt) * 65;
    }

    for (const s of summaries) {
      const leaveReduction = getPersonLeaveHoursReduction(s, data.settings.requiredHours);
      if (typeof s.targetOvertimeHours === 'number' && s.targetOvertimeHours >= 0) {
        const diffOt = Math.abs(s.overtimeHours - s.targetOvertimeHours);
        score += diffOt * 180 + diffOt * diffOt * 12;
      } else if (!s.wantsOvertime && s.overtimeHours > 0) {
        score += s.overtimeHours * 250;
      }
      if (s.overtimePriority && leaveReduction === 0) {
        score -= Math.min(48, s.overtimeHours) * 45;
      }
      if (leaveReduction > 0 && s.overtimeHours > 0) {
        score += s.overtimeHours * (65 + Math.round(leaveReduction * 1.2));
      }
    }

    let totalSupportSegs = 0;
    for (const day of schedule) {
      for (const seg of [...day.es, ...day.ysp, ...day.src]) {
        if (seg.isSupport && !isWorkerDriverId(seg.personId)) {
          totalSupportSegs++;
        }
      }
    }
    if (totalSupportSegs > 0) {
      const supFairness = computeSupportFairnessMetrics(schedule, personMap, data.personnel);
      score +=
        totalSupportSegs * 34000 +
        supFairness.unwantedSupportCount * 28000 +
        supFairness.supportFairnessPenalty * 25;
    }

    // 3. Unordered Team repetitions & Priority-weighted Conflict pairs
    const teamCounts = new Map<string, number>();
    for (const day of schedule) {
      const allDaySegs = [...day.es, ...day.ysp, ...day.src];
      for (let rankIdx = 0; rankIdx < sortedConflictPairs.length; rankIdx++) {
        const cp = sortedConflictPairs[rankIdx];
        if (arePersonsWorkingTogetherOnDay(cp.person1, cp.person2, allDaySegs, day.dayOfMonth)) {
          const priorityWeight = Math.max(1, sortedConflictPairs.length - rankIdx);
          score += 14000 + priorityWeight * 5500;
        }
      }
      const key = allDaySegs
        .map((x) => x.personId)
        .sort()
        .join('|');
      const c = (teamCounts.get(key) || 0) + 1;
      teamCounts.set(key, c);
      if (c > 1) {
        score += (c - 1) * 550;
      }
    }

    return score;
  };

  let bestScore = evaluateScheduleObjective(best);

  // Pass 1: Cross-day intact 24h swap & 1-day direct replacement to eliminate any avoidable günaşırı (`everyOtherCount`)
  // or LIMITED conflict pair co-occurrences.
  // Supports swapping any two ES_YSP personnel across days (automatically adapting ES/YSP roles on each day as long as
  // at least one AABT with canES remains on each day), because E.S./YSP titles are assigned AFTER schedule flow!
  const fixedKeys = new Set([
    ...data.fixedSRC.map((f) => `${f.date}|${f.personId}`),
    ...data.workModels
      .filter((w) => Boolean(w.date && w.role && w.hours))
      .map((w) => `${w.date}|${w.personId}`),
    ...data.preferences
      .filter((pr) => pr.type === 'WANT')
      .map((pr) => `${pr.date}|${pr.personId}`),
  ]);

  const tryPlaceEsYspPairOnDay = (
    day: DailyAssignment,
    pAId: string,
    pBId: string
  ): boolean => {
    if (pAId === pBId) return false;
    const pA = personMap.get(pAId);
    const pB = personMap.get(pBId);
    if (!pA || !pB) return false;

    const aCanEs = canTitleBeES(pA.title) && pA.canES;
    const bCanEs = canTitleBeES(pB.title) && pB.canES;

    // Rule: If AABT and ATT_4_MODUL work together, AABT is always E.S.
    if (pA.title === 'ATT_4_MODUL' && pB.title === 'AABT' && bCanEs && pA.canYSP) {
      day.es = [
        {
          personId: pBId,
          role: 'ES',
          startTime: '09:00',
          endTime: '09:00',
          hours: 24,
          isSupport: pB.primaryPool === 'SRC',
        },
      ];
      day.ysp = [
        {
          personId: pAId,
          role: 'YSP',
          startTime: '09:00',
          endTime: '09:00',
          hours: 24,
          isSupport: pA.primaryPool === 'SRC',
        },
      ];
      day.usedSupportES_YSP = day.es[0].isSupport || day.ysp[0].isSupport;
      return true;
    }

    if (aCanEs && pB.canYSP) {
      day.es = [
        {
          personId: pAId,
          role: 'ES',
          startTime: '09:00',
          endTime: '09:00',
          hours: 24,
          isSupport: pA.primaryPool === 'SRC',
        },
      ];
      day.ysp = [
        {
          personId: pBId,
          role: 'YSP',
          startTime: '09:00',
          endTime: '09:00',
          hours: 24,
          isSupport: pB.primaryPool === 'SRC',
        },
      ];
      day.usedSupportES_YSP = day.es[0].isSupport || day.ysp[0].isSupport;
      return true;
    }

    if (bCanEs && pA.canYSP) {
      day.es = [
        {
          personId: pBId,
          role: 'ES',
          startTime: '09:00',
          endTime: '09:00',
          hours: 24,
          isSupport: pB.primaryPool === 'SRC',
        },
      ];
      day.ysp = [
        {
          personId: pAId,
          role: 'YSP',
          startTime: '09:00',
          endTime: '09:00',
          hours: 24,
          isSupport: pA.primaryPool === 'SRC',
        },
      ];
      day.usedSupportES_YSP = day.es[0].isSupport || day.ysp[0].isSupport;
      return true;
    }

    return false;
  };

  for (let flowPass = 0; flowPass < 10; flowPass++) {
    let swappedFlow = false;
    const summariesNow = computeMonthlySummaries(best, data);
    const summaryById = new Map<string, PersonMonthlySummary>(
      summariesNow.map((s) => [s.personId, s])
    );
    const everyOtherPersonIds = new Set(
      summariesNow
        .filter((s) => s.everyOtherCount > 0 && !s.wantsEveryOtherDay)
        .map((s) => s.personId)
    );

    for (let d1 = 0; d1 < best.length; d1++) {
      const day1 = best[d1];
      const segs1All = [...day1.es, ...day1.ysp, ...day1.src];
      const hasConflictToday = sortedConflictPairs.some((cp) =>
        arePersonsWorkingTogetherOnDay(cp.person1, cp.person2, segs1All, day1.dayOfMonth)
      );
      const hasEveryOtherToday = segs1All.some((s) => everyOtherPersonIds.has(s.personId));
      if (!hasConflictToday && !hasEveryOtherToday) continue;

      // 1A-0: Direct 1-day replacement on d1 if the person with günaşırı has spare hours above effectiveRequiredHours
      if (
        day1.es.length === 1 &&
        day1.es[0].hours === 24 &&
        day1.ysp.length === 1 &&
        day1.ysp[0].hours === 24
      ) {
        const d1Slots: Array<{ moveId: string; stayId: string }> = [
          { moveId: day1.es[0].personId, stayId: day1.ysp[0].personId },
          { moveId: day1.ysp[0].personId, stayId: day1.es[0].personId },
        ];
        directEsYspLoop: for (const slot1 of d1Slots) {
          if (!everyOtherPersonIds.has(slot1.moveId) && !hasConflictToday) continue;
          if (fixedKeys.has(`${day1.date}|${slot1.moveId}`)) continue;
          if (fixedKeys.has(`${day1.date}|${slot1.stayId}`)) continue;
          const moveSum = summaryById.get(slot1.moveId);
          if (!moveSum) continue;
          const moveReq = moveSum.effectiveRequiredHours ?? moveSum.normalHours;
          if (moveSum.totalHours - 24 < moveReq) continue;

          for (const candP of data.personnel) {
            if (candP.id === slot1.moveId || candP.id === slot1.stayId) continue;
            if (candP.primaryPool !== 'ES_YSP') continue;
            const cand = cloneAssignmentsDeep(best);
            if (!tryPlaceEsYspPairOnDay(cand[d1], candP.id, slot1.stayId)) continue;
            const newScore = evaluateScheduleObjective(cand);
            if (newScore < bestScore && runFinalValidator(cand, data).length === 0) {
              best = cand;
              bestScore = newScore;
              swappedFlow = true;
              break directEsYspLoop;
            }
          }
        }
      }

      if (swappedFlow) break;

      if (day1.src.length === 1 && day1.src[0].hours === 24) {
        const p1Id = day1.src[0].personId;
        const p1Sum = summaryById.get(p1Id);
        const p1Req = p1Sum ? p1Sum.effectiveRequiredHours ?? p1Sum.normalHours : 0;
        if (
          p1Sum &&
          (everyOtherPersonIds.has(p1Id) || hasConflictToday) &&
          !fixedKeys.has(`${day1.date}|${p1Id}`) &&
          p1Sum.totalHours - 24 >= p1Req
        ) {
          for (const candP of data.personnel) {
            if (candP.id === p1Id || !candP.canSRC || candP.primaryPool !== 'SRC') continue;
            const cand = cloneAssignmentsDeep(best);
            cand[d1].src[0].personId = candP.id;
            cand[d1].src[0].isSupport = false;
            cand[d1].usedSupportSRC = false;
            const newScore = evaluateScheduleObjective(cand);
            if (newScore < bestScore && runFinalValidator(cand, data).length === 0) {
              best = cand;
              bestScore = newScore;
              swappedFlow = true;
              break;
            }
          }
        }
      }

      if (swappedFlow) break;

      // 1A: Try swapping ES_YSP personnel between d1 and d2 regardless of whether they sit in 'es' or 'ysp'
      if (
        day1.es.length === 1 &&
        day1.es[0].hours === 24 &&
        day1.ysp.length === 1 &&
        day1.ysp[0].hours === 24
      ) {
        const d1Slots: Array<{ moveId: string; stayId: string }> = [
          { moveId: day1.es[0].personId, stayId: day1.ysp[0].personId },
          { moveId: day1.ysp[0].personId, stayId: day1.es[0].personId },
        ];

        esYspSwapLoop: for (const slot1 of d1Slots) {
          if (fixedKeys.has(`${day1.date}|${slot1.moveId}`)) continue;
          if (fixedKeys.has(`${day1.date}|${slot1.stayId}`)) continue;

          for (let d2 = 0; d2 < best.length; d2++) {
            if (Math.abs(d2 - d1) <= 1) continue;
            const day2 = best[d2];
            if (
              day2.es.length !== 1 ||
              day2.es[0].hours !== 24 ||
              day2.ysp.length !== 1 ||
              day2.ysp[0].hours !== 24
            ) {
              continue;
            }

            const d2Slots: Array<{ moveId: string; stayId: string }> = [
              { moveId: day2.es[0].personId, stayId: day2.ysp[0].personId },
              { moveId: day2.ysp[0].personId, stayId: day2.es[0].personId },
            ];

            for (const slot2 of d2Slots) {
              if (slot1.moveId === slot2.moveId) continue;
              if (slot1.moveId === slot2.stayId || slot2.moveId === slot1.stayId) continue;
              if (fixedKeys.has(`${day2.date}|${slot2.moveId}`)) continue;
              if (fixedKeys.has(`${day2.date}|${slot2.stayId}`)) continue;

              const cand = cloneAssignmentsDeep(best);
              if (!tryPlaceEsYspPairOnDay(cand[d1], slot2.moveId, slot1.stayId)) continue;
              if (!tryPlaceEsYspPairOnDay(cand[d2], slot1.moveId, slot2.stayId)) continue;

              const newScore = evaluateScheduleObjective(cand);
              if (newScore < bestScore && runFinalValidator(cand, data).length === 0) {
                best = cand;
                bestScore = newScore;
                swappedFlow = true;
                break esYspSwapLoop;
              }
            }
          }
        }
      }

      if (swappedFlow) break;

      // 1B: Try swapping SRC personnel between d1 and d2
      if (day1.src.length === 1 && day1.src[0].hours === 24) {
        const p1Id = day1.src[0].personId;
        if (!fixedKeys.has(`${day1.date}|${p1Id}`)) {
          for (let d2 = 0; d2 < best.length; d2++) {
            if (Math.abs(d2 - d1) <= 1) continue;
            const day2 = best[d2];
            if (day2.src.length !== 1 || day2.src[0].hours !== 24) continue;
            const p2Id = day2.src[0].personId;
            if (p1Id === p2Id || fixedKeys.has(`${day2.date}|${p2Id}`)) continue;

            const cand = cloneAssignmentsDeep(best);
            const p1Obj = personMap.get(p1Id);
            const p2Obj = personMap.get(p2Id);
            cand[d1].src[0].personId = p2Id;
            cand[d1].src[0].isSupport = p2Obj !== undefined && p2Obj.primaryPool !== 'SRC';
            cand[d2].src[0].personId = p1Id;
            cand[d2].src[0].isSupport = p1Obj !== undefined && p1Obj.primaryPool !== 'SRC';
            cand[d1].usedSupportSRC = cand[d1].src[0].isSupport;
            cand[d2].usedSupportSRC = cand[d2].src[0].isSupport;

            const newScore = evaluateScheduleObjective(cand);
            if (newScore < bestScore && runFinalValidator(cand, data).length === 0) {
              best = cand;
              bestScore = newScore;
              swappedFlow = true;
              break;
            }
          }
        }
      }

      if (swappedFlow) break;
    }

    if (!swappedFlow) break;
  }

  // Pass 2: Automatically balance intact 24h overtime shifts according to `overtimeBalanceScope`:
  // - Phase 2A (`allowSupportForOvertimeEqualization = false`): Strictly within-pool overtime equalization & annual-leave reduction (0 new support).
  // - Phase 2B (`allowSupportForOvertimeEqualization = true`, ONLY when `overtimeBalanceScope === 'ALL_STATION'`):
  //   Cross-pool support (1-hop direct & 2-hop relay) allowed to equalize overtime across the entire station without creating günaşırı.
  // - Phase 2C: Reassign any existing support shift to higher-priority support volunteers (Öncelikli Destek -> Destek İstiyor -> Yetkili).
  const fixedSrcKeys = new Set([
    ...data.fixedSRC.map((f) => `${f.date}|${f.personId}`),
    ...data.workModels
      .filter((w) => Boolean(w.date && w.role && w.hours))
      .map((w) => `${w.date}|${w.personId}`),
  ]);
  const balanceScope = getEffectiveOvertimeBalanceScope(data);
  if (isClassicWorkerDriverMode(data.settings)) {
    const wdOpt = applyWorkerDriverOptimization(best, data);
    if (runFinalValidator(wdOpt, data).length === 0) {
      best = wdOpt;
    }
  }
  // Stage 2A: Equalize overtime with ZERO new günaşırı first (within-pool, then cross-pool if ALL_STATION)
  const nonSplitOwnPool = runNonSplittingOvertimePass(best, data, fixedSrcKeys, false, undefined, false, false);
  if (runFinalValidator(nonSplitOwnPool.assignments, data).length === 0) {
    best = nonSplitOwnPool.assignments;
  }
  if (balanceScope === 'ALL_STATION') {
    const nonSplitCrossPool = runNonSplittingOvertimePass(best, data, fixedSrcKeys, false, undefined, true, false);
    if (runFinalValidator(nonSplitCrossPool.assignments, data).length === 0) {
      best = nonSplitCrossPool.assignments;
    }
  }
  // Stage 2B: If overtime imbalance still exists, allow creating günaşırı on non-avoidEveryOtherDay personnel
  // (including `minimizeEveryOtherDay`) ONLY when it genuinely equalizes overtime (within-pool & ALL_STATION 1-hop/2-hop relay)
  const nonSplitOwnPoolWithEo = runNonSplittingOvertimePass(best, data, fixedSrcKeys, false, undefined, false, true);
  if (runFinalValidator(nonSplitOwnPoolWithEo.assignments, data).length === 0) {
    best = nonSplitOwnPoolWithEo.assignments;
  }
  if (balanceScope === 'ALL_STATION') {
    const nonSplitCrossPoolWithEo = runNonSplittingOvertimePass(best, data, fixedSrcKeys, false, undefined, true, true);
    if (runFinalValidator(nonSplitCrossPoolWithEo.assignments, data).length === 0) {
      best = nonSplitCrossPoolWithEo.assignments;
    }
    const nonSplitPostCleanup = runNonSplittingOvertimePass(best, data, fixedSrcKeys, false, undefined, false, false);
    if (runFinalValidator(nonSplitPostCleanup.assignments, data).length === 0) {
      best = nonSplitPostCleanup.assignments;
    }
  }
  if (isClassicWorkerDriverMode(data.settings)) {
    const wdPostOpt = applyWorkerDriverOptimization(best, data);
    if (runFinalValidator(wdPostOpt, data).length === 0) {
      best = wdPostOpt;
    }
  }
  const supportReassigned = reassignSupportToPreferredPersonnel(best, data, fixedSrcKeys);
  if (runFinalValidator(supportReassigned, data).length === 0) {
    best = supportReassigned;
  }

  // Pass 3 (EN SON): Distribute and balance E.S. (Ekip Sorumlusu) and YSP (Yardımcı Sağlık Personeli) titles
  // across the finalized schedule without changing who works on which day.
  best = assignAndBalanceEsYspRolesLast(best, data);

  return best;
}

/**
 * Diagnoses why a specific day failed during backtracking search so we can present
 * a crystal-clear, actionable Turkish error message (Sections 23, 46, 47).
 */
function diagnoseBottleneckDay(
  failedDayIndex: number,
  statesAtBottleneck: Map<string, PersonDynamicState>,
  metaMap: Map<string, PrecomputedPersonMeta>,
  data: StationWorkspaceData
): ValidationIssue[] {
  const { year, month } = data.settings;
  const dateStr = makeDateStr(year, month, failedDayIndex);
  const issues: ValidationIssue[] = [];

  // Check if someone has a WANT or FixedSRC on failedDayIndex that conflicted with rest/günaşırı
  for (const [pid, meta] of metaMap.entries()) {
    const pName = meta.person.name;
    const st = statesAtBottleneck.get(pid);
    if (!st) continue;

    if (meta.wantDays.has(failedDayIndex)) {
      if (failedDayIndex <= st.lockedEmptyUntilDay) {
        issues.push({
          ruleId: 'BOTTLENECK_WANT_EVERY_OTHER_LOCK',
          severity: 'ERROR',
          personId: pid,
          person: pName,
          date: dateStr,
          message: `${pName} - ${formatDateTR(dateStr)} nöbet isteği mevcut kesin kısıtlarla birlikte uygulanamıyor (Önceki günaşırı nöbet sonrasında 2 gün kesin boşluk kuralı nedeniyle ${formatDateTR(dateStr)} günü boş kalmalıdır).`,
        });
      } else {
        const { startHour } = computeShiftStartEndHours(failedDayIndex, 24, '09:00');
        if (startHour - st.lastShiftEndHour < getRequiredRestHours(st.lastShiftHours)) {
          issues.push({
            ruleId: 'BOTTLENECK_WANT_REST',
            severity: 'ERROR',
            personId: pid,
            person: pName,
            date: dateStr,
            message: `${formatDateTR(dateStr)} tarihinde ${pName}'ya nöbet verilemiyor. Önceki nöbeti nedeniyle gerekli dinlenme süresi tamamlanmıyor.`,
          });
        }
      }
    }

    if (st.idleDaysCount >= 9 && !meta.leaveDays.has(failedDayIndex) && !meta.trainingDays.has(failedDayIndex)) {
      if (meta.dontWantDays.has(failedDayIndex)) {
        issues.push({
          ruleId: 'BOTTLENECK_DONT_WANT_MAX_GAP',
          severity: 'ERROR',
          personId: pid,
          person: pName,
          date: dateStr,
          message: `${pName} - ${formatDateTR(dateStr)} tarihinde nöbet istemiyor. Ancak maksimum 9 boş gün kuralı ve mevcut sabit görevler/dinlenme kuralları nedeniyle bu istek uygulanamıyor.`,
        });
      }
    }

    // Check if avoidEveryOtherDay blocked this person at failedDayIndex
    if (
      meta.person.avoidEveryOtherDay &&
      !meta.leaveDays.has(failedDayIndex) &&
      !meta.trainingDays.has(failedDayIndex) &&
      !meta.dontWantDays.has(failedDayIndex)
    ) {
      const blockedByPrev24 = st.last24hDayIndex === failedDayIndex - 2;
      const blockedByNextMandatory24 = meta.mandatoryDays.has(failedDayIndex + 2);
      if (blockedByPrev24 || blockedByNextMandatory24) {
        issues.push({
          ruleId: 'BOTTLENECK_AVOID_EVERY_OTHER',
          severity: 'ERROR',
          personId: pid,
          person: pName,
          date: dateStr,
          message: `${pName} için ‘Günaşırı Çalışmasın’ kısıtı nedeniyle ${formatDateTR(dateStr)} tarihinde geçerli atama bulunamadı.`,
        });
      }
    }
  }

  // If no specific person was blocked on failedDayIndex itself, check if any person has avoidEveryOtherDay active
  if (issues.length === 0) {
    const avoidActivePeople = data.personnel.filter((p) => p.avoidEveryOtherDay);
    if (avoidActivePeople.length > 0) {
      const firstAvoid = avoidActivePeople[0];
      issues.push({
        ruleId: 'BOTTLENECK_AVOID_EVERY_OTHER',
        severity: 'ERROR',
        personId: firstAvoid.id,
        person: firstAvoid.name,
        date: dateStr,
        message: `${firstAvoid.name} için ‘Günaşırı Çalışmasın’ kısıtı nedeniyle ${formatDateTR(dateStr)} tarihinde geçerli atama bulunamadı.`,
      });
    }
  }

  // Also check if DONT_WANT requests on failedDayIndex left the station without enough ES/YSP or SRC
  const dontWantersToday = data.preferences
    .filter((pr) => pr.date === dateStr && pr.type === 'DONT_WANT')
    .map((pr) => metaMap.get(pr.personId)?.person.name || pr.personId);

  if (issues.length === 0) {
    if (dontWantersToday.length > 0) {
      issues.push({
        ruleId: 'SCHEDULE_UNSOLVABLE_AT_DATE',
        severity: 'ERROR',
        date: dateStr,
        message: `${formatDateTR(dateStr)} tarihinde (${dontWantersToday.join(', ')}) nöbet istememe tercihi, mevcut sabit görevler, izin/eğitim ve dinlenme kuralları ile birlikte geçerli bir 3 kişilik ekip oluşturulmasına izin vermiyor. Lütfen ilgili gün için özel isteği veya kısıtları düzenleyin.`,
      });
    } else {
      issues.push({
        ruleId: 'SCHEDULE_UNSOLVABLE_AT_DATE',
        severity: 'ERROR',
        date: dateStr,
        message: `LİSTE OLUŞTURULAMADI: ${formatDateTR(dateStr)} tarihinde kesin dinlenme, günaşırı (maks. 3 ve sonrası 2 gün boş), maksimum 9 boş gün ve izin/eğitim kurallarının tamamını aynı anda sağlayan uygun ekip kombinasyonu bulunamadı.`,
      });
    }
  }

  return issues;
}

/**
 * Main 34-Stage Schedule Generation Engine (Section 25).
 */
export function generateMonthlySchedule(data: StationWorkspaceData): ScheduleResult {
  const executionLog: string[] = [];
  const { year, month } = data.settings;
  const daysInMonth = getDaysInMonth(year, month);

  executionLog.push(`AŞAMA 1-11: ${year}/${month} (${daysInMonth} gün) verileri ve kısıtları okundu.`);

  const avoidEveryOtherActiveCount = data.personnel.filter((p) => p.avoidEveryOtherDay).length;
  const minimizeEveryOtherActiveCount = data.personnel.filter((p) => p.minimizeEveryOtherDay).length;

  // Stage 12 & 13: Pre-check all hard rules
  const preIssues = validatePreGenerationInputs(data);
  if (preIssues.length > 0) {
    executionLog.push(`AŞAMA 12-13: Ön kontrolde ${preIssues.length} kesin kural çakışması tespit edildi.`);
    return {
      success: false,
      assignments: [],
      summaries: [],
      validationIssues: preIssues,
      optimizationMetrics: {
        totalSupportShifts: 0,
        totalSplitDays: 0,
        conflictPairCoOccurrences: 0,
        repeatedTeamCount: 0,
        esSpreadDelta: 0,
        everyOtherDayPreferenceViolations: preIssues.filter((i) =>
          i.ruleId.includes('EVERY_OTHER')
        ).length,
        avoidEveryOtherActiveCount,
        avoidEveryOtherViolationsCount: preIssues.filter((i) =>
          i.ruleId.includes('AVOID_EVERY_OTHER')
        ).length,
        minimizeEveryOtherActiveCount,
        minimizeEveryOtherTotalAssigned: 0,
        minimizeEveryOtherTheoreticalMin: 0,
      },
      executionLog,
    };
  }

  executionLog.push('AŞAMA 14: E.S./YSP ve SRC personel havuzları oluşturuldu.');

  const metaMap = buildPrecomputedMeta(data, daysInMonth);
  const sortedConflictPairs = getSortedNormalizedConflictPairs(data.conflictPairs);
  const conflictPairSet = new Set<string>();
  for (const cp of sortedConflictPairs) {
    const k = cp.person1 < cp.person2 ? `${cp.person1}|${cp.person2}` : `${cp.person2}|${cp.person1}`;
    conflictPairSet.add(k);
  }

  let deepestDayReached = 1;
  let deepestDayStates: Map<string, PersonDynamicState> = buildInitialStates(data);
  let solvedAssignments: DailyAssignment[] | null = null;
  let bestMinimizeTotal = Infinity;
  let bestAllEveryOtherTotal = Infinity;

  // Multi-start backtracking search with progressive avoidable every-other-day cap phases (0 -> 1 -> 2 -> 3):
  // Always attempts cap=0 first ("eğer şartlar el veriyorsa günaşırı olmadan dağıt"),
  // where each person is capped at their own mandatoryEveryOtherCount + cap,
  // and only relaxes to cap=1, 2, 3 if conditions mathematically require günaşırı.
  const MAX_RESTARTS = 6;
  const NODE_BUDGET_PER_RESTART = 6500;
  const capsToTry = [0, 1, 2, 3];

  for (const cap of capsToTry) {
    const restartsForCap = cap === 0 ? 3 : cap < 3 ? 3 : MAX_RESTARTS;
    const budgetForCap = cap === 0 ? 3200 : cap < 3 ? 2500 : NODE_BUDGET_PER_RESTART;

    for (let restart = 0; restart < restartsForCap; restart++) {
      let nodesVisited = 0;
      const initialStates = buildInitialStates(data);
      const currentSchedule: DailyAssignment[] = [];
      const teamHistoryCounts = new Map<string, number>();
      const conflictPairCounts = new Map<string, number>();

      const searchDay = (
        dayIndex: number,
        states: Map<string, PersonDynamicState>
      ): boolean => {
        if (dayIndex > daysInMonth) {
          return true;
        }
        if (dayIndex > deepestDayReached) {
          deepestDayReached = dayIndex;
          deepestDayStates = cloneStates(states);
        }

        nodesVisited++;
        if (nodesVisited > budgetForCap) {
          return false;
        }

        const dateStr = makeDateStr(year, month, dayIndex);
        let esYspList = generateEsYspCandidatesForDay(
          dayIndex,
          dateStr,
          states,
          metaMap,
          data,
          cap,
          false,
          false
        );
        let srcList = generateSrcCandidatesForDay(
          dayIndex,
          dateStr,
          states,
          metaMap,
          data,
          cap,
          false,
          false
        );

        // Fallback to allowReluctantOvertime = true ONLY if no valid team exists without reluctant overtime
        if (esYspList.length === 0) {
          esYspList = generateEsYspCandidatesForDay(
            dayIndex,
            dateStr,
            states,
            metaMap,
            data,
            cap,
            false,
            true
          );
        }
        if (srcList.length === 0) {
          srcList = generateSrcCandidatesForDay(
            dayIndex,
            dateStr,
            states,
            metaMap,
            data,
            cap,
            false,
            true
          );
        }

        if (esYspList.length === 0 || srcList.length === 0) {
          return false;
        }

        // Combine and filter valid full-day (ES + YSP + SRC) candidates
        interface CombinedCandidate {
          esYsp: RolePairCandidate;
          src: SrcCandidate;
          nextStates: Map<string, PersonDynamicState>;
          score: number;
          coOccurringConflictIds: string[];
        }

        const buildCombinedList = (
          eyCandidates: RolePairCandidate[],
          srCandidates: SrcCandidate[]
        ): CombinedCandidate[] => {
          const list: CombinedCandidate[] = [];
          for (const ey of eyCandidates) {
            for (const sr of srCandidates) {
              const allDaySegs = [...ey.es, ...ey.ysp, ...sr.src];

              // Enforce ConflictPair limits (NEVER = 0, LIMITED = 1 | 2 | 3) before lookahead
              let conflictViolated = false;
              const coOccurringConflictIds: string[] = [];
              for (const cp of sortedConflictPairs) {
                if (arePersonsWorkingTogetherOnDay(cp.person1, cp.person2, allDaySegs, dayIndex)) {
                  if (cp.mode === 'NEVER' || cp.maxTogether === 0) {
                    conflictViolated = true;
                    break;
                  }
                  const alreadyCount = conflictPairCounts.get(cp.id) || 0;
                  // Also check future days where BOTH personnel have mandatory shifts
                  let futureMandBoth = 0;
                  const m1 = metaMap.get(cp.person1);
                  const m2 = metaMap.get(cp.person2);
                  if (m1 && m2) {
                    for (let fd = dayIndex + 1; fd <= daysInMonth; fd++) {
                      if (m1.mandatoryDays.has(fd) && m2.mandatoryDays.has(fd)) {
                        futureMandBoth++;
                      }
                    }
                  }
                  if (alreadyCount + 1 + futureMandBoth > cp.maxTogether) {
                    conflictViolated = true;
                    break;
                  }
                  coOccurringConflictIds.push(cp.id);
                }
              }
              if (conflictViolated) continue;

              const nextStates = applyDayAndValidateLookahead(
                dayIndex,
                ey.es,
                ey.ysp,
                sr.src,
                states,
                metaMap,
                daysInMonth,
                Boolean(data.settings.workerDriverEnabled)
              );
              if (!nextStates) continue;

              const score = scoreDailyCandidate(
                dayIndex,
                ey.es,
                ey.ysp,
                sr.src,
                nextStates,
                states,
                metaMap,
                data,
                teamHistoryCounts,
                sortedConflictPairs,
                conflictPairCounts,
                restart
              );

              list.push({
                esYsp: ey,
                src: sr,
                nextStates,
                score,
                coOccurringConflictIds,
              });
            }
          }
          return list;
        };

        // Strictly prefer own-pool candidates (`!usedSupport`) so drivers (SRC) are NOT pulled into ES/YSP
        // unless no valid lookahead-safe team exists without cross-pool support!
        const ownEsYspList = esYspList.filter((c) => !c.usedSupport);
        const ownSrcList = srcList.filter((c) => !c.usedSupport);

        let combined =
          ownEsYspList.length > 0 && ownSrcList.length > 0
            ? buildCombinedList(ownEsYspList, ownSrcList)
            : [];

        if (combined.length === 0) {
          combined = buildCombinedList(esYspList, srcList);
        }

        if (combined.length === 0) {
          const fallbackEsYsp = generateEsYspCandidatesForDay(
            dayIndex,
            dateStr,
            states,
            metaMap,
            data,
            cap,
            false,
            true
          );
          const fallbackSrc = generateSrcCandidatesForDay(
            dayIndex,
            dateStr,
            states,
            metaMap,
            data,
            cap,
            false,
            true
          );
          const fallbackOwnEsYsp = fallbackEsYsp.filter((c) => !c.usedSupport);
          const fallbackOwnSrc = fallbackSrc.filter((c) => !c.usedSupport);
          combined =
            fallbackOwnEsYsp.length > 0 && fallbackOwnSrc.length > 0
              ? buildCombinedList(fallbackOwnEsYsp, fallbackOwnSrc)
              : [];
          if (combined.length === 0) {
            combined = buildCombinedList(fallbackEsYsp, fallbackSrc);
          }
        }

        // Last-resort fallback: if someone has a partial-day DONT_WANT today (e.g., 09:00–17:00 DONT_WANT)
        // and the schedule cannot rotate with intact 24h shifts ("liste dönmediği zaman başka uygun kimse yoksa"),
        // allow splitting today's shift (e.g. 8+16 or 12+12) so the person with partial DONT_WANT can take
        // the non-overlapping complementary hours (e.g. 16h 17:00–09:00)!
        if (combined.length === 0) {
          const hasPartialDontWantToday = Array.from(metaMap.values()).some((m) =>
            m.partialDontWantSpecs.has(dayIndex)
          );
          if (hasPartialDontWantToday) {
            const splitFallbackEsYsp = generateEsYspCandidatesForDay(
              dayIndex,
              dateStr,
              states,
              metaMap,
              data,
              cap,
              true,
              true
            );
            const splitFallbackSrc = generateSrcCandidatesForDay(
              dayIndex,
              dateStr,
              states,
              metaMap,
              data,
              cap,
              true,
              true
            );
            combined = buildCombinedList(splitFallbackEsYsp, splitFallbackSrc);
          }
        }

        if (combined.length === 0) {
          return false;
        }

        // Sort by 24h integrity first (when no explicit split work model is set today), then by score ascending
        const hasExplicitSplitToday = data.personnel.some((p) => {
          const wm = getPersonWorkModelOnDate(p.id, dateStr, data);
          return wm && wm !== '24';
        });
        combined.sort((a, b) => {
          if (!hasExplicitSplitToday) {
            const aSplits =
              (a.esYsp.splitMode === '24' ? 0 : 1) + (a.src.splitMode === '24' ? 0 : 1);
            const bSplits =
              (b.esYsp.splitMode === '24' ? 0 : 1) + (b.src.splitMode === '24' ? 0 : 1);
            if (aSplits !== bSplits) return aSplits - bSplits;
          }
          return a.score - b.score;
        });

        // Branching factor limit per day to keep search responsive while allowing backtracking
        const maxBranches = dayIndex <= 5 || dayIndex >= daysInMonth - 5 ? 8 : 5;
        const limit = Math.min(combined.length, maxBranches);

        for (let i = 0; i < limit; i++) {
          const cand = combined[i];
          const workedIds = [
            ...cand.esYsp.es.map((x) => x.personId),
            ...cand.esYsp.ysp.map((x) => x.personId),
            ...cand.src.src.map((x) => x.personId).filter((pid) => !isWorkerDriverId(pid)),
          ];
          const teamKey = [...workedIds].sort().join('|');
          const esYspIds = [
            ...cand.esYsp.es.map((x) => x.personId),
            ...cand.esYsp.ysp.map((x) => x.personId),
          ].sort();
          const esYspPairKey = `PAIR:${esYspIds.join('|')}`;

          teamHistoryCounts.set(teamKey, (teamHistoryCounts.get(teamKey) || 0) + 1);
          teamHistoryCounts.set(esYspPairKey, (teamHistoryCounts.get(esYspPairKey) || 0) + 1);
          for (const cpId of cand.coOccurringConflictIds) {
            conflictPairCounts.set(cpId, (conflictPairCounts.get(cpId) || 0) + 1);
          }

          currentSchedule.push({
            date: dateStr,
            dayOfMonth: dayIndex,
            es: cand.esYsp.es,
            ysp: cand.esYsp.ysp,
            src: cand.src.src,
            splitModeES_YSP: cand.esYsp.splitMode,
            splitModeSRC: cand.src.splitMode,
            usedSupportES_YSP: cand.esYsp.usedSupport,
            usedSupportSRC: cand.src.usedSupport,
          });

          if (searchDay(dayIndex + 1, cand.nextStates)) {
            return true;
          }

          currentSchedule.pop();
          teamHistoryCounts.set(teamKey, (teamHistoryCounts.get(teamKey) || 1) - 1);
          teamHistoryCounts.set(esYspPairKey, (teamHistoryCounts.get(esYspPairKey) || 1) - 1);
          for (const cpId of cand.coOccurringConflictIds) {
            conflictPairCounts.set(cpId, Math.max(0, (conflictPairCounts.get(cpId) || 1) - 1));
          }

          if (nodesVisited > budgetForCap) {
            break;
          }
        }

        return false;
      };

      if (searchDay(1, initialStates)) {
        let repairedSchedule = repairScheduleToMeetRequiredHours(currentSchedule, data);
        if (isClassicWorkerDriverMode(data.settings)) {
          // Run fast Phase A during multi-restart search; full Phase B runs once on the winning schedule
          repairedSchedule = applyWorkerDriverOptimization(repairedSchedule, data, true);
          if (runFinalValidator(repairedSchedule, data).length > 0) {
            repairedSchedule = repairScheduleToMeetRequiredHours(repairedSchedule, data);
            repairedSchedule = applyWorkerDriverOptimization(repairedSchedule, data, true);
          }
        }
        if (runFinalValidator(repairedSchedule, data).length === 0) {
          const candidateSummaries = computeMonthlySummaries(repairedSchedule, data);
          const minTotal = candidateSummaries
            .filter((s) => s.minimizeEveryOtherDay)
            .reduce((acc, s) => acc + s.everyOtherCount, 0);
          const allEoTotal = candidateSummaries
            .filter((s) => !s.wantsEveryOtherDay)
            .reduce((acc, s) => acc + s.everyOtherCount, 0);

          if (
            !solvedAssignments ||
            minTotal < bestMinimizeTotal ||
            (minTotal === bestMinimizeTotal && allEoTotal < bestAllEveryOtherTotal)
          ) {
            solvedAssignments = repairedSchedule.map((d) => ({
              ...d,
              es: d.es.map((s) => ({ ...s })),
              ysp: d.ysp.map((s) => ({ ...s })),
              src: d.src.map((s) => ({ ...s })),
            }));
            bestMinimizeTotal = minTotal;
            bestAllEveryOtherTotal = allEoTotal;
          }

          executionLog.push(
            `AŞAMA 15-20: Kısıt sağlama arama motoru (Kademe=${cap}, Deneme #${restart + 1}, ${nodesVisited} düğüm) geçerli aylık çözüm buldu.`
          );

          // Stop early if we achieved 0 total günaşırı across the station (or after 3 restarts if minimizeEveryOtherTotal is 0)
          if (bestAllEveryOtherTotal === 0 || (bestMinimizeTotal === 0 && restart >= 2)) {
            break;
          }
        }
      }
    }

    if (solvedAssignments) {
      break;
    }
  }

  if (!solvedAssignments) {
    const bottleneckIssues = diagnoseBottleneckDay(
      deepestDayReached,
      deepestDayStates,
      metaMap,
      data
    );
    executionLog.push(
      `AŞAMA 34: Geçerli bir çözüm üretilemedi (Takılan gün: ${deepestDayReached}).`
    );
    return {
      success: false,
      assignments: [],
      summaries: [],
      validationIssues: bottleneckIssues,
      optimizationMetrics: {
        totalSupportShifts: 0,
        totalSplitDays: 0,
        conflictPairCoOccurrences: 0,
        repeatedTeamCount: 0,
        esSpreadDelta: 0,
        everyOtherDayPreferenceViolations: 0,
        avoidEveryOtherActiveCount,
        avoidEveryOtherViolationsCount: 0,
        minimizeEveryOtherActiveCount,
        minimizeEveryOtherTotalAssigned: 0,
        minimizeEveryOtherTheoreticalMin: 0,
      },
      executionLog,
    };
  }

  // Stage 29–31: Optimize E.S./YSP balance, team variety, and conflict pairs without breaking hard rules
  const optimizedAssignments = optimizeValidSchedule(solvedAssignments, data, sortedConflictPairs);
  executionLog.push('AŞAMA 29-31: E.S./YSP dengesi ve ekip çeşitliliği optimizasyonu tamamlandı.');

  // Stage 21–28 & 32–34: Final Validator across the entire month
  const finalIssues = runFinalValidator(optimizedAssignments, data);
  if (finalIssues.length > 0) {
    executionLog.push(
      `AŞAMA 32-34: Son doğrulamada ${finalIssues.length} kural ihlali saptandı, liste reddedildi.`
    );
    return {
      success: false,
      assignments: [],
      summaries: [],
      validationIssues: finalIssues,
      optimizationMetrics: {
        totalSupportShifts: 0,
        totalSplitDays: 0,
        conflictPairCoOccurrences: 0,
        repeatedTeamCount: 0,
        esSpreadDelta: 0,
        everyOtherDayPreferenceViolations: finalIssues.filter((i) =>
          i.ruleId.includes('EVERY_OTHER')
        ).length,
        avoidEveryOtherActiveCount,
        avoidEveryOtherViolationsCount: finalIssues.filter((i) =>
          i.ruleId.includes('AVOID_EVERY_OTHER')
        ).length,
        minimizeEveryOtherActiveCount,
        minimizeEveryOtherTotalAssigned: 0,
        minimizeEveryOtherTheoreticalMin: 0,
      },
      executionLog,
    };
  }

  const summaries = computeMonthlySummaries(optimizedAssignments, data);

  // Calculate optimization metrics
  let totalSupportShifts = 0;
  let totalSplitDays = 0;
  let conflictPairCoOccurrences = 0;
  let repeatedTeamCount = 0;
  const seenTeams = new Map<string, number>();

  for (const day of optimizedAssignments) {
    const allSegs = [...day.es, ...day.ysp, ...day.src].filter((s) => !isWorkerDriverId(s.personId));
    totalSupportShifts += allSegs.filter((s) => s.isSupport).length;
    const isIntentionalWorkerDay =
      Boolean(data.settings.workerDriverEnabled) &&
      day.src.some((s) => isWorkerDriverId(s.personId));
    const hasUnexpectedEsYspSplit =
      (day.es.length > 1 &&
        !day.es.some((s) => isDriver24hCompletionSegment(s, day, data))) ||
      (day.ysp.length > 1 &&
        !day.ysp.some((s) => isDriver24hCompletionSegment(s, day, data)));
    const hasUnexpectedSrcSplit = day.src.length > 1 && !isIntentionalWorkerDay;
    if (hasUnexpectedEsYspSplit || hasUnexpectedSrcSplit) {
      totalSplitDays++;
    }
    const ids = Array.from(new Set(allSegs.map((s) => s.personId)));
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const k = ids[i] < ids[j] ? `${ids[i]}|${ids[j]}` : `${ids[j]}|${ids[i]}`;
        if (conflictPairSet.has(k)) {
          conflictPairCoOccurrences++;
        }
      }
    }
    const tKey = [...ids].sort().join('|');
    const prev = seenTeams.get(tKey) || 0;
    if (prev >= 1) repeatedTeamCount++;
    seenTeams.set(tKey, prev + 1);
  }

  const personMapForMetrics = new Map<string, Person>(data.personnel.map((p) => [p.id, p]));
  const pureAabtEsCounts = summaries
    .filter(
      (s) =>
        s.primaryPool === 'ES_YSP' &&
        s.title === 'AABT' &&
        personMapForMetrics.get(s.personId)?.canES
    )
    .map((s) => s.esCount);
  const aabtEsCounts =
    pureAabtEsCounts.length > 1
      ? pureAabtEsCounts
      : summaries
          .filter(
            (s) =>
              s.primaryPool === 'ES_YSP' &&
              canTitleBeES(s.title) &&
              personMapForMetrics.get(s.personId)?.canES
          )
          .map((s) => s.esCount);
  const esSpreadDelta =
    aabtEsCounts.length > 1 ? Math.max(...aabtEsCounts) - Math.min(...aabtEsCounts) : 0;

  const avoidEveryOtherViolationsCount = summaries
    .filter((s) => s.avoidEveryOtherDay && s.everyOtherCount > 0)
    .reduce((acc, s) => acc + s.everyOtherCount, 0);

  const minimizeEveryOtherTotalAssigned = summaries
    .filter((s) => s.minimizeEveryOtherDay)
    .reduce((acc, s) => acc + s.everyOtherCount, 0);

  executionLog.push(
    'AŞAMA 32-33: SON KESİN DOĞRULAMA (16/16 kural kontrolü) sıfır hata ile geçti. Liste onaylandı.'
  );

  const finalScheduleResult: ScheduleResult = {
    success: true,
    assignments: optimizedAssignments,
    summaries,
    validationIssues: [],
    optimizationMetrics: {
      totalSupportShifts,
      totalSplitDays,
      conflictPairCoOccurrences,
      repeatedTeamCount,
      esSpreadDelta,
      everyOtherDayPreferenceViolations: avoidEveryOtherViolationsCount,
      avoidEveryOtherActiveCount,
      avoidEveryOtherViolationsCount,
      minimizeEveryOtherActiveCount,
      minimizeEveryOtherTotalAssigned,
      minimizeEveryOtherTheoreticalMin: minimizeEveryOtherTotalAssigned,
    },
    executionLog,
  };

  finalScheduleResult.suggestions = generateScheduleSuggestions(finalScheduleResult, data);
  return finalScheduleResult;
}

/**
 * Generates a canonical fingerprint for a monthly schedule so duplicate combinations
 * are never presented to the user.
 */
export function computeScheduleSignature(assignments: DailyAssignment[]): string {
  const segSig = (segs: AssignmentSegment[]) =>
    segs
      .map((s) => `${s.personId}:${s.startTime}-${s.endTime}:${s.hours}`)
      .sort()
      .join(',');
  return assignments
    .map((d) => `${d.date}|${segSig(d.es)}|${segSig(d.ysp)}|${segSig(d.src)}`)
    .join(';');
}

/**
 * Counts how many days in the month differ between two schedules (by assigned personnel & shift times).
 */
export function countDifferentDays(a: DailyAssignment[], b: DailyAssignment[]): number {
  const segSig = (segs: AssignmentSegment[]) =>
    segs
      .map((s) => `${s.personId}:${s.startTime}-${s.endTime}:${s.hours}`)
      .sort()
      .join(',');
  const bMap = new Map<string, string>();
  for (const d of b) {
    bMap.set(d.date, `${segSig(d.es)}|${segSig(d.ysp)}|${segSig(d.src)}`);
  }
  let diff = 0;
  for (const d of a) {
    const sigA = `${segSig(d.es)}|${segSig(d.ysp)}|${segSig(d.src)}`;
    if (bMap.get(d.date) !== sigA) {
      diff++;
    }
  }
  return diff;
}

function recordAssignmentsInDiversityMap(
  assignments: DailyAssignment[],
  diversityMap: Map<string, number>
): void {
  for (let i = 0; i < assignments.length; i++) {
    const day = assignments[i];
    const dayIndex = i + 1;
    const workedIds = [...day.es, ...day.ysp, ...day.src]
      .filter((s) => !isWorkerDriverId(s.personId))
      .map((s) => s.personId);
    const teamKey = Array.from(new Set(workedIds)).sort().join('|');
    const tMapKey = `${dayIndex}|T:${teamKey}`;
    diversityMap.set(tMapKey, (diversityMap.get(tMapKey) || 0) + 1);
    for (const pid of new Set(workedIds)) {
      const pMapKey = `${dayIndex}|P:${pid}`;
      diversityMap.set(pMapKey, (diversityMap.get(pMapKey) || 0) + 1);
    }
  }
}

export function buildScheduleAlternative(
  result: ScheduleResult,
  indexOneBased: number,
  referenceAssignments: DailyAssignment[],
  customId?: string
): ScheduleAlternative {
  const sig = computeScheduleSignature(result.assignments);
  const diffDaysFromFirst =
    indexOneBased === 1 ? 0 : countDifferentDays(result.assignments, referenceAssignments);
  const totalEveryOtherCount = result.summaries
    .filter((s) => !s.wantsEveryOtherDay)
    .reduce((acc, s) => acc + s.everyOtherCount, 0);
  const overtimes = result.summaries.map((s) => s.overtimeHours);
  const maxOvertimeHours = overtimes.length > 0 ? Math.max(...overtimes) : 0;
  const minOvertimeHours = overtimes.length > 0 ? Math.min(...overtimes) : 0;
  return {
    id: customId || `alt-${indexOneBased}-${sig.length}-${diffDaysFromFirst}`,
    label: `Kombinasyon ${indexOneBased}`,
    signature: sig,
    result,
    diffDaysFromFirst,
    totalEveryOtherCount,
    maxOvertimeHours,
    minOvertimeHours,
    overtimeSpreadHours: Math.max(0, maxOvertimeHours - minOvertimeHours),
    totalSupportShifts: result.optimizationMetrics.totalSupportShifts,
    esSpreadDelta: result.optimizationMetrics.esSpreadDelta,
    isBestQuality: indexOneBased === 1,
  };
}

function finalizeValidatedAlternative(
  solvedAssignments: DailyAssignment[],
  data: StationWorkspaceData,
  sortedConflictPairs: NormalizedConflictPair[],
  conflictPairSet: Set<string>,
  executionLog: string[]
): ScheduleResult | null {
  const optimizedAssignments = optimizeValidSchedule(solvedAssignments, data, sortedConflictPairs);
  const finalIssues = runFinalValidator(optimizedAssignments, data);
  if (finalIssues.length > 0) {
    return null;
  }

  const summaries = computeMonthlySummaries(optimizedAssignments, data);
  const avoidEveryOtherActiveCount = data.personnel.filter((p) => p.avoidEveryOtherDay).length;
  const minimizeEveryOtherActiveCount = data.personnel.filter((p) => p.minimizeEveryOtherDay).length;

  let totalSupportShifts = 0;
  let totalSplitDays = 0;
  let conflictPairCoOccurrences = 0;
  let repeatedTeamCount = 0;
  const seenTeams = new Map<string, number>();

  for (const day of optimizedAssignments) {
    const allSegs = [...day.es, ...day.ysp, ...day.src].filter((s) => !isWorkerDriverId(s.personId));
    totalSupportShifts += allSegs.filter((s) => s.isSupport).length;
    const isIntentionalWorkerDay =
      Boolean(data.settings.workerDriverEnabled) &&
      day.src.some((s) => isWorkerDriverId(s.personId));
    const hasUnexpectedEsYspSplit =
      (day.es.length > 1 &&
        !day.es.some((s) => isDriver24hCompletionSegment(s, day, data))) ||
      (day.ysp.length > 1 &&
        !day.ysp.some((s) => isDriver24hCompletionSegment(s, day, data)));
    const hasUnexpectedSrcSplit = day.src.length > 1 && !isIntentionalWorkerDay;
    if (hasUnexpectedEsYspSplit || hasUnexpectedSrcSplit) {
      totalSplitDays++;
    }
    const ids = Array.from(new Set(allSegs.map((s) => s.personId)));
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const k = ids[i] < ids[j] ? `${ids[i]}|${ids[j]}` : `${ids[j]}|${ids[i]}`;
        if (conflictPairSet.has(k)) {
          conflictPairCoOccurrences++;
        }
      }
    }
    const tKey = [...ids].sort().join('|');
    const prev = seenTeams.get(tKey) || 0;
    if (prev >= 1) repeatedTeamCount++;
    seenTeams.set(tKey, prev + 1);
  }

  const personMapForMetrics = new Map<string, Person>(data.personnel.map((p) => [p.id, p]));
  const pureAabtEsCounts = summaries
    .filter(
      (s) =>
        s.primaryPool === 'ES_YSP' &&
        s.title === 'AABT' &&
        personMapForMetrics.get(s.personId)?.canES
    )
    .map((s) => s.esCount);
  const aabtEsCounts =
    pureAabtEsCounts.length > 1
      ? pureAabtEsCounts
      : summaries
          .filter(
            (s) =>
              s.primaryPool === 'ES_YSP' &&
              canTitleBeES(s.title) &&
              personMapForMetrics.get(s.personId)?.canES
          )
          .map((s) => s.esCount);
  const esSpreadDelta =
    aabtEsCounts.length > 1 ? Math.max(...aabtEsCounts) - Math.min(...aabtEsCounts) : 0;
  const avoidEveryOtherViolationsCount = summaries
    .filter((s) => s.avoidEveryOtherDay && s.everyOtherCount > 0)
    .reduce((acc, s) => acc + s.everyOtherCount, 0);
  const minimizeEveryOtherTotalAssigned = summaries
    .filter((s) => s.minimizeEveryOtherDay)
    .reduce((acc, s) => acc + s.everyOtherCount, 0);

  const res: ScheduleResult = {
    success: true,
    assignments: optimizedAssignments,
    summaries,
    validationIssues: [],
    optimizationMetrics: {
      totalSupportShifts,
      totalSplitDays,
      conflictPairCoOccurrences,
      repeatedTeamCount,
      esSpreadDelta,
      everyOtherDayPreferenceViolations: avoidEveryOtherViolationsCount,
      avoidEveryOtherActiveCount,
      avoidEveryOtherViolationsCount,
      minimizeEveryOtherActiveCount,
      minimizeEveryOtherTotalAssigned,
      minimizeEveryOtherTheoreticalMin: minimizeEveryOtherTotalAssigned,
    },
    executionLog,
  };
  return res;
}

function searchSingleAlternativeSchedule(
  data: StationWorkspaceData,
  metaMap: Map<string, PrecomputedPersonMeta>,
  sortedConflictPairs: NormalizedConflictPair[],
  conflictPairSet: Set<string>,
  daysInMonth: number,
  cap: number,
  jitterSeed: number,
  nodeBudget: number,
  diversityAvoidMap: Map<string, number>
): ScheduleResult | null {
  const { year, month } = data.settings;
  let nodesVisited = 0;
  const initialStates = buildInitialStates(data);
  const currentSchedule: DailyAssignment[] = [];
  const teamHistoryCounts = new Map<string, number>();
  const conflictPairCounts = new Map<string, number>();

  const searchDay = (
    dayIndex: number,
    states: Map<string, PersonDynamicState>
  ): boolean => {
    if (dayIndex > daysInMonth) return true;
    nodesVisited++;
    if (nodesVisited > nodeBudget) return false;

    const dateStr = makeDateStr(year, month, dayIndex);
    let esYspList = generateEsYspCandidatesForDay(
      dayIndex,
      dateStr,
      states,
      metaMap,
      data,
      cap,
      false,
      false
    );
    let srcList = generateSrcCandidatesForDay(
      dayIndex,
      dateStr,
      states,
      metaMap,
      data,
      cap,
      false,
      false
    );
    if (esYspList.length === 0) {
      esYspList = generateEsYspCandidatesForDay(
        dayIndex,
        dateStr,
        states,
        metaMap,
        data,
        cap,
        false,
        true
      );
    }
    if (srcList.length === 0) {
      srcList = generateSrcCandidatesForDay(
        dayIndex,
        dateStr,
        states,
        metaMap,
        data,
        cap,
        false,
        true
      );
    }
    if (esYspList.length === 0 || srcList.length === 0) return false;

    interface AltCombinedCandidate {
      esYsp: RolePairCandidate;
      src: SrcCandidate;
      nextStates: Map<string, PersonDynamicState>;
      score: number;
      coOccurringConflictIds: string[];
    }

    const buildList = (esCands: RolePairCandidate[], srCands: SrcCandidate[]) => {
      const out: AltCombinedCandidate[] = [];
      for (const ey of esCands) {
        for (const sr of srCands) {
          const allSegs = [...ey.es, ...ey.ysp, ...sr.src];
          let intraOverlap = false;
          const byPerson = new Map<string, AssignmentSegment[]>();
          for (const seg of allSegs) {
            const arr = byPerson.get(seg.personId) || [];
            arr.push(seg);
            byPerson.set(seg.personId, arr);
          }
          for (const segs of byPerson.values()) {
            if (segs.length > 1) {
              for (let a = 0; a < segs.length; a++) {
                for (let b = a + 1; b < segs.length; b++) {
                  if (
                    doIntraDayShiftsOverlap(
                      { hours: segs[a].hours, startTime: segs[a].startTime },
                      { hours: segs[b].hours, startTime: segs[b].startTime }
                    )
                  ) {
                    intraOverlap = true;
                    break;
                  }
                }
                if (intraOverlap) break;
              }
            }
            if (intraOverlap) break;
          }
          if (intraOverlap) continue;

          let conflictViolated = false;
          const coOccurringConflictIds: string[] = [];
          for (const cp of sortedConflictPairs) {
            if (arePersonsWorkingTogetherOnDay(cp.person1, cp.person2, allSegs, dayIndex)) {
              const alreadyCount = conflictPairCounts.get(cp.id) || 0;
              let futureMandBoth = 0;
              if (cp.maxTogether < 99) {
                const m1 = metaMap.get(cp.person1);
                const m2 = metaMap.get(cp.person2);
                if (m1 && m2) {
                  for (let fd = dayIndex + 1; fd <= daysInMonth; fd++) {
                    if (m1.mandatoryDays.has(fd) && m2.mandatoryDays.has(fd)) futureMandBoth++;
                  }
                }
              }
              if (alreadyCount + 1 + futureMandBoth > cp.maxTogether) {
                conflictViolated = true;
                break;
              }
              coOccurringConflictIds.push(cp.id);
            }
          }
          if (conflictViolated) continue;

          const nextStates = applyDayAndValidateLookahead(
            dayIndex,
            ey.es,
            ey.ysp,
            sr.src,
            states,
            metaMap,
            daysInMonth,
            Boolean(data.settings.workerDriverEnabled)
          );
          if (!nextStates) continue;

          const score = scoreDailyCandidate(
            dayIndex,
            ey.es,
            ey.ysp,
            sr.src,
            nextStates,
            states,
            metaMap,
            data,
            teamHistoryCounts,
            sortedConflictPairs,
            conflictPairCounts,
            jitterSeed,
            diversityAvoidMap,
            true
          );

          out.push({
            esYsp: ey,
            src: sr,
            nextStates,
            score,
            coOccurringConflictIds,
          });
        }
      }
      return out;
    };

    const ownEs = esYspList.filter((c) => !c.usedSupport);
    const ownSr = srcList.filter((c) => !c.usedSupport);
    let combined = ownEs.length > 0 && ownSr.length > 0 ? buildList(ownEs, ownSr) : [];
    if (combined.length === 0) combined = buildList(esYspList, srcList);

    if (combined.length === 0) {
      const fbEs = generateEsYspCandidatesForDay(dayIndex, dateStr, states, metaMap, data, cap, false, true);
      const fbSr = generateSrcCandidatesForDay(dayIndex, dateStr, states, metaMap, data, cap, false, true);
      const fbOwnEs = fbEs.filter((c) => !c.usedSupport);
      const fbOwnSr = fbSr.filter((c) => !c.usedSupport);
      combined = fbOwnEs.length > 0 && fbOwnSr.length > 0 ? buildList(fbOwnEs, fbOwnSr) : [];
      if (combined.length === 0) combined = buildList(fbEs, fbSr);
    }

    if (combined.length === 0) return false;

    const hasExplicitSplitToday = data.personnel.some((p) => {
      const wm = getPersonWorkModelOnDate(p.id, dateStr, data);
      return wm && wm !== '24';
    });
    combined.sort((a, b) => {
      if (!hasExplicitSplitToday) {
        const aSplits =
          (a.esYsp.splitMode === '24' ? 0 : 1) + (a.src.splitMode === '24' ? 0 : 1);
        const bSplits =
          (b.esYsp.splitMode === '24' ? 0 : 1) + (b.src.splitMode === '24' ? 0 : 1);
        if (aSplits !== bSplits) return aSplits - bSplits;
      }
      return a.score - b.score;
    });

    const maxBranches = dayIndex <= 5 || dayIndex >= daysInMonth - 5 ? 8 : 5;
    const limit = Math.min(combined.length, maxBranches);
    for (let i = 0; i < limit; i++) {
      const cand = combined[i];
      const workedIds = [
        ...cand.esYsp.es.map((x) => x.personId),
        ...cand.esYsp.ysp.map((x) => x.personId),
        ...cand.src.src.map((x) => x.personId).filter((pid) => !isWorkerDriverId(pid)),
      ];
      const teamKey = [...workedIds].sort().join('|');
      const esYspIds = [
        ...cand.esYsp.es.map((x) => x.personId),
        ...cand.esYsp.ysp.map((x) => x.personId),
      ].sort();
      const esYspPairKey = `PAIR:${esYspIds.join('|')}`;

      currentSchedule.push({
        date: dateStr,
        dayOfMonth: dayIndex,
        es: cand.esYsp.es,
        ysp: cand.esYsp.ysp,
        src: cand.src.src,
        splitModeES_YSP: cand.esYsp.splitMode,
        splitModeSRC: cand.src.splitMode,
        usedSupportES_YSP: cand.esYsp.usedSupport,
        usedSupportSRC: cand.src.usedSupport,
      });
      teamHistoryCounts.set(teamKey, (teamHistoryCounts.get(teamKey) || 0) + 1);
      teamHistoryCounts.set(esYspPairKey, (teamHistoryCounts.get(esYspPairKey) || 0) + 1);
      for (const cpId of cand.coOccurringConflictIds) {
        conflictPairCounts.set(cpId, (conflictPairCounts.get(cpId) || 0) + 1);
      }

      if (searchDay(dayIndex + 1, cand.nextStates)) {
        return true;
      }

      currentSchedule.pop();
      teamHistoryCounts.set(teamKey, (teamHistoryCounts.get(teamKey) || 1) - 1);
      teamHistoryCounts.set(esYspPairKey, (teamHistoryCounts.get(esYspPairKey) || 1) - 1);
      for (const cpId of cand.coOccurringConflictIds) {
        conflictPairCounts.set(cpId, Math.max(0, (conflictPairCounts.get(cpId) || 1) - 1));
      }

      if (nodesVisited > nodeBudget) break;
    }
    return false;
  };

  if (!searchDay(1, initialStates)) return null;

  let repaired = repairScheduleToMeetRequiredHours(currentSchedule, data);
  if (isClassicWorkerDriverMode(data.settings)) {
    repaired = applyWorkerDriverOptimization(repaired, data, true);
    if (runFinalValidator(repaired, data).length > 0) {
      repaired = repairScheduleToMeetRequiredHours(repaired, data);
      repaired = applyWorkerDriverOptimization(repaired, data, true);
    }
  }
  if (runFinalValidator(repaired, data).length > 0) return null;

  return finalizeValidatedAlternative(repaired, data, sortedConflictPairs, conflictPairSet, [
    `Alternatif kombinasyon üretildi (Kademe=${cap}, Tohum=${jitterSeed}, ${nodesVisited} düğüm).`,
    'SON KESİN DOĞRULAMA (tüm kurallar ve istekler) sıfır hata ile geçti.',
  ]);
}

export interface AlternativeGenerationOptions {
  maxAlternatives?: number;
  maxTimeMs?: number;
  seedOffset?: number;
}

/**
 * Generates the primary optimal schedule plus multiple genuinely distinct valid alternative
 * combinations that obey the exact same hard rules, user requests, leaves, trainings, and preferences.
 */
export function generateMonthlyScheduleWithAlternatives(
  data: StationWorkspaceData,
  options?: AlternativeGenerationOptions
): {
  primary: ScheduleResult;
  alternatives: ScheduleAlternative[];
} {
  const maxAlternatives = Math.max(1, Math.min(10, options?.maxAlternatives ?? 3));
  const maxTimeMs = options?.maxTimeMs ?? 4500;
  const seedOffset = options?.seedOffset ?? 0;

  const primary = generateMonthlySchedule(data);
  if (!primary.success) {
    return { primary, alternatives: [] };
  }

  const firstAlt = buildScheduleAlternative(primary, 1, primary.assignments);
  const alternatives: ScheduleAlternative[] = [firstAlt];
  const seenSignatures = new Set<string>([firstAlt.signature]);

  if (maxAlternatives <= 1) {
    return { primary, alternatives };
  }

  const { year, month } = data.settings;
  const daysInMonth = getDaysInMonth(year, month);
  const metaMap = buildPrecomputedMeta(data, daysInMonth);
  const sortedConflictPairs = getSortedNormalizedConflictPairs(data.conflictPairs);
  const conflictPairSet = new Set<string>();
  for (const cp of sortedConflictPairs) {
    const k = cp.person1 < cp.person2 ? `${cp.person1}|${cp.person2}` : `${cp.person2}|${cp.person1}`;
    conflictPairSet.add(k);
  }

  const diversityAvoidMap = new Map<string, number>();
  recordAssignmentsInDiversityMap(primary.assignments, diversityAvoidMap);

  const primaryMaxCap = Math.min(
    3,
    Math.max(
      0,
      ...primary.summaries
        .filter((s) => !s.wantsEveryOtherDay)
        .map((s) => s.everyOtherCount)
    )
  );
  const capsOrder = Array.from(new Set([primaryMaxCap, 0, 1, 2, 3])).sort((a, b) => a - b);

  const startTime = Date.now();
  const maxAttempts = (maxAlternatives - 1) * 4;

  for (let attempt = 0; attempt < maxAttempts && alternatives.length < maxAlternatives; attempt++) {
    if (attempt >= 1 && Date.now() - startTime > maxTimeMs) {
      break;
    }
    const cap = capsOrder[Math.min(capsOrder.length - 1, Math.floor(attempt / 3))];
    const jitterSeed = seedOffset + 101 + attempt * 37;
    const altResult = searchSingleAlternativeSchedule(
      data,
      metaMap,
      sortedConflictPairs,
      conflictPairSet,
      daysInMonth,
      cap,
      jitterSeed,
      1600,
      diversityAvoidMap
    );
    if (!altResult) continue;

    const sig = computeScheduleSignature(altResult.assignments);
    if (seenSignatures.has(sig)) {
      continue;
    }
    seenSignatures.add(sig);
    recordAssignmentsInDiversityMap(altResult.assignments, diversityAvoidMap);
    alternatives.push(
      buildScheduleAlternative(altResult, alternatives.length + 1, primary.assignments)
    );
  }

  return { primary, alternatives };
}

/**
 * Generates additional unique valid alternative combinations building upon an existing list
 * without discarding any combinations the user has already reviewed.
 */
export function generateMoreScheduleAlternatives(
  data: StationWorkspaceData,
  existingAlternatives: ScheduleAlternative[],
  countToAdd = 3,
  seedOffset?: number
): ScheduleAlternative[] {
  if (existingAlternatives.length === 0) {
    return generateMonthlyScheduleWithAlternatives(data, { maxAlternatives: countToAdd }).alternatives;
  }

  const { year, month } = data.settings;
  const daysInMonth = getDaysInMonth(year, month);
  const metaMap = buildPrecomputedMeta(data, daysInMonth);
  const sortedConflictPairs = getSortedNormalizedConflictPairs(data.conflictPairs);
  const conflictPairSet = new Set<string>();
  for (const cp of sortedConflictPairs) {
    const k = cp.person1 < cp.person2 ? `${cp.person1}|${cp.person2}` : `${cp.person2}|${cp.person1}`;
    conflictPairSet.add(k);
  }

  const reference = existingAlternatives[0].result.assignments;
  const seenSignatures = new Set<string>(existingAlternatives.map((a) => a.signature));
  const diversityAvoidMap = new Map<string, number>();
  for (const alt of existingAlternatives) {
    recordAssignmentsInDiversityMap(alt.result.assignments, diversityAvoidMap);
  }

  const refMaxCap = Math.min(
    3,
    Math.max(
      0,
      ...existingAlternatives[0].result.summaries
        .filter((s) => !s.wantsEveryOtherDay)
        .map((s) => s.everyOtherCount)
    )
  );
  const capsOrder = Array.from(new Set([refMaxCap, 0, 1, 2, 3])).sort((a, b) => a - b);

  const newlyFound: ScheduleAlternative[] = [];
  const startSeed = seedOffset ?? 500 + existingAlternatives.length * 131 + (Date.now() % 997);
  const startTime = Date.now();
  const maxAttempts = countToAdd * 5;

  for (let attempt = 0; attempt < maxAttempts && newlyFound.length < countToAdd; attempt++) {
    if (attempt >= 1 && Date.now() - startTime > 3800) {
      break;
    }
    const cap = capsOrder[Math.min(capsOrder.length - 1, Math.floor(attempt / 3))];
    const jitterSeed = startSeed + attempt * 43;
    const altResult = searchSingleAlternativeSchedule(
      data,
      metaMap,
      sortedConflictPairs,
      conflictPairSet,
      daysInMonth,
      cap,
      jitterSeed,
      1800,
      diversityAvoidMap
    );
    if (!altResult) continue;

    const sig = computeScheduleSignature(altResult.assignments);
    if (seenSignatures.has(sig)) continue;

    seenSignatures.add(sig);
    recordAssignmentsInDiversityMap(altResult.assignments, diversityAvoidMap);
    const nextNum = existingAlternatives.length + newlyFound.length + 1;
    newlyFound.push(buildScheduleAlternative(altResult, nextNum, reference));
  }

  return newlyFound;
}

function cloneAssignmentsDeep(assignments: DailyAssignment[]): DailyAssignment[] {
  return assignments.map((d) => ({
    ...d,
    es: d.es.map((s) => ({ ...s })),
    ysp: d.ysp.map((s) => ({ ...s })),
    src: d.src.map((s) => ({ ...s })),
  }));
}

function getPersonLeaveHoursReduction(
  s: { effectiveRequiredHours?: number; normalHours: number; leaveDeductedHours?: number },
  baseRequiredHours = 168
): number {
  const req = s.effectiveRequiredHours ?? s.normalHours;
  const reductionFromBase = Math.max(0, baseRequiredHours - req);
  return Math.max(s.leaveDeductedHours ?? 0, reductionFromBase);
}

function getPersonOvertimeTargetOffset(
  s: PersonMonthlySummary,
  baseRequiredHours = 168
): number {
  if (
    typeof s.targetOvertimeHours === 'number' &&
    !isNaN(s.targetOvertimeHours) &&
    s.targetOvertimeHours >= 0
  ) {
    return s.targetOvertimeHours;
  }
  const leaveHoursReduction = getPersonLeaveHoursReduction(s, baseRequiredHours);
  const hasLeave = leaveHoursReduction > 0;
  // Rule: "yıllık izin kullanan personele diğer personellere oranla daha az mesai gider.
  // yani fazla mesaileri dağıtırken eğer muhammed kaya yıllık izin kullandıysa ve aylık çalışma saati düştüyse ona daha az fazla mesai gider"
  const req = s.effectiveRequiredHours ?? s.normalHours;
  const minPossible24Overtime = Math.max(0, Math.ceil(req / 24) * 24 - req);
  const leaveNegativeOffset = minPossible24Overtime - 28;
  if (s.overtimePriority) {
    return hasLeave ? leaveNegativeOffset + 6 : 14;
  }
  return hasLeave ? leaveNegativeOffset : 0;
}

function evaluateOvertimeObjective(
  summaries: PersonMonthlySummary[],
  assignments: DailyAssignment[],
  data: StationWorkspaceData,
  preferredPersonIds?: string[]
) {
  const personMap = new Map<string, Person>(data.personnel.map((p) => [p.id, p]));
  const baseRequiredHours = data.settings.requiredHours;
  const scope = getEffectiveOvertimeBalanceScope(data);
  const eligSummaries = summaries.filter(
    (s) =>
      s.wantsOvertime ||
      (typeof s.targetOvertimeHours === 'number' &&
        !isNaN(s.targetOvertimeHours) &&
        s.targetOvertimeHours > 0)
  );
  const pool = eligSummaries.length > 0 ? eligSummaries : summaries;

  // Explicit per-person target overtime deviation metrics
  const targetOtSummaries = summaries.filter(
    (s) =>
      typeof s.targetOvertimeHours === 'number' &&
      !isNaN(s.targetOvertimeHours) &&
      s.targetOvertimeHours >= 0
  );
  const targetOtAbsError = targetOtSummaries.reduce(
    (acc, s) => acc + Math.abs(s.overtimeHours - (s.targetOvertimeHours as number)),
    0
  );
  const targetOtSqError = targetOtSummaries.reduce((acc, s) => {
    const diff = s.overtimeHours - (s.targetOvertimeHours as number);
    return acc + diff * diff;
  }, 0);

  // Raw overtime spread (station-wide and per-pool for UI reporting)
  const maxOvertime = pool.reduce((m, s) => Math.max(m, s.overtimeHours), 0);
  const minOvertime = pool.reduce((m, s) => Math.min(m, s.overtimeHours), Infinity);
  const spread = maxOvertime - (Number.isFinite(minOvertime) ? minOvertime : 0);

  const esRawPool = pool.filter((s) => personMap.get(s.personId)?.primaryPool !== 'SRC');
  const srcRawPool = pool.filter((s) => personMap.get(s.personId)?.primaryPool === 'SRC');
  const esRawSpread =
    esRawPool.length > 0
      ? Math.max(...esRawPool.map((s) => s.overtimeHours)) -
        Math.min(...esRawPool.map((s) => s.overtimeHours))
      : 0;
  const srcRawSpread =
    srcRawPool.length > 0
      ? Math.max(...srcRawPool.map((s) => s.overtimeHours)) -
        Math.min(...srcRawPool.map((s) => s.overtimeHours))
      : 0;
  const withinPoolRawMaxSpread = Math.max(esRawSpread, srcRawSpread);

  // Target-offset adjusted overtime among non-explicitly-targeted pool (or full pool if all have explicit targets)
  const nonExplicitPool = pool.filter(
    (s) =>
      !(
        typeof s.targetOvertimeHours === 'number' &&
        !isNaN(s.targetOvertimeHours) &&
        s.targetOvertimeHours >= 0
      )
  );
  const effectiveAdjPool = nonExplicitPool.length > 0 ? nonExplicitPool : pool;
  const adjList = effectiveAdjPool.map(
    (s) => s.overtimeHours - getPersonOvertimeTargetOffset(s, baseRequiredHours)
  );
  const maxAdjOvertime = adjList.length > 0 ? Math.max(...adjList) : 0;
  const minAdjOvertime = adjList.length > 0 ? Math.min(...adjList) : 0;
  const adjSpread = maxAdjOvertime - minAdjOvertime;
  const sumSqOvertime = adjList.reduce((acc, v) => acc + v * v, 0);

  // Per-pool adjusted spread & centered variance (for WITHIN_POOL mode so ES/YSP and SRC balance independently)
  const computePoolStats = (items: PersonMonthlySummary[]) => {
    if (items.length === 0) return { spread: 0, variance: 0 };
    const vals = items.map(
      (s) => s.overtimeHours - getPersonOvertimeTargetOffset(s, baseRequiredHours)
    );
    const maxV = Math.max(...vals);
    const minV = Math.min(...vals);
    const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
    const variance = vals.reduce((acc, v) => acc + (v - mean) * (v - mean), 0);
    return { spread: maxV - minV, variance };
  };
  const esStats = computePoolStats(
    effectiveAdjPool.filter((s) => personMap.get(s.personId)?.primaryPool !== 'SRC')
  );
  const srcStats = computePoolStats(
    effectiveAdjPool.filter((s) => personMap.get(s.personId)?.primaryPool === 'SRC')
  );
  const withinPoolMaxSpread = Math.max(esStats.spread, srcStats.spread);
  const withinPoolTotalSpread = esStats.spread + srcStats.spread;
  const withinPoolSumSq = esStats.variance + srcStats.variance;

  const total24OvertimeCount = summaries.reduce((acc, s) => acc + s.overtime24Count, 0);
  const nonWantOvertimeHours = summaries
    .filter(
      (s) =>
        !s.wantsOvertime &&
        !(
          typeof s.targetOvertimeHours === 'number' &&
          !isNaN(s.targetOvertimeHours) &&
          s.targetOvertimeHours > 0
        )
    )
    .reduce((acc, s) => acc + s.overtimeHours, 0);
  const avoidViolations = summaries
    .filter((s) => s.avoidEveryOtherDay)
    .reduce((acc, s) => acc + s.everyOtherCount, 0);
  const minimizeTotal = summaries
    .filter((s) => s.minimizeEveryOtherDay)
    .reduce((acc, s) => acc + s.everyOtherCount, 0);
  const totalEveryOtherCount = summaries
    .filter((s) => !s.wantsEveryOtherDay)
    .reduce((acc, s) => acc + s.everyOtherCount, 0);
  const totalSupportCount = summaries.reduce((acc, s) => acc + s.supportCount, 0);

  // Support fairness metrics: Volunteers << Non-volunteers; among volunteers, supportPriority gets +1 notch edge without hogging all shifts
  const supportFairness = computeSupportFairnessMetrics(assignments, personMap, data.personnel);
  const supportTierPenalty = supportFairness.supportFairnessPenalty;
  const unwantedSupportCount = supportFairness.unwantedSupportCount;
  const prioritySupportCount = supportFairness.prioritySupportCount;

  const priorityOvertimeHours = summaries
    .filter((s) => s.wantsOvertime && s.overtimePriority)
    .reduce((acc, s) => acc + s.overtimeHours, 0);

  const leaveNonPriorityOvertimeHours = summaries
    .filter(
      (s) =>
        s.wantsOvertime &&
        getPersonLeaveHoursReduction(s, baseRequiredHours) > 0
    )
    .reduce((acc, s) => acc + s.overtimeHours, 0);

  let preferredOvertimeHours = 0;
  if (preferredPersonIds && preferredPersonIds.length > 0) {
    const prefSet = new Set(preferredPersonIds);
    preferredOvertimeHours = summaries
      .filter((s) => prefSet.has(s.personId))
      .reduce((acc, s) => acc + s.overtimeHours, 0);
  }

  let prioritySplit12Count = 0;
  let nonPrioritySplit12Count = 0;
  for (const day of assignments) {
    const roleGroups = [day.es, day.ysp, day.src];
    for (const segs of roleGroups) {
      if (segs.length > 1) {
        for (const seg of segs) {
          if (seg.hours === 12) {
            const p = personMap.get(seg.personId);
            if (p?.wantsOvertime && p?.overtimePriority) {
              prioritySplit12Count++;
            } else {
              nonPrioritySplit12Count++;
            }
          }
        }
      }
    }
  }

  let wantSatisfiedCount = 0;
  for (const pref of data.preferences) {
    if (pref.type !== 'WANT') continue;
    const day = assignments.find((d) => d.date === pref.date);
    if (!day) continue;
    const hasPerson = [...day.es, ...day.ysp, ...day.src].some(
      (seg) => seg.personId === pref.personId
    );
    if (hasPerson) wantSatisfiedCount++;
  }

  return {
    scope,
    targetOtAbsError,
    targetOtSqError,
    maxOvertime,
    minOvertime: Number.isFinite(minOvertime) ? minOvertime : 0,
    spread,
    withinPoolRawMaxSpread,
    maxAdjOvertime,
    minAdjOvertime,
    adjSpread,
    sumSqOvertime,
    withinPoolMaxSpread,
    withinPoolTotalSpread,
    withinPoolSumSq,
    total24OvertimeCount,
    nonWantOvertimeHours,
    avoidViolations,
    minimizeTotal,
    totalEveryOtherCount,
    totalSupportCount,
    supportTierPenalty,
    unwantedSupportCount,
    prioritySupportCount,
    wantSatisfiedCount,
    priorityOvertimeHours,
    leaveNonPriorityOvertimeHours,
    preferredOvertimeHours,
    prioritySplit12Count,
    nonPrioritySplit12Count,
  };
}

function isCandidateStrictlyBetterOvertime(
  curr: ReturnType<typeof evaluateOvertimeObjective>,
  next: ReturnType<typeof evaluateOvertimeObjective>,
  preferPriorityForSplits = false,
  hasPreferredPersonnel = false,
  allowSupportForOvertimeEqualization = false,
  allowEveryOtherForOvertimeEqualization = false
): boolean {
  // Always protect strict avoidEveryOtherDay ("Günaşırı Çalışmasın"), WANT preferences, and non-want overtime
  if (next.avoidViolations > curr.avoidViolations) return false;
  if (next.wantSatisfiedCount < curr.wantSatisfiedCount) return false;
  if (next.nonWantOvertimeHours > curr.nonWantOvertimeHours) return false;

  const isWithinPoolScope = curr.scope === 'WITHIN_POOL';
  const canTakeCrossPoolSupport = !isWithinPoolScope && allowSupportForOvertimeEqualization;

  const improvesWithinPoolOt =
    next.withinPoolMaxSpread < curr.withinPoolMaxSpread ||
    (next.withinPoolMaxSpread === curr.withinPoolMaxSpread &&
      next.withinPoolTotalSpread < curr.withinPoolTotalSpread) ||
    (next.withinPoolMaxSpread <= curr.withinPoolMaxSpread &&
      next.withinPoolTotalSpread <= curr.withinPoolTotalSpread &&
      curr.withinPoolSumSq - next.withinPoolSumSq >= 288);

  const improvesAllStationOt =
    next.maxAdjOvertime < curr.maxAdjOvertime ||
    (next.maxAdjOvertime === curr.maxAdjOvertime && next.adjSpread < curr.adjSpread) ||
    (next.maxAdjOvertime <= curr.maxAdjOvertime &&
      next.adjSpread <= curr.adjSpread &&
      curr.sumSqOvertime - next.sumSqOvertime >= 288);

  const genuineOvertimeEqualization =
    next.nonWantOvertimeHours < curr.nonWantOvertimeHours ||
    next.targetOtSqError < curr.targetOtSqError ||
    (isWithinPoolScope ? improvesWithinPoolOt : improvesAllStationOt);

  // Günaşırı guard:
  // - In zero-günaşırı pass (`!allowEveryOtherForOvertimeEqualization`): never increase minimizeTotal or totalEveryOtherCount.
  // - In overtime-equalization günaşırı pass (`allowEveryOtherForOvertimeEqualization`):
  //   allow creating günaşırı on non-avoidEveryOtherDay personnel (including `minimizeEveryOtherDay`)
  //   ONLY when it genuinely equalizes overtime ("fazla mesai için günaşırı yazılabilir sorun değil").
  const increasesEveryOther =
    next.minimizeTotal > curr.minimizeTotal ||
    next.totalEveryOtherCount > curr.totalEveryOtherCount;
  if (increasesEveryOther) {
    if (!allowEveryOtherForOvertimeEqualization || !genuineOvertimeEqualization) {
      return false;
    }
  }

  // Cross-pool support guard:
  // - In WITHIN_POOL mode: NEVER add support shifts for overtime equalization.
  // - In ALL_STATION mode: ONLY add support shifts when it genuinely equalizes overtime across the station.
  if (!hasPreferredPersonnel && next.totalSupportCount > curr.totalSupportCount) {
    if (!canTakeCrossPoolSupport) return false;
    const substantialOvertimeEqualization =
      next.nonWantOvertimeHours < curr.nonWantOvertimeHours ||
      next.targetOtSqError < curr.targetOtSqError ||
      improvesAllStationOt;
    if (!substantialOvertimeEqualization) return false;
  }

  if (next.nonWantOvertimeHours < curr.nonWantOvertimeHours) return true;

  // Shed unnecessary cross-pool support shifts when balance does not worsen
  if (!hasPreferredPersonnel && next.totalSupportCount < curr.totalSupportCount) {
    if (isWithinPoolScope) {
      if (
        next.withinPoolMaxSpread <= curr.withinPoolMaxSpread &&
        next.withinPoolTotalSpread <= curr.withinPoolTotalSpread
      ) {
        return true;
      }
    } else if (
      next.maxAdjOvertime <= curr.maxAdjOvertime &&
      next.adjSpread <= curr.adjSpread &&
      next.sumSqOvertime <= curr.sumSqOvertime
    ) {
      return true;
    }
  }

  // Primary overtime objective: match explicit per-person `targetOvertimeHours` as closely as possible
  if (next.targetOtSqError < curr.targetOtSqError) return true;
  if (next.targetOtSqError > curr.targetOtSqError) return false;
  if (next.targetOtAbsError < curr.targetOtAbsError) return true;
  if (next.targetOtAbsError > curr.targetOtAbsError) return false;

  if (preferPriorityForSplits) {
    // Never lose a 12h shift already assigned to an Ekstra FM Önceliği person
    if (next.prioritySplit12Count < curr.prioritySplit12Count) {
      return false;
    }
    if (next.prioritySplit12Count > curr.prioritySplit12Count) {
      return true;
    }
  }

  // If user selected preferred personnel to receive overtime:
  if (hasPreferredPersonnel) {
    if (next.preferredOvertimeHours > curr.preferredOvertimeHours) {
      if (next.maxOvertime <= curr.maxOvertime && next.spread <= curr.spread) {
        return true;
      }
      if (next.spread <= 24 && next.maxOvertime <= curr.maxOvertime + 24) {
        return true;
      }
    }
    if (next.preferredOvertimeHours < curr.preferredOvertimeHours) {
      return false;
    }
  }

  // Scope-specific overtime balance comparison
  if (isWithinPoolScope) {
    if (next.withinPoolMaxSpread < curr.withinPoolMaxSpread) return true;
    if (next.withinPoolMaxSpread > curr.withinPoolMaxSpread) return false;

    if (next.withinPoolTotalSpread < curr.withinPoolTotalSpread) return true;
    if (next.withinPoolTotalSpread > curr.withinPoolTotalSpread) return false;

    if (next.withinPoolSumSq < curr.withinPoolSumSq - 1e-6) return true;
    if (next.withinPoolSumSq > curr.withinPoolSumSq + 1e-6) return false;
  } else {
    // ALL_STATION: Compare station-wide priority & annual-leave adjusted overtime metrics
    if (next.maxAdjOvertime < curr.maxAdjOvertime) return true;
    if (next.maxAdjOvertime > curr.maxAdjOvertime) return false;

    if (next.adjSpread < curr.adjSpread) return true;
    if (next.adjSpread > curr.adjSpread) return false;

    if (next.sumSqOvertime < curr.sumSqOvertime) return true;
    if (next.sumSqOvertime > curr.sumSqOvertime) return false;
  }

  // Among equally balanced overtime outcomes, prefer fewer günaşırı first, then fair support distribution
  if (next.totalEveryOtherCount < curr.totalEveryOtherCount) return true;
  if (next.totalEveryOtherCount > curr.totalEveryOtherCount) return false;
  if (next.minimizeTotal < curr.minimizeTotal) return true;
  if (next.minimizeTotal > curr.minimizeTotal) return false;

  if (next.supportTierPenalty < curr.supportTierPenalty) return true;
  if (next.supportTierPenalty > curr.supportTierPenalty) return false;

  if (next.leaveNonPriorityOvertimeHours < curr.leaveNonPriorityOvertimeHours) return true;
  if (next.leaveNonPriorityOvertimeHours > curr.leaveNonPriorityOvertimeHours) return false;

  if (hasPreferredPersonnel && next.preferredOvertimeHours > curr.preferredOvertimeHours) {
    return true;
  }

  if (next.priorityOvertimeHours > curr.priorityOvertimeHours) return true;
  return false;
}

/**
 * Runs intact (non-splitting) shift transfers (1-hop direct, 1-hop with same-day ES<->YSP swap,
 * and 2-hop relay transfers including same-day & adjacent-day relays) to balance overtime
 * according to `overtimeBalanceScope` (`WITHIN_POOL` vs `ALL_STATION`) while respecting
 * support preferences (`wantsDriverSupport`, `wantsHealthSupport`, `supportPriority`),
 * `overtimePriority`, explicit `targetOvertimeHours`, and annual-leave overtime reduction.
 */
function runNonSplittingOvertimePass(
  initialAssignments: DailyAssignment[],
  data: StationWorkspaceData,
  fixedSrcKeys: Set<string>,
  preferPriorityForSplits = false,
  preferredPersonIds?: string[],
  allowSupportForOvertimeEqualization = false,
  allowEveryOtherForOvertimeEqualization = false
): {
  assignments: DailyAssignment[];
  summaries: PersonMonthlySummary[];
  objective: ReturnType<typeof evaluateOvertimeObjective>;
  transfersCount: number;
} {
  const personMap = new Map<string, Person>(data.personnel.map((p) => [p.id, p]));
  const baseRequiredHours = data.settings.requiredHours;
  const scope = getEffectiveOvertimeBalanceScope(data);
  const effectiveAllowSupport = allowSupportForOvertimeEqualization && scope === 'ALL_STATION';
  const hasUserPref = Boolean(preferredPersonIds && preferredPersonIds.length > 0);
  const isUserPreferred = (pid: string) =>
    Boolean(preferredPersonIds && preferredPersonIds.length > 0 && preferredPersonIds.includes(pid));

  let workingAssignments = cloneAssignmentsDeep(initialAssignments);
  let currentSummaries = computeMonthlySummaries(workingAssignments, data);
  let currentObj = evaluateOvertimeObjective(currentSummaries, workingAssignments, data, preferredPersonIds);
  let transfersCount = 0;

  const roles: Array<{ key: 'es' | 'ysp' | 'src'; role: RoleType }> = [
    { key: 'es', role: 'ES' },
    { key: 'ysp', role: 'YSP' },
    { key: 'src', role: 'SRC' },
  ];

  const recomputeDayFlags = (day: DailyAssignment) => {
    day.usedSupportES_YSP = [...day.es, ...day.ysp].some((s) => s.isSupport);
    day.usedSupportSRC = day.src.some((s) => s.isSupport);
  };

  const isWorkingOnDay = (sched: DailyAssignment[], dIdx: number, pid: string): boolean => {
    if (dIdx < 0 || dIdx >= sched.length) return false;
    const d = sched[dIdx];
    return [...d.es, ...d.ysp, ...d.src].some((s) => s.personId === pid);
  };

  for (let pass = 0; pass < 35; pass++) {
    let bestCand: DailyAssignment[] | null = null;
    let bestSummaries: PersonMonthlySummary[] | null = null;
    let bestObj = currentObj;

    const donors = [...currentSummaries]
      .filter((s) => s.overtimeHours > 0 || s.overtime12Count > 0)
      .sort((a, b) => {
        if (hasUserPref) {
          const aPref = isUserPreferred(a.personId);
          const bPref = isUserPreferred(b.personId);
          if (aPref !== bPref) {
            return aPref ? 1 : -1;
          }
        }
        const aAboveTarget =
          typeof a.targetOvertimeHours === 'number' && a.overtimeHours > a.targetOvertimeHours
            ? a.overtimeHours - a.targetOvertimeHours
            : 0;
        const bAboveTarget =
          typeof b.targetOvertimeHours === 'number' && b.overtimeHours > b.targetOvertimeHours
            ? b.overtimeHours - b.targetOvertimeHours
            : 0;
        if (bAboveTarget !== aAboveTarget) return bAboveTarget - aAboveTarget;

        const aAdj = a.overtimeHours - getPersonOvertimeTargetOffset(a, baseRequiredHours);
        const bAdj = b.overtimeHours - getPersonOvertimeTargetOffset(b, baseRequiredHours);
        if (bAdj !== aAdj) return bAdj - aAdj;

        const aHasLeave = getPersonLeaveHoursReduction(a, baseRequiredHours) > 0;
        const bHasLeave = getPersonLeaveHoursReduction(b, baseRequiredHours) > 0;
        if (aHasLeave !== bHasLeave) return aHasLeave ? -1 : 1;

        if (a.overtimePriority !== b.overtimePriority) {
          return a.overtimePriority ? 1 : -1;
        }
        return b.overtimeHours !== a.overtimeHours
          ? b.overtimeHours - a.overtimeHours
          : b.totalHours - a.totalHours;
      });

    const eligReceivers = [...currentSummaries]
      .filter(
        (s) =>
          s.wantsOvertime ||
          isUserPreferred(s.personId) ||
          (typeof s.targetOvertimeHours === 'number' && s.targetOvertimeHours > 0)
      )
      .sort((a, b) => {
        if (hasUserPref) {
          const aPref = isUserPreferred(a.personId) ? 1 : 0;
          const bPref = isUserPreferred(b.personId) ? 1 : 0;
          if (aPref !== bPref) return bPref - aPref;
        }
        const aBelowTarget =
          typeof a.targetOvertimeHours === 'number' && a.overtimeHours < a.targetOvertimeHours
            ? a.targetOvertimeHours - a.overtimeHours
            : 0;
        const bBelowTarget =
          typeof b.targetOvertimeHours === 'number' && b.overtimeHours < b.targetOvertimeHours
            ? b.targetOvertimeHours - b.overtimeHours
            : 0;
        if (bBelowTarget !== aBelowTarget) return bBelowTarget - aBelowTarget;

        const aAdj = a.overtimeHours - getPersonOvertimeTargetOffset(a, baseRequiredHours);
        const bAdj = b.overtimeHours - getPersonOvertimeTargetOffset(b, baseRequiredHours);
        if (aAdj !== bAdj) return aAdj - bAdj;

        const aHasLeave = getPersonLeaveHoursReduction(a, baseRequiredHours) > 0;
        const bHasLeave = getPersonLeaveHoursReduction(b, baseRequiredHours) > 0;
        if (aHasLeave !== bHasLeave) return aHasLeave ? 1 : -1;

        if (a.overtimePriority !== b.overtimePriority) {
          return a.overtimePriority ? -1 : 1;
        }
        return a.overtimeHours !== b.overtimeHours
          ? a.overtimeHours - b.overtimeHours
          : a.totalHours - b.totalHours;
      });

    const candidateReceivers =
      eligReceivers.length > 0
        ? eligReceivers
        : [...currentSummaries].sort((a, b) => {
            if (hasUserPref) {
              const aPref = isUserPreferred(a.personId) ? 1 : 0;
              const bPref = isUserPreferred(b.personId) ? 1 : 0;
              if (aPref !== bPref) return bPref - aPref;
            }
            const aHasLeave = getPersonLeaveHoursReduction(a, baseRequiredHours) > 0;
            const bHasLeave = getPersonLeaveHoursReduction(b, baseRequiredHours) > 0;
            if (aHasLeave !== bHasLeave) return aHasLeave ? 1 : -1;
            return a.totalHours - b.totalHours;
          });

    // 1. Search all 1-hop direct intact transfers (including same-day ES<->YSP swap when donor is ES/YSP)
    for (const donor of donors) {
      const donorReq = donor.effectiveRequiredHours ?? donor.normalHours;
      const donorAdj = donor.overtimeHours - getPersonOvertimeTargetOffset(donor, baseRequiredHours);
      const donorHasLeave = getPersonLeaveHoursReduction(donor, baseRequiredHours) > 0;
      for (let dIdx = 0; dIdx < workingAssignments.length; dIdx++) {
        const day = workingAssignments[dIdx];
        for (const { key, role } of roles) {
          const segs = day[key];
          for (let sIdx = 0; sIdx < segs.length; sIdx++) {
            const seg = segs[sIdx];
            if (seg.personId !== donor.personId) continue;
            if (isWorkerDriverId(seg.personId)) continue;
            if (isDriver24hCompletionSegment(seg, day, data)) continue;
            if (
              role === 'SRC' &&
              seg.hours === 16 &&
              [...day.es, ...day.ysp].some(
                (y) => y.personId === seg.personId && isDriver24hCompletionSegment(y, day, data)
              )
            ) {
              continue;
            }
            if (donor.totalHours - seg.hours < donorReq) continue;
            if (fixedSrcKeys.has(`${day.date}|${donor.personId}`)) continue;

            for (const recv of candidateReceivers) {
              if (recv.personId === donor.personId) continue;
              if (isWorkingOnDay(workingAssignments, dIdx, recv.personId)) continue;
              if (
                seg.hours === 24 &&
                (isWorkingOnDay(workingAssignments, dIdx - 1, recv.personId) ||
                  isWorkingOnDay(workingAssignments, dIdx + 1, recv.personId))
              ) {
                continue;
              }

              const recvAdj = recv.overtimeHours - getPersonOvertimeTargetOffset(recv, baseRequiredHours);
              const recvHasLeave = getPersonLeaveHoursReduction(recv, baseRequiredHours) > 0;
              if (recvHasLeave && !donorHasLeave && donor.wantsOvertime && !isUserPreferred(recv.personId)) {
                continue;
              }
              const donorDislikesOT = !donor.wantsOvertime && recv.wantsOvertime;
              const donorTargetImproved =
                typeof donor.targetOvertimeHours === 'number' &&
                donor.targetOvertimeHours >= 0 &&
                Math.abs(donor.overtimeHours - seg.hours - donor.targetOvertimeHours) <
                  Math.abs(donor.overtimeHours - donor.targetOvertimeHours);
              const recvTargetImproved =
                typeof recv.targetOvertimeHours === 'number' &&
                recv.targetOvertimeHours >= 0 &&
                Math.abs(recv.overtimeHours + seg.hours - recv.targetOvertimeHours) <
                  Math.abs(recv.overtimeHours - recv.targetOvertimeHours);
              const targetOtUpgrade = donorTargetImproved || recvTargetImproved;

              const userPrefUpgrade =
                hasUserPref &&
                !isUserPreferred(donor.personId) &&
                isUserPreferred(recv.personId) &&
                (donor.overtimeHours >= recv.overtimeHours || donor.totalHours >= recv.totalHours);
              const priorityOrLeaveUpgrade =
                donorAdj - recvAdj > seg.hours ||
                (donorHasLeave && !recvHasLeave && donor.overtimeHours >= recv.overtimeHours) ||
                (!donor.overtimePriority &&
                  recv.overtimePriority &&
                  !recvHasLeave &&
                  ((preferPriorityForSplits && seg.hours === 12) ||
                    donor.overtimeHours >= recv.overtimeHours));

              const supportFairnessSwapEligible =
                seg.isSupport &&
                donor.overtimeHours - recv.overtimeHours === seg.hours &&
                donor.wantsOvertime === recv.wantsOvertime &&
                donorHasLeave === recvHasLeave;

              if (
                !donorDislikesOT &&
                !targetOtUpgrade &&
                !userPrefUpgrade &&
                !priorityOrLeaveUpgrade &&
                !supportFairnessSwapEligible &&
                donor.overtimeHours - recv.overtimeHours <= seg.hours
              ) {
                continue;
              }

              const recvPerson = personMap.get(recv.personId);
              if (!recvPerson) continue;

              // If this segment is a 16h health shift trimmed for driver 24h completion,
              // never transfer it to a receiver who has already reached their max8HourTrimCount cap!
              if (
                seg.hours === 16 &&
                role !== 'SRC' &&
                segs.some((s) => isDriver24hCompletionSegment(s, day, data)) &&
                typeof recvPerson.max8HourTrimCount === 'number' &&
                !isNaN(recvPerson.max8HourTrimCount) &&
                recvPerson.max8HourTrimCount >= 0
              ) {
                const maxCap = Math.floor(recvPerson.max8HourTrimCount);
                if (maxCap <= 0) continue;
                let recvCurrentTrims = 0;
                for (const d of workingAssignments) {
                  for (const list of [d.ysp, d.es]) {
                    if (
                      list.length === 2 &&
                      list.some((s) => isDriver24hCompletionSegment(s, d, data)) &&
                      list.some(
                        (s) =>
                          s.personId === recv.personId &&
                          s.hours === 16 &&
                          s.startTime === '17:00'
                      )
                    ) {
                      recvCurrentTrims++;
                    }
                  }
                }
                if (recvCurrentTrims >= maxCap) continue;
              }

              const allowCrossPoolHere =
                hasUserPref ||
                (effectiveAllowSupport &&
                  (donorDislikesOT || targetOtUpgrade || donorAdj - recvAdj > seg.hours));

              const dayVariants: Array<{ cand: DailyAssignment[]; checkSegs: AssignmentSegment[] }> = [];

              if (
                (role === 'ES' && canTitleBeES(recvPerson.title) && recvPerson.canES) ||
                (role === 'YSP' && recvPerson.canYSP) ||
                (role === 'SRC' && recvPerson.canSRC)
              ) {
                const newIsSupport =
                  (role === 'SRC' && recvPerson.primaryPool !== 'SRC') ||
                  (role !== 'SRC' && recvPerson.primaryPool === 'SRC');
                if (allowCrossPoolHere || !newIsSupport || seg.isSupport) {
                  const cand = cloneAssignmentsDeep(workingAssignments);
                  const newSeg: AssignmentSegment = {
                    ...seg,
                    personId: recv.personId,
                    isSupport: newIsSupport,
                  };
                  cand[dIdx][key][sIdx] = newSeg;
                  recomputeDayFlags(cand[dIdx]);
                  dayVariants.push({ cand, checkSegs: [newSeg] });
                }
              }

              // Same-day ES <-> YSP swap if donor is on ES (24h), recv is ATT (canYSP), and day's YSP is AABT (canES)
              if (
                key === 'es' &&
                segs.length === 1 &&
                seg.hours === 24 &&
                day.ysp.length === 1 &&
                day.ysp[0].hours === 24 &&
                recvPerson.canYSP &&
                (allowCrossPoolHere || recvPerson.primaryPool !== 'SRC' || seg.isSupport) &&
                !fixedSrcKeys.has(`${day.date}|${day.ysp[0].personId}`)
              ) {
                const yspP = personMap.get(day.ysp[0].personId);
                if (yspP && canTitleBeES(yspP.title) && yspP.canES) {
                  const cand = cloneAssignmentsDeep(workingAssignments);
                  const esSeg: AssignmentSegment = {
                    personId: yspP.id,
                    role: 'ES',
                    startTime: '09:00',
                    endTime: '09:00',
                    hours: 24,
                    isSupport: yspP.primaryPool === 'SRC',
                  };
                  const yspSeg: AssignmentSegment = {
                    personId: recv.personId,
                    role: 'YSP',
                    startTime: '09:00',
                    endTime: '09:00',
                    hours: 24,
                    isSupport: recvPerson.primaryPool === 'SRC',
                  };
                  cand[dIdx].es = [esSeg];
                  cand[dIdx].ysp = [yspSeg];
                  recomputeDayFlags(cand[dIdx]);
                  dayVariants.push({ cand, checkSegs: [esSeg, yspSeg] });
                }
              }

              for (const variant of dayVariants) {
                let allElig = true;
                for (const cSeg of variant.checkSegs) {
                  if (!checkStrictEligibility(cSeg, day.date, variant.cand, data).eligible) {
                    allElig = false;
                    break;
                  }
                }
                if (!allElig) continue;

                const nextSummaries = computeMonthlySummaries(variant.cand, data);
                const nextObj = evaluateOvertimeObjective(
                  nextSummaries,
                  variant.cand,
                  data,
                  preferredPersonIds
                );
                if (
                  isCandidateStrictlyBetterOvertime(
                    bestObj,
                    nextObj,
                    preferPriorityForSplits,
                    hasUserPref,
                    effectiveAllowSupport,
                    allowEveryOtherForOvertimeEqualization
                  )
                ) {
                  bestCand = variant.cand;
                  bestSummaries = nextSummaries;
                  bestObj = nextObj;
                }
              }
            }
          }
        }
      }
    }

    if (bestCand && bestSummaries) {
      workingAssignments = bestCand;
      currentSummaries = bestSummaries;
      currentObj = bestObj;
      transfersCount++;
      continue;
    }

    // 2. If no 1-hop transfer is available, search 2-hop relay intact transfers:
    // Donor gives 24h on day d1 to Mid, and Mid gives 24h on day d2 to Receiver (0 splits).
    // Supports:
    // - Same-day relay (d2Idx === d1Idx): Mid switches role on d1 (e.g. ES/YSP -> SRC support), Receiver takes Mid's vacated ES/YSP slot!
    // - Different-day relay (including adjacent days |d2Idx - d1Idx| === 1) with ES<->YSP flips on d1 and/or d2.
    // - Evaluates all eligible Mid candidates (prioritizing Tier 1 support volunteers over Tier 2 and Tier 3) and picks the best!
    let bestRelayCand: DailyAssignment[] | null = null;
    let bestRelaySummaries: PersonMonthlySummary[] | null = null;
    let bestRelayObj = currentObj;

    for (const donor of donors) {
      const donorReq = donor.effectiveRequiredHours ?? donor.normalHours;
      if (donor.totalHours - 24 < donorReq) continue;
      const donorAdj = donor.overtimeHours - getPersonOvertimeTargetOffset(donor, baseRequiredHours);
      const donorHasLeave = getPersonLeaveHoursReduction(donor, baseRequiredHours) > 0;

      for (const recv of candidateReceivers) {
        if (recv.personId === donor.personId) continue;
        const recvAdj = recv.overtimeHours - getPersonOvertimeTargetOffset(recv, baseRequiredHours);
        const recvHasLeave = getPersonLeaveHoursReduction(recv, baseRequiredHours) > 0;
        if (recvHasLeave && !donorHasLeave && donor.wantsOvertime && !isUserPreferred(recv.personId)) {
          continue;
        }
        const donorDislikesOT = !donor.wantsOvertime && recv.wantsOvertime;
        const donorTargetImproved =
          typeof donor.targetOvertimeHours === 'number' &&
          donor.targetOvertimeHours >= 0 &&
          Math.abs(donor.overtimeHours - 24 - donor.targetOvertimeHours) <
            Math.abs(donor.overtimeHours - donor.targetOvertimeHours);
        const recvTargetImproved =
          typeof recv.targetOvertimeHours === 'number' &&
          recv.targetOvertimeHours >= 0 &&
          Math.abs(recv.overtimeHours + 24 - recv.targetOvertimeHours) <
            Math.abs(recv.overtimeHours - recv.targetOvertimeHours);
        const targetOtUpgrade = donorTargetImproved || recvTargetImproved;
        const userPrefUpgrade =
          hasUserPref &&
          !isUserPreferred(donor.personId) &&
          isUserPreferred(recv.personId) &&
          donor.overtimeHours >= recv.overtimeHours;
        const priorityOrLeaveUpgrade =
          donorAdj - recvAdj > 24 ||
          (donorHasLeave && !recvHasLeave && donor.overtimeHours >= recv.overtimeHours) ||
          (!donor.overtimePriority &&
            recv.overtimePriority &&
            !recvHasLeave &&
            donor.overtimeHours >= recv.overtimeHours);
        if (
          !donorDislikesOT &&
          !targetOtUpgrade &&
          !userPrefUpgrade &&
          !priorityOrLeaveUpgrade &&
          donor.overtimeHours - recv.overtimeHours <= 24
        ) {
          continue;
        }

        const recvPerson = personMap.get(recv.personId);
        if (!recvPerson) continue;

        const allowCrossPoolRelay =
          hasUserPref ||
          (effectiveAllowSupport &&
            (donorDislikesOT || targetOtUpgrade || donorAdj - recvAdj > 24));

        for (let d1Idx = 0; d1Idx < workingAssignments.length; d1Idx++) {
          const day1 = workingAssignments[d1Idx];
          for (const { key: key1 } of roles) {
            const segs1 = day1[key1];
            if (segs1.length !== 1 || segs1[0].personId !== donor.personId || segs1[0].hours !== 24) {
              continue;
            }
            if (fixedSrcKeys.has(`${day1.date}|${donor.personId}`)) continue;
            const role1 = segs1[0].role;

            // Sort mid candidates: volunteers (Tier 1/2) before non-volunteers (Tier 3),
            // and among volunteers balance fairly with +1 notch edge for supportPriority
            const sortedMids = [...currentSummaries].sort((a, b) => {
              const pA = personMap.get(a.personId);
              const pB = personMap.get(b.personId);
              const isSupA =
                pA !== undefined &&
                ((role1 === 'SRC' && pA.primaryPool !== 'SRC') ||
                  (role1 !== 'SRC' && pA.primaryPool === 'SRC'));
              const isSupB =
                pB !== undefined &&
                ((role1 === 'SRC' && pB.primaryPool !== 'SRC') ||
                  (role1 !== 'SRC' && pB.primaryPool === 'SRC'));
              const tierA = pA ? getSupportTier(pA, role1, isSupA) : 3;
              const tierB = pB ? getSupportTier(pB, role1, isSupB) : 3;
              const groupA = tierA === 0 ? 0 : tierA <= 2 ? 1 : 2;
              const groupB = tierB === 0 ? 0 : tierB <= 2 ? 1 : 2;
              if (groupA !== groupB) return groupA - groupB;
              const effA = a.supportCount - (pA?.supportPriority ? 0.6 : 0);
              const effB = b.supportCount - (pB?.supportPriority ? 0.6 : 0);
              if (Math.abs(effA - effB) > 1e-6) return effA - effB;
              return a.supportCount - b.supportCount;
            });

            for (const mid of sortedMids) {
              if (mid.personId === donor.personId || mid.personId === recv.personId) continue;
              const midPerson = personMap.get(mid.personId);
              if (!midPerson) continue;

              // Can mid take role1 directly or via ES<->YSP flip on day1?
              const canMidDirectRole1 =
                (role1 === 'ES' && canTitleBeES(midPerson.title) && midPerson.canES) ||
                (role1 === 'YSP' && midPerson.canYSP) ||
                (role1 === 'SRC' && midPerson.canSRC);
              const canMidFlipOnD1 =
                !canMidDirectRole1 &&
                key1 === 'es' &&
                midPerson.canYSP &&
                day1.ysp.length === 1 &&
                day1.ysp[0].hours === 24 &&
                day1.ysp[0].personId !== mid.personId &&
                !fixedSrcKeys.has(`${day1.date}|${day1.ysp[0].personId}`) &&
                (() => {
                  const yp = personMap.get(day1.ysp[0].personId);
                  return Boolean(yp && canTitleBeES(yp.title) && yp.canES);
                })();
              if (!canMidDirectRole1 && !canMidFlipOnD1) continue;

              const newSup1 =
                (role1 === 'SRC' && midPerson.primaryPool !== 'SRC') ||
                (role1 !== 'SRC' && midPerson.primaryPool === 'SRC');
              if (!allowCrossPoolRelay && newSup1 && !segs1[0].isSupport) continue;

              for (let d2Idx = 0; d2Idx < workingAssignments.length; d2Idx++) {
                // Quick rest/overlap check for Receiver on d2Idx
                if (
                  isWorkingOnDay(workingAssignments, d2Idx, recv.personId) ||
                  isWorkingOnDay(workingAssignments, d2Idx - 1, recv.personId) ||
                  isWorkingOnDay(workingAssignments, d2Idx + 1, recv.personId)
                ) {
                  continue;
                }

                // Quick rest/overlap check for Mid on d1Idx (ignoring d2Idx because Mid leaves d2Idx!)
                if (d2Idx !== d1Idx) {
                  if (isWorkingOnDay(workingAssignments, d1Idx, mid.personId)) continue;
                  if (
                    d1Idx - 1 !== d2Idx &&
                    isWorkingOnDay(workingAssignments, d1Idx - 1, mid.personId)
                  ) {
                    continue;
                  }
                  if (
                    d1Idx + 1 !== d2Idx &&
                    isWorkingOnDay(workingAssignments, d1Idx + 1, mid.personId)
                  ) {
                    continue;
                  }
                }

                const day2 = workingAssignments[d2Idx];
                for (const { key: key2 } of roles) {
                  if (d2Idx === d1Idx && key2 === key1) continue;
                  const segs2 = day2[key2];
                  if (
                    segs2.length !== 1 ||
                    segs2[0].personId !== mid.personId ||
                    segs2[0].hours !== 24
                  ) {
                    continue;
                  }
                  if (fixedSrcKeys.has(`${day2.date}|${mid.personId}`)) continue;
                  const role2 = segs2[0].role;

                  // Can Receiver take role2 directly or via ES<->YSP flip on day2?
                  const canRecvDirectRole2 =
                    (role2 === 'ES' && canTitleBeES(recvPerson.title) && recvPerson.canES) ||
                    (role2 === 'YSP' && recvPerson.canYSP) ||
                    (role2 === 'SRC' && recvPerson.canSRC);
                  const canRecvFlipOnD2 =
                    !canRecvDirectRole2 &&
                    key2 === 'es' &&
                    recvPerson.canYSP &&
                    day2.ysp.length === 1 &&
                    day2.ysp[0].hours === 24 &&
                    day2.ysp[0].personId !== donor.personId &&
                    day2.ysp[0].personId !== mid.personId &&
                    !fixedSrcKeys.has(`${day2.date}|${day2.ysp[0].personId}`) &&
                    (() => {
                      const yp = personMap.get(day2.ysp[0].personId);
                      return Boolean(yp && canTitleBeES(yp.title) && yp.canES);
                    })();
                  if (!canRecvDirectRole2 && !canRecvFlipOnD2) continue;

                  const newSup2 =
                    (role2 === 'SRC' && recvPerson.primaryPool !== 'SRC') ||
                    (role2 !== 'SRC' && recvPerson.primaryPool === 'SRC');
                  if (!allowCrossPoolRelay && newSup2 && !segs2[0].isSupport) continue;

                  // On same-day relay (d2Idx === d1Idx), avoid conflicting ES<->YSP flips on the same day
                  if (d2Idx === d1Idx && canMidFlipOnD1 && canRecvFlipOnD2) continue;

                  const cand = cloneAssignmentsDeep(workingAssignments);
                  const checkList: Array<{ seg: AssignmentSegment; date: string }> = [];

                  // Apply hop 2 (Mid -> Recv on d2Idx) first so Mid vacates d2Idx cleanly on same-day relays
                  if (canRecvDirectRole2) {
                    const newSeg2: AssignmentSegment = {
                      ...segs2[0],
                      personId: recv.personId,
                      isSupport: newSup2,
                    };
                    cand[d2Idx][key2] = [newSeg2];
                    checkList.push({ seg: newSeg2, date: day2.date });
                  } else {
                    const yspP2 = personMap.get(day2.ysp[0].personId)!;
                    const esSeg2: AssignmentSegment = {
                      personId: yspP2.id,
                      role: 'ES',
                      startTime: '09:00',
                      endTime: '09:00',
                      hours: 24,
                      isSupport: yspP2.primaryPool === 'SRC',
                    };
                    const yspSeg2: AssignmentSegment = {
                      personId: recv.personId,
                      role: 'YSP',
                      startTime: '09:00',
                      endTime: '09:00',
                      hours: 24,
                      isSupport: recvPerson.primaryPool === 'SRC',
                    };
                    cand[d2Idx].es = [esSeg2];
                    cand[d2Idx].ysp = [yspSeg2];
                    checkList.push({ seg: esSeg2, date: day2.date });
                    checkList.push({ seg: yspSeg2, date: day2.date });
                  }

                  // Apply hop 1 (Donor -> Mid on d1Idx)
                  if (canMidDirectRole1) {
                    const newSeg1: AssignmentSegment = {
                      ...segs1[0],
                      personId: mid.personId,
                      isSupport: newSup1,
                    };
                    cand[d1Idx][key1] = [newSeg1];
                    checkList.push({ seg: newSeg1, date: day1.date });
                  } else {
                    const yspP1 = personMap.get(day1.ysp[0].personId)!;
                    const esSeg1: AssignmentSegment = {
                      personId: yspP1.id,
                      role: 'ES',
                      startTime: '09:00',
                      endTime: '09:00',
                      hours: 24,
                      isSupport: yspP1.primaryPool === 'SRC',
                    };
                    const yspSeg1: AssignmentSegment = {
                      personId: mid.personId,
                      role: 'YSP',
                      startTime: '09:00',
                      endTime: '09:00',
                      hours: 24,
                      isSupport: midPerson.primaryPool === 'SRC',
                    };
                    cand[d1Idx].es = [esSeg1];
                    cand[d1Idx].ysp = [yspSeg1];
                    checkList.push({ seg: esSeg1, date: day1.date });
                    checkList.push({ seg: yspSeg1, date: day1.date });
                  }

                  recomputeDayFlags(cand[d1Idx]);
                  if (d2Idx !== d1Idx) recomputeDayFlags(cand[d2Idx]);

                  let allRelayElig = true;
                  for (const item of checkList) {
                    if (!checkStrictEligibility(item.seg, item.date, cand, data).eligible) {
                      allRelayElig = false;
                      break;
                    }
                  }
                  if (!allRelayElig) continue;

                  const nextSummaries = computeMonthlySummaries(cand, data);
                  const nextObj = evaluateOvertimeObjective(nextSummaries, cand, data, preferredPersonIds);
                  if (
                    isCandidateStrictlyBetterOvertime(
                      bestRelayObj,
                      nextObj,
                      preferPriorityForSplits,
                      hasUserPref,
                      effectiveAllowSupport,
                      allowEveryOtherForOvertimeEqualization
                    )
                  ) {
                    bestRelayCand = cand;
                    bestRelaySummaries = nextSummaries;
                    bestRelayObj = nextObj;
                  }
                }
              }
            }
          }
        }
      }
    }

    if (bestRelayCand && bestRelaySummaries) {
      workingAssignments = bestRelayCand;
      currentSummaries = bestRelaySummaries;
      currentObj = bestRelayObj;
      transfersCount += 2;
      continue;
    }

    break;
  }

  return {
    assignments: workingAssignments,
    summaries: currentSummaries,
    objective: currentObj,
    transfersCount,
  };
}

/**
 * Reassigns any existing cross-pool support shifts (both forced and overtime-equalizing)
 * to higher-priority support volunteers within the same primaryPool:
 *   Tier 1: `wantsDriverSupport`/`wantsHealthSupport` + `supportPriority` ("Öncelikli Destek")
 *   Tier 2: `wantsDriverSupport`/`wantsHealthSupport` ("Destek İstiyor")
 *   Tier 3: Capable fallback (`canSRC` / `canYSP` without opting in)
 * Uses hour-preserving same-day swaps or 2-day pool swaps with zero new günaşırı and zero strict rule violations.
 */
function reassignSupportToPreferredPersonnel(
  initialAssignments: DailyAssignment[],
  data: StationWorkspaceData,
  fixedSrcKeys: Set<string>,
  maxAllowedSplits?: number
): DailyAssignment[] {
  const personMap = new Map<string, Person>(data.personnel.map((p) => [p.id, p]));
  let working = cloneAssignmentsDeep(initialAssignments);

  const roles: Array<{ key: 'es' | 'ysp' | 'src'; role: RoleType }> = [
    { key: 'es', role: 'ES' },
    { key: 'ysp', role: 'YSP' },
    { key: 'src', role: 'SRC' },
  ];

  const recomputeDayFlags = (day: DailyAssignment) => {
    day.usedSupportES_YSP = [...day.es, ...day.ysp].some((s) => s.isSupport);
    day.usedSupportSRC = day.src.some((s) => s.isSupport);
  };

  const countWantSatisfied = (sched: DailyAssignment[]): number => {
    let cnt = 0;
    for (const pref of data.preferences) {
      if (pref.type !== 'WANT') continue;
      const day = sched.find((d) => d.date === pref.date);
      if (!day) continue;
      if ([...day.es, ...day.ysp, ...day.src].some((s) => s.personId === pref.personId)) {
        cnt++;
      }
    }
    return cnt;
  };

  for (let pass = 0; pass < 24; pass++) {
    const currSummaries = computeMonthlySummaries(working, data);
    const currSummaryMap = new Map(currSummaries.map((s) => [s.personId, s]));
    const currFairness = computeSupportFairnessMetrics(working, personMap, data.personnel);
    const currAvoid = currSummaries
      .filter((s) => s.avoidEveryOtherDay)
      .reduce((a, s) => a + s.everyOtherCount, 0);
    const currMin = currSummaries
      .filter((s) => s.minimizeEveryOtherDay)
      .reduce((a, s) => a + s.everyOtherCount, 0);
    const currTotalEo = currSummaries
      .filter((s) => !s.wantsEveryOtherDay)
      .reduce((a, s) => a + s.everyOtherCount, 0);
    const currWant = countWantSatisfied(working);

    let improved = false;

    swapOuter: for (let d1Idx = 0; d1Idx < working.length; d1Idx++) {
      const day1 = working[d1Idx];
      for (const { key: key1, role: role1 } of roles) {
        const segs1 = day1[key1];
        if (segs1.length !== 1 || segs1[0].hours !== 24 || !segs1[0].isSupport) continue;

        const personA = personMap.get(segs1[0].personId);
        if (!personA) continue;
        if (fixedSrcKeys.has(`${day1.date}|${personA.id}`)) continue;

        const tierA = getSupportTier(personA, role1, true);
        const supCountA = currSummaryMap.get(personA.id)?.supportCount ?? 0;
        const biasA = personA.supportPriority ? 0.6 : 0;

        // Candidate replacements from the same primaryPool:
        // - Always move support off Tier 3 (non-volunteers) onto volunteers (Tier 1/2)
        // - Between volunteers, transfer ONLY if it strictly improves fair "+1 notch" distribution
        //   (so priority gets at most +1 over regular volunteers and never hogs all shifts)
        const candidates = data.personnel
          .filter((pB) => {
            if (pB.id === personA.id) return false;
            if (pB.primaryPool !== personA.primaryPool) return false;
            const canRole1 =
              (role1 === 'ES' && canTitleBeES(pB.title) && pB.canES) ||
              (role1 === 'YSP' && pB.canYSP) ||
              (role1 === 'SRC' && pB.canSRC) ||
              (role1 === 'ES' && pB.canYSP);
            if (!canRole1) return false;
            const tierB = getSupportTier(pB, role1 === 'SRC' ? 'SRC' : 'YSP', true);
            if (tierA === 3 && tierB <= 2) return true;
            if (tierA <= 2 && tierB <= 2) {
              const supCountB = currSummaryMap.get(pB.id)?.supportCount ?? 0;
              const biasB = pB.supportPriority ? 0.6 : 0;
              const beforeSq =
                (supCountA - biasA) * (supCountA - biasA) +
                (supCountB - biasB) * (supCountB - biasB);
              const afterSq =
                (supCountA - 1 - biasA) * (supCountA - 1 - biasA) +
                (supCountB + 1 - biasB) * (supCountB + 1 - biasB);
              return afterSq < beforeSq - 1e-6;
            }
            return false;
          })
          .sort((a, b) => {
            const cA = currSummaryMap.get(a.id)?.supportCount ?? 0;
            const cB = currSummaryMap.get(b.id)?.supportCount ?? 0;
            const effA = cA - (a.supportPriority ? 0.6 : 0);
            const effB = cB - (b.supportPriority ? 0.6 : 0);
            if (Math.abs(effA - effB) > 1e-6) return effA - effB;
            return cA - cB;
          });

        for (const personB of candidates) {
          // Helper to place personB into day1's support slot (with ES<->YSP flip if needed)
          const trySwapTwoDays = (d2Idx: number, key2: 'es' | 'ysp' | 'src'): DailyAssignment[] | null => {
            const day2 = working[d2Idx];
            const segs2 = day2[key2];
            if (segs2.length !== 1 || segs2[0].hours !== 24 || segs2[0].personId !== personB.id) {
              return null;
            }
            if (segs2[0].isSupport) return null; // Only swap against B's own-pool shift!
            if (fixedSrcKeys.has(`${day2.date}|${personB.id}`)) return null;
            const role2 = segs2[0].role;

            const canBDirect1 =
              (role1 === 'ES' && canTitleBeES(personB.title) && personB.canES) ||
              (role1 === 'YSP' && personB.canYSP) ||
              (role1 === 'SRC' && personB.canSRC);
            const canBFlip1 =
              !canBDirect1 &&
              key1 === 'es' &&
              personB.canYSP &&
              day1.ysp.length === 1 &&
              day1.ysp[0].hours === 24 &&
              day1.ysp[0].personId !== personB.id &&
              !fixedSrcKeys.has(`${day1.date}|${day1.ysp[0].personId}`) &&
              (() => {
                const yp = personMap.get(day1.ysp[0].personId);
                return Boolean(yp && canTitleBeES(yp.title) && yp.canES);
              })();
            if (!canBDirect1 && !canBFlip1) return null;

            const canADirect2 =
              (role2 === 'ES' && canTitleBeES(personA.title) && personA.canES) ||
              (role2 === 'YSP' && personA.canYSP) ||
              (role2 === 'SRC' && personA.canSRC);
            const canAFlip2 =
              !canADirect2 &&
              key2 === 'es' &&
              personA.canYSP &&
              day2.ysp.length === 1 &&
              day2.ysp[0].hours === 24 &&
              day2.ysp[0].personId !== personA.id &&
              !fixedSrcKeys.has(`${day2.date}|${day2.ysp[0].personId}`) &&
              (() => {
                const yp = personMap.get(day2.ysp[0].personId);
                return Boolean(yp && canTitleBeES(yp.title) && yp.canES);
              })();
            if (!canADirect2 && !canAFlip2) return null;
            if (d2Idx === d1Idx && canBFlip1 && canAFlip2) return null;

            const cand = cloneAssignmentsDeep(working);
            const checkList: Array<{ seg: AssignmentSegment; date: string }> = [];

            if (canADirect2) {
              const newSeg2: AssignmentSegment = {
                ...segs2[0],
                personId: personA.id,
                isSupport: false,
              };
              cand[d2Idx][key2] = [newSeg2];
              checkList.push({ seg: newSeg2, date: day2.date });
            } else {
              const yspP2 = personMap.get(day2.ysp[0].personId)!;
              const esSeg2: AssignmentSegment = {
                personId: yspP2.id,
                role: 'ES',
                startTime: '09:00',
                endTime: '09:00',
                hours: 24,
                isSupport: yspP2.primaryPool === 'SRC',
              };
              const yspSeg2: AssignmentSegment = {
                personId: personA.id,
                role: 'YSP',
                startTime: '09:00',
                endTime: '09:00',
                hours: 24,
                isSupport: false,
              };
              cand[d2Idx].es = [esSeg2];
              cand[d2Idx].ysp = [yspSeg2];
              checkList.push({ seg: esSeg2, date: day2.date });
              checkList.push({ seg: yspSeg2, date: day2.date });
            }

            if (canBDirect1) {
              const newSeg1: AssignmentSegment = {
                ...segs1[0],
                personId: personB.id,
                isSupport: true,
              };
              cand[d1Idx][key1] = [newSeg1];
              checkList.push({ seg: newSeg1, date: day1.date });
            } else {
              const yspP1 = personMap.get(day1.ysp[0].personId)!;
              const esSeg1: AssignmentSegment = {
                personId: yspP1.id,
                role: 'ES',
                startTime: '09:00',
                endTime: '09:00',
                hours: 24,
                isSupport: yspP1.primaryPool === 'SRC',
              };
              const yspSeg1: AssignmentSegment = {
                personId: personB.id,
                role: 'YSP',
                startTime: '09:00',
                endTime: '09:00',
                hours: 24,
                isSupport: true,
              };
              cand[d1Idx].es = [esSeg1];
              cand[d1Idx].ysp = [yspSeg1];
              checkList.push({ seg: esSeg1, date: day1.date });
              checkList.push({ seg: yspSeg1, date: day1.date });
            }

            recomputeDayFlags(cand[d1Idx]);
            if (d2Idx !== d1Idx) recomputeDayFlags(cand[d2Idx]);

            for (const item of checkList) {
              if (!checkStrictEligibility(item.seg, item.date, cand, data, true, maxAllowedSplits).eligible) {
                return null;
              }
            }

            const nextSums = computeMonthlySummaries(cand, data);
            const nextAvoid = nextSums
              .filter((s) => s.avoidEveryOtherDay)
              .reduce((a, s) => a + s.everyOtherCount, 0);
            const nextMin = nextSums
              .filter((s) => s.minimizeEveryOtherDay)
              .reduce((a, s) => a + s.everyOtherCount, 0);
            const nextTotalEo = nextSums
              .filter((s) => !s.wantsEveryOtherDay)
              .reduce((a, s) => a + s.everyOtherCount, 0);
            if (nextAvoid > currAvoid || nextMin > currMin || nextTotalEo > currTotalEo) {
              return null;
            }
            if (countWantSatisfied(cand) < currWant) return null;
            const nextFairness = computeSupportFairnessMetrics(cand, personMap, data.personnel);
            if (nextFairness.supportFairnessPenalty >= currFairness.supportFairnessPenalty) {
              return null;
            }
            if (runFinalValidator(cand, data, maxAllowedSplits).length > 0) return null;

            return cand;
          };

          // 1) Try direct 1-day support transfer when personA has >= 24h more overtime than personB
          // (preserves/improves station overtime variance while fixing support fairness!)
          const sumA = currSummaryMap.get(personA.id);
          const sumB = currSummaryMap.get(personB.id);
          if (
            sumA &&
            sumB &&
            sumA.overtimeHours - sumB.overtimeHours >= 24 &&
            sumA.totalHours - 24 >= (sumA.effectiveRequiredHours ?? sumA.normalHours) &&
            sumB.wantsOvertime &&
            typeof sumA.targetOvertimeHours !== 'number' &&
            typeof sumB.targetOvertimeHours !== 'number' &&
            !(
              getPersonLeaveHoursReduction(sumB, data.settings.requiredHours) > 0 &&
              getPersonLeaveHoursReduction(sumA, data.settings.requiredHours) === 0
            )
          ) {
            const canBDirect1Only =
              (role1 === 'ES' && canTitleBeES(personB.title) && personB.canES) ||
              (role1 === 'YSP' && personB.canYSP) ||
              (role1 === 'SRC' && personB.canSRC);
            if (canBDirect1Only) {
              const directCand = cloneAssignmentsDeep(working);
              const newSegDirect: AssignmentSegment = {
                ...segs1[0],
                personId: personB.id,
                isSupport: true,
              };
              directCand[d1Idx][key1] = [newSegDirect];
              recomputeDayFlags(directCand[d1Idx]);
              if (
                checkStrictEligibility(newSegDirect, day1.date, directCand, data, true, maxAllowedSplits)
                  .eligible
              ) {
                const nextSumsDirect = computeMonthlySummaries(directCand, data);
                const nextAvoidD = nextSumsDirect
                  .filter((s) => s.avoidEveryOtherDay)
                  .reduce((a, s) => a + s.everyOtherCount, 0);
                const nextMinD = nextSumsDirect
                  .filter((s) => s.minimizeEveryOtherDay)
                  .reduce((a, s) => a + s.everyOtherCount, 0);
                const nextTotalEoD = nextSumsDirect
                  .filter((s) => !s.wantsEveryOtherDay)
                  .reduce((a, s) => a + s.everyOtherCount, 0);
                const nextFairD = computeSupportFairnessMetrics(directCand, personMap, data.personnel);
                if (
                  nextAvoidD <= currAvoid &&
                  nextMinD <= currMin &&
                  nextTotalEoD <= currTotalEo &&
                  countWantSatisfied(directCand) >= currWant &&
                  nextFairD.supportFairnessPenalty < currFairness.supportFairnessPenalty &&
                  runFinalValidator(directCand, data, maxAllowedSplits).length === 0
                ) {
                  working = directCand;
                  improved = true;
                  break swapOuter;
                }
              }
            }
          }

          // 2) Try same-day swap first (0 rest/günaşırı change!), then other days
          for (const { key: k2 } of roles) {
            if (k2 === key1) continue;
            const sameDayCand = trySwapTwoDays(d1Idx, k2);
            if (sameDayCand) {
              working = sameDayCand;
              improved = true;
              break swapOuter;
            }
          }

          for (let d2Idx = 0; d2Idx < working.length; d2Idx++) {
            if (d2Idx === d1Idx) continue;
            for (const { key: k2 } of roles) {
              const twoDayCand = trySwapTwoDays(d2Idx, k2);
              if (twoDayCand) {
                working = twoDayCand;
                improved = true;
                break swapOuter;
              }
            }
          }
        }
      }
    }

    if (!improved) break;
  }

  return working;
}

/**
 * Post-generation Overtime Balancing & Controlled 12+12 Split Engine:
 * - Respects `overtimeBalanceScope`:
 *   - `'WITHIN_POOL'`: Equalizes ES/YSP overtime within ES/YSP and SRC overtime within SRC (no new cross-pool support).
 *   - `'ALL_STATION'`: Allows cross-pool support (1-hop & 2-hop relay, respecting Tier 1/2/3 support priority) to equalize overtime across the entire station.
 * - Supports split caps via `maxAllowedSplits` (0, 1, 2, 3, 4).
 * - Preserves all 16 strict validation rules, WANT/DONT_WANT preferences, fixed SRC/E.S./YSP, and günaşırı rules.
 * - Automatic rollback if any strict rule fails.
 */
export function balanceScheduleOvertime(
  scheduleResult: ScheduleResult,
  data: StationWorkspaceData,
  maxAllowedSplits: OvertimeSplitCap = 0,
  preferredSplitPersonIds?: string[]
): OvertimeBalanceResult {
  const personMap = new Map<string, Person>(data.personnel.map((p) => [p.id, p]));
  const balanceScope = getEffectiveOvertimeBalanceScope(data);
  const originalClone = cloneAssignmentsDeep(scheduleResult.assignments);
  const initialIssues = runFinalValidator(originalClone, data);
  if (!scheduleResult.success || initialIssues.length > 0) {
    return {
      scheduleResult,
      maxAllowedSplits,
      applied: false,
      rolledBack: false,
      strictViolationsCount: initialIssues.length,
      isValid: initialIssues.length === 0,
      split12Count: 0,
      splitDetails: [],
      fullTransfersCount: 0,
      unsplit24BlocksCount: scheduleResult.summaries.reduce((a, s) => a + s.overtime24Count, 0),
      isPerfectlyEqual: false,
      inequalityReason: 'Mevcut nöbet listesi doğrulamadan geçemediği için dengeleme çalıştırılmadı.',
      statusMessage: 'Mevcut nöbet listesi doğrulamadan geçemediği için dengeleme çalıştırılmadı.',
      detailedMessage: 'Önce geçerli bir aylık nöbet listesi oluşturun.',
    };
  }

  const fixedSrcKeys = new Set([
    ...data.fixedSRC.map((f) => `${f.date}|${f.personId}`),
    ...data.workModels
      .filter((w) => Boolean(w.date && w.role && w.hours))
      .map((w) => `${w.date}|${w.personId}`),
  ]);

  const preferPriorityForSplits = maxAllowedSplits > 0;
  const allowCrossPoolEqualization = balanceScope === 'ALL_STATION';

  // PHASE 1A: Balance intact shifts within pools with ZERO new günaşırı first
  const nonSplitPhaseA = runNonSplittingOvertimePass(
    scheduleResult.assignments,
    data,
    fixedSrcKeys,
    preferPriorityForSplits,
    preferredSplitPersonIds,
    false,
    false
  );

  let workingAssignments = nonSplitPhaseA.assignments;
  let currentSummaries = nonSplitPhaseA.summaries;
  let currentObj = nonSplitPhaseA.objective;
  let fullTransfersCount = nonSplitPhaseA.transfersCount;

  // PHASE 1B: If ALL_STATION scope is active, allow cross-pool support (1-hop & 2-hop relay) with ZERO new günaşırı first
  if (allowCrossPoolEqualization) {
    const nonSplitPhaseB = runNonSplittingOvertimePass(
      workingAssignments,
      data,
      fixedSrcKeys,
      preferPriorityForSplits,
      preferredSplitPersonIds,
      true,
      false
    );
    workingAssignments = nonSplitPhaseB.assignments;
    currentSummaries = nonSplitPhaseB.summaries;
    currentObj = nonSplitPhaseB.objective;
    fullTransfersCount += nonSplitPhaseB.transfersCount;
  }

  // PHASE 1C: If overtime imbalance still remains, permit günaşırı on non-avoidEveryOtherDay personnel
  // (including `minimizeEveryOtherDay`) ONLY when it genuinely equalizes overtime
  const nonSplitPhaseC = runNonSplittingOvertimePass(
    workingAssignments,
    data,
    fixedSrcKeys,
    preferPriorityForSplits,
    preferredSplitPersonIds,
    false,
    true
  );
  workingAssignments = nonSplitPhaseC.assignments;
  currentSummaries = nonSplitPhaseC.summaries;
  currentObj = nonSplitPhaseC.objective;
  fullTransfersCount += nonSplitPhaseC.transfersCount;

  if (allowCrossPoolEqualization) {
    const nonSplitPhaseD = runNonSplittingOvertimePass(
      workingAssignments,
      data,
      fixedSrcKeys,
      preferPriorityForSplits,
      preferredSplitPersonIds,
      true,
      true
    );
    workingAssignments = nonSplitPhaseD.assignments;
    currentSummaries = nonSplitPhaseD.summaries;
    currentObj = nonSplitPhaseD.objective;
    fullTransfersCount += nonSplitPhaseD.transfersCount;

    const postCrossCleanup = runNonSplittingOvertimePass(
      workingAssignments,
      data,
      fixedSrcKeys,
      preferPriorityForSplits,
      preferredSplitPersonIds,
      false,
      false
    );
    workingAssignments = postCrossCleanup.assignments;
    currentSummaries = postCrossCleanup.summaries;
    currentObj = postCrossCleanup.objective;
    fullTransfersCount += postCrossCleanup.transfersCount;
  }

  // If İşçi Sürücü is active, re-run driver 16h optimization & balanced 8h trims after pool balancing
  if (isClassicWorkerDriverMode(data.settings)) {
    const wdBalanced = applyWorkerDriverOptimization(workingAssignments, data);
    if (runFinalValidator(wdBalanced, data, maxAllowedSplits).length === 0) {
      workingAssignments = wdBalanced;
    }
  }

  // Ensure any support shifts land on prioritized support volunteers (Tier 1 -> Tier 2 -> Tier 3)
  workingAssignments = reassignSupportToPreferredPersonnel(
    workingAssignments,
    data,
    fixedSrcKeys,
    maxAllowedSplits
  );
  currentSummaries = computeMonthlySummaries(workingAssignments, data);
  currentObj = evaluateOvertimeObjective(
    currentSummaries,
    workingAssignments,
    data,
    preferredSplitPersonIds
  );

  const splitDetails: OvertimeSplitDetail[] = [];

  const roles: Array<{ key: 'es' | 'ysp' | 'src'; role: RoleType }> = [
    { key: 'es', role: 'ES' },
    { key: 'ysp', role: 'YSP' },
    { key: 'src', role: 'SRC' },
  ];

  const make12Seg = (
    personId: string,
    role: RoleType,
    startTime: '09:00' | '21:00',
    endTime: '21:00' | '09:00'
  ): AssignmentSegment => {
    const p = personMap.get(personId);
    const isSupport =
      p !== undefined &&
      ((role === 'SRC' && p.primaryPool !== 'SRC') ||
        (role !== 'SRC' && p.primaryPool === 'SRC'));
    return {
      personId,
      role,
      startTime,
      endTime,
      hours: 12,
      isSupport,
    };
  };

  const make24Seg = (personId: string, role: RoleType): AssignmentSegment => {
    const p = personMap.get(personId);
    const isSupport =
      p !== undefined &&
      ((role === 'SRC' && p.primaryPool !== 'SRC') ||
        (role !== 'SRC' && p.primaryPool === 'SRC'));
    return {
      personId,
      role,
      startTime: '09:00',
      endTime: '09:00',
      hours: 24,
      isSupport,
    };
  };

  const recomputeDayFlags = (day: DailyAssignment) => {
    day.splitModeES_YSP = day.es.length > 1 || day.ysp.length > 1 ? '12+12' : '24';
    day.splitModeSRC = day.src.length > 1 ? '12+12' : '24';
    day.usedSupportES_YSP = [...day.es, ...day.ysp].some((s) => s.isSupport);
    day.usedSupportSRC = day.src.some((s) => s.isSupport);
  };

  const hasUserSelectedSplitGroup = Boolean(
    preferredSplitPersonIds && preferredSplitPersonIds.length > 0
  );
  const strictUserSelectedSplitOnly = Boolean(
    preferredSplitPersonIds && preferredSplitPersonIds.length >= 2
  );

  // PHASE 1C: If there are already unforced 12+12 splits in workingAssignments (e.g. from minimum required hours)
  // and maxAllowedSplits > 0, try swapping a 12h non-priority person with a 24h overtimePriority / user-selected person
  if (maxAllowedSplits > 0) {
    for (let swapPass = 0; swapPass < 6; swapPass++) {
      let swapped = false;
      const summariesNow = computeMonthlySummaries(workingAssignments, data);
      const prioCandidates = summariesNow.filter((s) =>
        hasUserSelectedSplitGroup
          ? Boolean(preferredSplitPersonIds!.includes(s.personId) && s.overtime12Count === 0)
          : Boolean(s.wantsOvertime && s.overtimePriority && s.overtime12Count === 0)
      );
      if (prioCandidates.length === 0) break;

      swapSearch: for (let d1Idx = 0; d1Idx < workingAssignments.length; d1Idx++) {
        const day1 = workingAssignments[d1Idx];
        for (const { key: k1, role: r1 } of roles) {
          const segs1 = day1[k1];
          if (segs1.length !== 2 || segs1[0].hours !== 12 || segs1[1].hours !== 12) continue;

          for (let halfIdx = 0; halfIdx < 2; halfIdx++) {
            const halfSeg = segs1[halfIdx];
            const otherHalfSeg = segs1[1 - halfIdx];
            const holder = personMap.get(halfSeg.personId);
            if (!holder) continue;
            if (hasUserSelectedSplitGroup && preferredSplitPersonIds!.includes(holder.id)) continue;
            if (!hasUserSelectedSplitGroup && holder.wantsOvertime && holder.overtimePriority) continue;
            if (fixedSrcKeys.has(`${day1.date}|${holder.id}`)) continue;

            for (const prio of prioCandidates) {
              if (prio.personId === otherHalfSeg.personId) continue;

              // Option A: Direct replacement of the 12h half with `prio`
              {
                const cand = cloneAssignmentsDeep(workingAssignments);
                const new12 = make12Seg(prio.personId, r1, halfSeg.startTime as '09:00' | '21:00', halfSeg.endTime as '21:00' | '09:00');
                if (
                  balanceScope === 'WITHIN_POOL' &&
                  !hasUserSelectedSplitGroup &&
                  new12.isSupport &&
                  !halfSeg.isSupport
                ) {
                  // Do not introduce cross-pool support in WITHIN_POOL mode
                } else {
                  cand[d1Idx][k1][halfIdx] = new12;
                  recomputeDayFlags(cand[d1Idx]);
                  const check = checkStrictEligibility(new12, day1.date, cand, data, true, maxAllowedSplits);
                  if (check.eligible) {
                    workingAssignments = cand;
                    currentSummaries = computeMonthlySummaries(workingAssignments, data);
                    currentObj = evaluateOvertimeObjective(currentSummaries, workingAssignments, data, preferredSplitPersonIds);
                    fullTransfersCount++;
                    swapped = true;
                    break swapSearch;
                  }
                }
              }

              // Option B: `prio` takes the 12h half on day1, and `holder` takes a 24h shift of `prio` on day2
              for (let d2Idx = 0; d2Idx < workingAssignments.length; d2Idx++) {
                if (d2Idx === d1Idx) continue;
                const day2 = workingAssignments[d2Idx];
                for (const { key: k2, role: r2 } of roles) {
                  const segs2 = day2[k2];
                  if (segs2.length !== 1 || segs2[0].personId !== prio.personId || segs2[0].hours !== 24) {
                    continue;
                  }
                  if (fixedSrcKeys.has(`${day2.date}|${prio.personId}`)) continue;

                  const cand = cloneAssignmentsDeep(workingAssignments);
                  const new12 = make12Seg(prio.personId, r1, halfSeg.startTime as '09:00' | '21:00', halfSeg.endTime as '21:00' | '09:00');
                  const new24 = make24Seg(holder.id, r2);
                  if (
                    balanceScope === 'WITHIN_POOL' &&
                    !hasUserSelectedSplitGroup &&
                    ((new12.isSupport && !halfSeg.isSupport) || (new24.isSupport && !segs2[0].isSupport))
                  ) {
                    continue;
                  }
                  cand[d1Idx][k1][halfIdx] = new12;
                  cand[d2Idx][k2] = [new24];
                  recomputeDayFlags(cand[d1Idx]);
                  recomputeDayFlags(cand[d2Idx]);

                  const c1 = checkStrictEligibility(new12, day1.date, cand, data, true, maxAllowedSplits);
                  if (!c1.eligible) continue;
                  const c2 = checkStrictEligibility(new24, day2.date, cand, data, true, maxAllowedSplits);
                  if (!c2.eligible) continue;

                  workingAssignments = cand;
                  currentSummaries = computeMonthlySummaries(workingAssignments, data);
                  currentObj = evaluateOvertimeObjective(currentSummaries, workingAssignments, data, preferredSplitPersonIds);
                  fullTransfersCount++;
                  swapped = true;
                  break swapSearch;
                }
              }
            }
          }
        }
      }
      if (!swapped) break;
    }
  }

  // PHASE 2: If maxAllowedSplits > 0, apply 12+12 splits step-by-step.
  // Core rule for all 12+12 buttons (unless user explicitly selected custom split targets):
  // Always split a 24h shift from the HIGHEST-overtime feasible donor and give 12h to the
  // LOWEST-overtime eligible receiver (strictly donor.overtimeHours - recv.overtimeHours > 12).
  // If the highest-overtime donor has no valid split, automatically fall back to the next highest donor.
  for (let splitStep = 0; splitStep < maxAllowedSplits; splitStep++) {
    const effectiveSpread =
      balanceScope === 'WITHIN_POOL' ? currentObj.withinPoolRawMaxSpread : currentObj.spread;
    if (effectiveSpread <= 12 && !hasUserSelectedSplitGroup) {
      break;
    }

    let bestSplitCand: DailyAssignment[] | null = null;
    let bestSplitSummaries: PersonMonthlySummary[] | null = null;
    let bestSplitObj = currentObj;
    let bestSplitDetail: OvertimeSplitDetail | null = null;
    let bestSplitRank = -Infinity;

    const isUserPreferred = (pid: string) =>
      Boolean(preferredSplitPersonIds && preferredSplitPersonIds.includes(pid));

    // Highest-overtime donors FIRST; tie-break non-want-overtime donors first, then non-priority donors
    const donors = [...currentSummaries]
      .filter((s) => s.shift24Count > 0 && (s.overtimeHours > 0 || isUserPreferred(s.personId)))
      .sort((a, b) => {
        if (b.overtimeHours !== a.overtimeHours) {
          return b.overtimeHours - a.overtimeHours;
        }
        if (a.wantsOvertime !== b.wantsOvertime) {
          return a.wantsOvertime ? 1 : -1;
        }
        if (a.overtimePriority !== b.overtimePriority) {
          return a.overtimePriority ? 1 : -1;
        }
        return b.totalHours - a.totalHours;
      });

    // Lowest-overtime receivers FIRST; tie-break user-preferred / overtime-priority / lowest total hours
    const eligReceivers = [...currentSummaries]
      .filter((s) =>
        strictUserSelectedSplitOnly
          ? isUserPreferred(s.personId)
          : s.wantsOvertime || isUserPreferred(s.personId)
      )
      .sort((a, b) => {
        if (hasUserSelectedSplitGroup) {
          const aPref = isUserPreferred(a.personId) ? 1 : 0;
          const bPref = isUserPreferred(b.personId) ? 1 : 0;
          if (bPref !== aPref) return bPref - aPref;
        }
        if (a.overtimeHours !== b.overtimeHours) {
          return a.overtimeHours - b.overtimeHours;
        }
        if (a.overtimePriority !== b.overtimePriority) {
          return a.overtimePriority ? -1 : 1;
        }
        return a.totalHours - b.totalHours;
      });

    if (donors.length === 0 || eligReceivers.length === 0) break;

    const userPreferredReceivers = eligReceivers.filter((s) => isUserPreferred(s.personId));

    for (const donor of donors) {
      // Once we have already found a valid equalizing split from a strictly higher-overtime donor,
      // stop checking lower-overtime donors (strictly respect highest-donor-first order).
      if (
        !hasUserSelectedSplitGroup &&
        bestSplitDetail &&
        donor.overtimeHours <
          (currentSummaries.find((s) => s.personId === bestSplitDetail!.originalPersonId)
            ?.overtimeHours ?? Infinity)
      ) {
        break;
      }

      for (let dIdx = 0; dIdx < workingAssignments.length; dIdx++) {
        const day = workingAssignments[dIdx];
        for (const { key, role } of roles) {
          const segs = day[key];
          if (segs.length !== 1 || segs[0].personId !== donor.personId || segs[0].hours !== 24) {
            continue;
          }
          if (fixedSrcKeys.has(`${day.date}|${donor.personId}`)) {
            continue;
          }

          const candidatePairs: Array<[string, string]> = [];
          const addedPairKeys = new Set<string>();
          const pushPair = (p1: string, p2: string) => {
            if (p1 === p2) return;
            const k = `${p1}|${p2}`;
            if (!addedPairKeys.has(k)) {
              addedPairKeys.add(k);
              candidatePairs.push([p1, p2]);
            }
          };

          if (strictUserSelectedSplitOnly) {
            for (let i = 0; i < userPreferredReceivers.length; i++) {
              for (let j = 0; j < userPreferredReceivers.length; j++) {
                if (i === j) continue;
                pushPair(
                  userPreferredReceivers[i].personId,
                  userPreferredReceivers[j].personId
                );
              }
            }
          } else if (hasUserSelectedSplitGroup) {
            for (let i = 0; i < userPreferredReceivers.length; i++) {
              for (let j = 0; j < userPreferredReceivers.length; j++) {
                if (i === j) continue;
                pushPair(
                  userPreferredReceivers[i].personId,
                  userPreferredReceivers[j].personId
                );
              }
            }
            for (const pref of userPreferredReceivers) {
              if (donor.personId !== pref.personId && donor.overtimeHours - pref.overtimeHours > 12) {
                pushPair(donor.personId, pref.personId);
                pushPair(pref.personId, donor.personId);
              }
              for (const recv of eligReceivers) {
                if (recv.personId === pref.personId) continue;
                if (donor.overtimeHours - recv.overtimeHours > 12) {
                  pushPair(pref.personId, recv.personId);
                  pushPair(recv.personId, pref.personId);
                }
              }
            }
          } else {
            // Standard 12+12 equalization:
            // Split donor's 24h shift into donor (12h) + lower-overtime receiver (12h).
            // Try lowest-overtime receivers FIRST.
            for (const recv of eligReceivers) {
              if (recv.personId === donor.personId) continue;
              if (donor.overtimeHours - recv.overtimeHours <= 12) continue;
              pushPair(donor.personId, recv.personId);
              pushPair(recv.personId, donor.personId);
            }

            // Secondary fallback ONLY if donor itself cannot legally hold 12h on that day:
            // give donor's 24h as 12h + 12h to two strictly lower-overtime receivers.
            if (donor.overtimeHours >= 24) {
              const lowReceivers = eligReceivers.filter(
                (r) =>
                  r.personId !== donor.personId &&
                  donor.overtimeHours - r.overtimeHours >= 24
              );
              for (let i = 0; i < lowReceivers.length; i++) {
                for (let j = 0; j < lowReceivers.length; j++) {
                  if (i === j) continue;
                  pushPair(lowReceivers[i].personId, lowReceivers[j].personId);
                }
              }
            }
          }

          for (const [firstPid, secondPid] of candidatePairs) {
            const roleAttempts: Array<{
              targetKey: 'es' | 'ysp' | 'src';
              targetRole: RoleType;
              swapEsWithYspPersonId?: string;
            }> = [{ targetKey: key, targetRole: role }];

            if (
              key === 'es' &&
              day.ysp.length === 1 &&
              day.ysp[0].hours === 24 &&
              !fixedSrcKeys.has(`${day.date}|${day.ysp[0].personId}`)
            ) {
              const yspPerson = personMap.get(day.ysp[0].personId);
              if (yspPerson && canTitleBeES(yspPerson.title) && yspPerson.canES) {
                roleAttempts.push({
                  targetKey: 'ysp',
                  targetRole: 'YSP',
                  swapEsWithYspPersonId: yspPerson.id,
                });
              }
            }

            for (const attempt of roleAttempts) {
              const cand = cloneAssignmentsDeep(workingAssignments);
              if (attempt.swapEsWithYspPersonId) {
                cand[dIdx].es = [make24Seg(attempt.swapEsWithYspPersonId, 'ES')];
              }
              const seg1 = make12Seg(firstPid, attempt.targetRole, '09:00', '21:00');
              const seg2 = make12Seg(secondPid, attempt.targetRole, '21:00', '09:00');
              cand[dIdx][attempt.targetKey] = [seg1, seg2];
              recomputeDayFlags(cand[dIdx]);

              const check1 = checkStrictEligibility(
                seg1,
                day.date,
                cand,
                data,
                true,
                maxAllowedSplits
              );
              if (!check1.eligible) continue;
              const check2 = checkStrictEligibility(
                seg2,
                day.date,
                cand,
                data,
                true,
                maxAllowedSplits
              );
              if (!check2.eligible) continue;

              const nextSummaries = computeMonthlySummaries(cand, data);
              const nextObj = evaluateOvertimeObjective(
                nextSummaries,
                cand,
                data,
                preferredSplitPersonIds
              );

              const pairPrefCount =
                (isUserPreferred(firstPid) ? 1 : 0) +
                (isUserPreferred(secondPid) ? 1 : 0);

              if (nextObj.avoidViolations > currentObj.avoidViolations) continue;
              if (nextObj.wantSatisfiedCount < currentObj.wantSatisfiedCount) continue;
              if (
                balanceScope === 'WITHIN_POOL' &&
                !hasUserSelectedSplitGroup &&
                nextObj.totalSupportCount > currentObj.totalSupportCount
              ) {
                continue;
              }
              if (
                pairPrefCount < 2 &&
                nextObj.nonWantOvertimeHours > currentObj.nonWantOvertimeHours
              ) {
                continue;
              }

              // Compute receiver overtime BEFORE this split (the lower-overtime person gaining 12h)
              const recvPid =
                firstPid === donor.personId
                  ? secondPid
                  : secondPid === donor.personId
                  ? firstPid
                  : firstPid;
              const recvBefore =
                currentSummaries.find((s) => s.personId === recvPid)?.overtimeHours ?? 0;
              const otherRecvBefore =
                firstPid !== donor.personId && secondPid !== donor.personId
                  ? Math.max(
                      currentSummaries.find((s) => s.personId === firstPid)?.overtimeHours ?? 0,
                      currentSummaries.find((s) => s.personId === secondPid)?.overtimeHours ?? 0
                    )
                  : recvBefore;
              const keptByDonor = firstPid === donor.personId || secondPid === donor.personId;

              // Ensure the split genuinely reduces overtime variance/imbalance (even for 16h -> 0h where ΔsumSq = 96)
              const currVar =
                balanceScope === 'WITHIN_POOL' ? currentObj.withinPoolSumSq : currentObj.sumSqOvertime;
              const nextVar =
                balanceScope === 'WITHIN_POOL' ? nextObj.withinPoolSumSq : nextObj.sumSqOvertime;
              const currRawSpread =
                balanceScope === 'WITHIN_POOL' ? currentObj.withinPoolRawMaxSpread : currentObj.spread;
              const nextRawSpread =
                balanceScope === 'WITHIN_POOL' ? nextObj.withinPoolRawMaxSpread : nextObj.spread;
              const improvesBalance =
                nextObj.nonWantOvertimeHours < currentObj.nonWantOvertimeHours ||
                nextRawSpread < currRawSpread ||
                nextVar < currVar;

              if (pairPrefCount === 0 && !improvesBalance) {
                continue;
              }

              const addedEo = Math.max(0, nextObj.totalEveryOtherCount - currentObj.totalEveryOtherCount);
              const addedMinEo = Math.max(0, nextObj.minimizeTotal - currentObj.minimizeTotal);
              const donorNonWantBonus = !donor.wantsOvertime ? 1 : 0;
              const recvPrioBonus =
                (personMap.get(recvPid)?.wantsOvertime && personMap.get(recvPid)?.overtimePriority ? 1 : 0);

              const rankScore =
                pairPrefCount * 1_000_000_000_000 +
                // 1. Always cut from highest-overtime donor first
                donor.overtimeHours * 1_000_000_000 +
                // 2. If tied at max overtime, prefer cutting from a donor who doesn't want overtime
                donorNonWantBonus * 100_000_000 +
                // 3. Prefer splitting directly between donor & lowest receiver (donor keeps 12h)
                (keptByDonor ? 50_000_000 : 0) +
                // 4. Always give the 12h to the LOWEST-overtime eligible receiver first
                (1000 - Math.max(recvBefore, otherRecvBefore)) * 1_000_000 +
                // 5. Maximize variance & spread improvement
                (currRawSpread - nextRawSpread) * 200_000 +
                (currVar - nextVar) * 100 -
                // 6. Mild tie-breakers: protect günaşırı & respect overtimePriority / support tiers
                addedEo * 40_000 -
                addedMinEo * 20_000 -
                nextObj.supportTierPenalty * 500 +
                recvPrioBonus * 1_000;

              if (rankScore > bestSplitRank) {
                bestSplitRank = rankScore;
                bestSplitCand = cand;
                bestSplitSummaries = nextSummaries;
                bestSplitObj = nextObj;
                bestSplitDetail = {
                  date: day.date,
                  dayOfMonth: day.dayOfMonth,
                  role: attempt.targetRole,
                  originalPersonId: donor.personId,
                  originalPersonName: personMap.get(donor.personId)?.name || donor.personId,
                  firstHalfPersonId: firstPid,
                  firstHalfPersonName: personMap.get(firstPid)?.name || firstPid,
                  secondHalfPersonId: secondPid,
                  secondHalfPersonName: personMap.get(secondPid)?.name || secondPid,
                };
              }
            }
          }
        }
      }
    }

    if (!bestSplitCand || !bestSplitSummaries || !bestSplitDetail) {
      break;
    }

    workingAssignments = bestSplitCand;
    currentSummaries = bestSplitSummaries;
    currentObj = bestSplitObj;
    splitDetails.push(bestSplitDetail);

    if (!strictUserSelectedSplitOnly) {
      const postSplitNonSplit = runNonSplittingOvertimePass(
        workingAssignments,
        data,
        fixedSrcKeys,
        preferPriorityForSplits,
        preferredSplitPersonIds,
        allowCrossPoolEqualization,
        true
      );
      workingAssignments = postSplitNonSplit.assignments;
      currentSummaries = postSplitNonSplit.summaries;
      currentObj = postSplitNonSplit.objective;
      fullTransfersCount += postSplitNonSplit.transfersCount;
    }
  }

  const newSplitsAddedCount = splitDetails.length;

  // Ensure any support shifts land on prioritized support volunteers after splits as well
  workingAssignments = reassignSupportToPreferredPersonnel(
    workingAssignments,
    data,
    fixedSrcKeys,
    maxAllowedSplits
  );

  for (const day of workingAssignments) {
    for (const { key, role } of roles) {
      const segs = day[key];
      if (segs.length === 2 && segs[0].hours === 12 && segs[1].hours === 12) {
        if (
          strictUserSelectedSplitOnly &&
          (!preferredSplitPersonIds!.includes(segs[0].personId) ||
            !preferredSplitPersonIds!.includes(segs[1].personId))
        ) {
          continue;
        }
        const alreadyListed = splitDetails.some(
          (sd) => sd.date === day.date && sd.role === role
        );
        if (!alreadyListed) {
          splitDetails.push({
            date: day.date,
            dayOfMonth: day.dayOfMonth,
            role,
            originalPersonId: segs[0].personId,
            originalPersonName: personMap.get(segs[0].personId)?.name || segs[0].personId,
            firstHalfPersonId: segs[0].personId,
            firstHalfPersonName: personMap.get(segs[0].personId)?.name || segs[0].personId,
            secondHalfPersonId: segs[1].personId,
            secondHalfPersonName: personMap.get(segs[1].personId)?.name || segs[1].personId,
          });
        }
      } else if (segs.length === 2) {
        const existingSd = splitDetails.find(
          (sd) => sd.date === day.date && sd.role === role
        );
        if (existingSd) {
          existingSd.firstHalfPersonId = segs[0].personId;
          existingSd.firstHalfPersonName =
            personMap.get(segs[0].personId)?.name || segs[0].personId;
          existingSd.secondHalfPersonId = segs[1].personId;
          existingSd.secondHalfPersonName =
            personMap.get(segs[1].personId)?.name || segs[1].personId;
        }
      }
    }
  }

  const split12Count = splitDetails.length;

  // EN SON: Re-balance E.S. and YSP titles across the finalized schedule without changing who works on which day
  workingAssignments = assignAndBalanceEsYspRolesLast(workingAssignments, data);

  // Final strict validation gate with automatic rollback guarantee
  const finalIssues = runFinalValidator(workingAssignments, data, maxAllowedSplits);
  if (finalIssues.length > 0 || newSplitsAddedCount > maxAllowedSplits) {
    return {
      scheduleResult: {
        ...scheduleResult,
        assignments: originalClone,
      },
      maxAllowedSplits,
      applied: false,
      rolledBack: true,
      strictViolationsCount: 0,
      isValid: true,
      split12Count: 0,
      splitDetails: [],
      fullTransfersCount: 0,
      unsplit24BlocksCount: scheduleResult.summaries.reduce((a, s) => a + s.overtime24Count, 0),
      isPerfectlyEqual: false,
      inequalityReason:
        'Kural ihlali riski tespit edildiği için değişiklikler geri alındı; önceki geçerli liste korundu.',
      statusMessage:
        'Kural ihlali riski tespit edildiği için değişiklikler geri alındı; önceki geçerli liste korundu.',
      detailedMessage:
        'Hiçbir zorunlu kuralın bozulmaması için otomatik geri alma (rollback) mekanizması devreye girdi.',
    };
  }

  const finalSummaries = computeMonthlySummaries(workingAssignments, data);
  const finalObj = evaluateOvertimeObjective(finalSummaries, workingAssignments, data, preferredSplitPersonIds);
  const unsplit24BlocksCount = finalSummaries.reduce((acc, s) => acc + s.overtime24Count, 0);
  const totalSplitDays = workingAssignments.filter(
    (d) => d.es.length > 1 || d.ysp.length > 1 || d.src.length > 1
  ).length;
  const totalSupportShifts = workingAssignments.reduce(
    (acc, d) => acc + [...d.es, ...d.ysp, ...d.src].filter((s) => s.isSupport).length,
    0
  );

  const isPerfectlyEqual =
    balanceScope === 'WITHIN_POOL'
      ? finalObj.withinPoolRawMaxSpread === 0 && finalObj.nonWantOvertimeHours === 0
      : finalObj.spread === 0 && finalObj.nonWantOvertimeHours === 0;
  let inequalityReason: string | undefined;

  const scopeLabel =
    balanceScope === 'ALL_STATION'
      ? 'Tüm Listede Eşit Dağıt'
      : 'Sürücü ve Sağlıkçılar Kendi Aralarında Eşit';

  if (!isPerfectlyEqual) {
    const totalOvertimeHours = finalSummaries.reduce((acc, s) => acc + s.overtimeHours, 0);
    const eligibleCount = finalSummaries.filter((s) => s.wantsOvertime).length || finalSummaries.length;
    const exactPerPerson = (totalOvertimeHours / eligibleCount).toFixed(1);

    if (maxAllowedSplits === 0) {
      inequalityReason = `[${scopeLabel}] Nöbet bütünlüğü korunduğu için (0 bölme sınırı) 24 saatlik nöbet blokları ikiye bölünmedi. Toplam ${totalOvertimeHours} saat fazla mesai ${eligibleCount} uygun personele tam 24 saatin katları olarak bölünemediğinden (kişi başı ortalama ${exactPerPerson} saat) ve dinlenme/izin/eğitim/görev yetkisi kısıtları korunduğundan fazla mesai aralığı en yakın ${finalObj.minOvertime}s – ${finalObj.maxOvertime}s seviyesinde dengelendi.`;
    } else {
      inequalityReason = `[${scopeLabel}] Seçilen maksimum ${maxAllowedSplits}× (12+12) bölme sınırı (kullanılan: ${split12Count}/${maxAllowedSplits}) ve zorunlu nöbet/dinlenme/görev yetkisi/izin kuralları dahilinde en dengeli dağılım sağlandı (${finalObj.minOvertime}s – ${finalObj.maxOvertime}s).`;
    }
  }

  const modeLabel =
    maxAllowedSplits === 0
      ? 'Eşit Dağıt — Bölmeden'
      : maxAllowedSplits === 1
      ? 'Eşit Dağıt — 1× 12+12'
      : maxAllowedSplits === 2
      ? 'Eşit Dağıt — 2× 12+12'
      : maxAllowedSplits === 3
      ? 'Eşit Dağıt — 3× 12+12'
      : 'Eşit Dağıt — 4× 12+12';

  const updatedResult: ScheduleResult = {
    ...scheduleResult,
    assignments: workingAssignments,
    summaries: finalSummaries,
    validationIssues: [],
    optimizationMetrics: {
      ...scheduleResult.optimizationMetrics,
      totalSupportShifts,
      totalSplitDays,
    },
    executionLog: [
      ...scheduleResult.executionLog,
      `FAZLA MESAİ DAĞITIMI (${modeLabel} · ${scopeLabel}): ${split12Count}/${maxAllowedSplits} adet 12+12 bölme, ${fullTransfersCount} adet tam vardiya aktarımı, ${totalSupportShifts} destek nöbeti. Zorunlu kural ihlali: 0.`,
    ],
  };

  updatedResult.suggestions = generateScheduleSuggestions(updatedResult, data);

  const applied = split12Count > 0 || fullTransfersCount > 0;
  let statusMessage = '';
  let detailedMessage = '';

  const preferredNotes =
    preferredSplitPersonIds && preferredSplitPersonIds.length > 0
      ? maxAllowedSplits === 0
        ? ` (${preferredSplitPersonIds.length} seçili personele öncelik verildi)`
        : ` (Seçilen ${preferredSplitPersonIds.length} personele öncelik verildi)`
      : '';

  if (isPerfectlyEqual) {
    statusMessage = `${modeLabel} (${scopeLabel}): Fazla mesailer tam eşit olarak dağıtıldı.${preferredNotes}`;
    detailedMessage = `Toplam ${split12Count} adet 12+12 bölme (izin verilen maks: ${maxAllowedSplits}), ${fullTransfersCount} tam vardiya aktarımı ve ${totalSupportShifts} destek nöbeti kullanıldı.`;
  } else if (applied) {
    statusMessage = `${modeLabel} (${scopeLabel}): Fazla mesailer mümkün olan en dengeli seviyeye (${finalObj.minOvertime}s – ${finalObj.maxOvertime}s) getirildi (${split12Count}/${maxAllowedSplits} bölme, ${fullTransfersCount} tam aktarım).${preferredNotes}`;
    detailedMessage = inequalityReason || '';
  } else {
    statusMessage = `${modeLabel} (${scopeLabel}): Mevcut liste seçilen sınır (${maxAllowedSplits} bölme) ve zorunlu kurallar dahilinde zaten en dengeli dağılımdadır (${finalObj.minOvertime}s – ${finalObj.maxOvertime}s).`;
    detailedMessage = inequalityReason || 'Ek bir vardiya aktarımı veya 12+12 bölme toplam dengeyi daha fazla iyileştirmemektedir.';
  }

  return {
    scheduleResult: updatedResult,
    maxAllowedSplits,
    applied,
    rolledBack: false,
    strictViolationsCount: 0,
    isValid: true,
    split12Count,
    splitDetails,
    fullTransfersCount,
    unsplit24BlocksCount,
    isPerfectlyEqual,
    inequalityReason,
    statusMessage,
    detailedMessage,
  };
}

/**
 * Generates specific, data-driven optimization suggestions and counterfactual analyses
 * (e.g., "Hüseyin Öndüç'ün ayın 3'ündeki boşluk isteği olmazsa nöbetler bölünmeden dağıtılabilirdi")
 * for the bottom of the Schedule Result page.
 */
export function generateScheduleSuggestions(
  result: ScheduleResult,
  data: StationWorkspaceData
): ScheduleSuggestion[] {
  const suggestions: ScheduleSuggestion[] = [];
  const { year, month } = data.settings;
  const daysInMonth = getDaysInMonth(year, month);
  const personMap = new Map<string, Person>(data.personnel.map((p) => [p.id, p]));
  const summaryMap = new Map<string, PersonMonthlySummary>(
    result.summaries.map((s) => [s.personId, s])
  );

  // If schedule generation failed, provide targeted bottleneck suggestions from preferences/constraints
  if (!result.success || result.assignments.length === 0) {
    const dontWants = data.preferences.filter((pr) => pr.type === 'DONT_WANT');
    for (const dw of dontWants) {
      const dIdx = getDayIndexRelative(dw.date, year, month);
      if (dIdx < 1 || dIdx > daysInMonth) continue;
      const p = personMap.get(dw.personId);
      if (!p) continue;
      suggestions.push({
        id: `fail-dw-${dw.personId}-${dw.date}`,
        category: 'REQUEST_IMPACT',
        severity: 'ACTIONABLE',
        title: `${p.name} — Ayın ${dIdx}'ündeki Boşluk İsteği Esnetilebilir`,
        message: `${p.name}'in ayın ${dIdx}'ündeki (${formatDateTR(dw.date)}) boşluk isteği olmazsa nöbetler kesintisiz ve bölünmeden dağıtılabilirdi. Bu tarihteki boşluk isteğini kaldırmayı deneyebilirsiniz.`,
        personId: p.id,
        personName: p.name,
        date: dw.date,
      });
    }
    return suggestions;
  }

  const assignments = result.assignments;
  const splitDays = assignments.filter((d) => {
    const isIntentionalWorkerDay =
      Boolean(data.settings.workerDriverEnabled) &&
      d.src.some((s) => isWorkerDriverId(s.personId));
    const hasUnexpectedEsSplit =
      d.es.length > 1 && !d.es.some((s) => isDriver24hCompletionSegment(s, d, data));
    const hasUnexpectedYspSplit =
      d.ysp.length > 1 && !d.ysp.some((s) => isDriver24hCompletionSegment(s, d, data));
    const hasUnexpectedSrcSplit = d.src.length > 1 && !isIntentionalWorkerDay;
    return hasUnexpectedEsSplit || hasUnexpectedYspSplit || hasUnexpectedSrcSplit;
  });

  // Helper: checks if `person` could work a 24h shift on `dayIdx` in `role` if their `DONT_WANT` on `dayIdx` were removed
  const couldPersonWork24WithoutDontWant = (
    person: Person,
    dayIdx: number,
    role: RoleType
  ): boolean => {
    const day = assignments[dayIdx - 1];
    if (!day) return false;
    const dataWithoutDw: StationWorkspaceData = {
      ...data,
      preferences: data.preferences.filter(
        (pr) => !(pr.personId === person.id && pr.date === day.date && pr.type === 'DONT_WANT')
      ),
    };
    const cand = cloneAssignmentsDeep(assignments);
    const seg: AssignmentSegment = {
      personId: person.id,
      role,
      startTime: '09:00',
      endTime: '09:00',
      hours: 24,
      isSupport:
        (role === 'SRC' && person.primaryPool !== 'SRC') ||
        (role !== 'SRC' && person.primaryPool === 'SRC'),
    };
    if (role === 'ES') cand[dayIdx - 1].es = [seg];
    else if (role === 'YSP') cand[dayIdx - 1].ysp = [seg];
    else cand[dayIdx - 1].src = [seg];

    return checkStrictEligibility(seg, day.date, cand, dataWithoutDw).eligible;
  };

  // 1. Analyze Split Shifts & `DONT_WANT` ("Boşluk İsteği") Counterfactuals
  const reportedDwKeys = new Set<string>();

  for (const sDay of splitDays) {
    const splitRoles: Array<{ key: 'es' | 'ysp' | 'src'; role: RoleType; label: string }> = [];
    if (sDay.es.length > 1) splitRoles.push({ key: 'es', role: 'ES', label: 'Ekip Sorumlusu (E.S.)' });
    if (sDay.ysp.length > 1) splitRoles.push({ key: 'ysp', role: 'YSP', label: 'Yardımcı Sağlık Personeli (YSP)' });
    if (sDay.src.length > 1) splitRoles.push({ key: 'src', role: 'SRC', label: 'Sürücü (SRC)' });

    for (const sr of splitRoles) {
      // Check if any person had a DONT_WANT on this split day or within +/- 2 days
      const nearbyDontWants = data.preferences.filter((pr) => {
        if (pr.type !== 'DONT_WANT') return false;
        const dIdx = getDayIndexRelative(pr.date, year, month);
        return Math.abs(dIdx - sDay.dayOfMonth) <= 2;
      });

      for (const dw of nearbyDontWants) {
        const p = personMap.get(dw.personId);
        if (!p) continue;
        const dwDayIdx = getDayIndexRelative(dw.date, year, month);
        const dwKey = `${p.id}|${dw.date}`;
        if (reportedDwKeys.has(dwKey)) continue;

        if (
          (sr.role === 'ES' && p.canES && canTitleBeES(p.title)) ||
          (sr.role === 'YSP' && p.canYSP) ||
          (sr.role === 'SRC' && p.canSRC)
        ) {
          reportedDwKeys.add(dwKey);
          suggestions.push({
            id: `split-dw-${p.id}-${dw.date}`,
            category: 'SPLIT_PREVENTION',
            severity: 'ACTIONABLE',
            title: `Nöbet Bölünmesini Önleme Önerisi (${formatDateTR(sDay.date)})`,
            message: `${p.name}'in ayın ${dwDayIdx}'ündeki (${formatDateTR(dw.date)}) boşluk isteği olmazsa nöbetler bölünmeden 24 saatlik tam bloklar halinde dağıtılabilirdi.`,
            personId: p.id,
            personName: p.name,
            date: dw.date,
          });
        }
      }
    }
  }

  // 2. Analyze All `DONT_WANT` ("Boşluk İsteği") Requests Across the Month for Bottlenecks, Günaşırı, Overtime & Split Impact
  const allDontWants = data.preferences.filter((pr) => pr.type === 'DONT_WANT');
  for (const dw of allDontWants) {
    const dwKey = `${dw.personId}|${dw.date}`;
    if (reportedDwKeys.has(dwKey)) continue;

    const dIdx = getDayIndexRelative(dw.date, year, month);
    if (dIdx < 1 || dIdx > daysInMonth) continue;
    const p = personMap.get(dw.personId);
    if (!p) continue;
    const day = assignments[dIdx - 1];
    if (!day) continue;

    const allDaySegs = [...day.es, ...day.ysp, ...day.src];
    const rolesToCheck: RoleType[] =
      p.primaryPool === 'SRC'
        ? ['SRC']
        : canTitleBeES(p.title) && p.canES
        ? ['ES', 'YSP']
        : ['YSP'];

    const eligibleRoles = rolesToCheck.filter((r) => couldPersonWork24WithoutDontWant(p, dIdx, r));
    if (eligibleRoles.length === 0) continue;

    // Check what happened on `day` because `p` requested DONT_WANT:
    // Case A: Did a driver support shift happen on `day`?
    const supportSegOnDay = allDaySegs.find((s) => s.isSupport);
    if (supportSegOnDay) {
      const supPerson = personMap.get(supportSegOnDay.personId);
      reportedDwKeys.add(dwKey);
      suggestions.push({
        id: `sup-dw-${p.id}-${dw.date}`,
        category: 'DRIVER_SUPPORT',
        severity: 'ACTIONABLE',
        title: `Sürücü Desteğini Önleme Önerisi (Ayın ${dIdx}'ü)`,
        message: `${p.name}'in ayın ${dIdx}'ündeki (${formatDateTR(dw.date)}) boşluk isteği olmazsa ${supPerson?.name || 'sürücü'} personelinden havuz dışı destek alınmadan nöbet dağıtılabilirdi.`,
        personId: p.id,
        personName: p.name,
        date: dw.date,
      });
      continue;
    }

    // Case B: Did the schedule have any split days or overtime spread where `p` could have taken `day`?
    const pSum = summaryMap.get(p.id);
    const workedSummaries = allDaySegs
      .map((s) => summaryMap.get(s.personId))
      .filter((s): s is PersonMonthlySummary => Boolean(s));

    const colleagueWithLeaveOrHighOt = workedSummaries.find(
      (ws) =>
        ws.personId !== p.id &&
        ((ws.leaveDeductedHours ?? 0) > 0 ||
          (!ws.wantsOvertime && ws.overtimeHours > 0) ||
          (pSum && ws.overtimeHours >= pSum.overtimeHours + 24) ||
          ws.everyOtherCount >= 2)
    );

    if (splitDays.length > 0) {
      reportedDwKeys.add(dwKey);
      suggestions.push({
        id: `split-rel-${p.id}-${dw.date}`,
        category: 'SPLIT_PREVENTION',
        severity: 'ACTIONABLE',
        title: `Bölünmesiz Dağıtım Önerisi (${p.name} — Ayın ${dIdx}'ü)`,
        message: `${p.name}'in ayın ${dIdx}'ündeki (${formatDateTR(dw.date)}) boşluk isteği olmazsa nöbetler bölünmeden ve vardiya saatleri daha homojen şekilde dağıtılabilirdi.`,
        personId: p.id,
        personName: p.name,
        date: dw.date,
      });
    } else if (colleagueWithLeaveOrHighOt) {
      reportedDwKeys.add(dwKey);
      const reasonDetail =
        (colleagueWithLeaveOrHighOt.leaveDeductedHours ?? 0) > 0
          ? `yıllık izin kullanan ${colleagueWithLeaveOrHighOt.personName} personeline daha az fazla mesai yazılarak`
          : colleagueWithLeaveOrHighOt.everyOtherCount >= 2
          ? `${colleagueWithLeaveOrHighOt.personName} personelinin günaşırı sayısı azaltılarak`
          : `${colleagueWithLeaveOrHighOt.personName} personelinin fazla mesai yükü azaltılarak`;
      suggestions.push({
        id: `bal-dw-${p.id}-${dw.date}`,
        category: 'REQUEST_IMPACT',
        severity: 'OPTIMIZATION',
        title: `Özel İstek Etkisi (${p.name} — Ayın ${dIdx}'ü)`,
        message: `${p.name}'in ayın ${dIdx}'ündeki (${formatDateTR(dw.date)}) boşluk isteği olmazsa, ${reasonDetail} nöbetler bölünmeden daha dengeli dağıtılabilirdi.`,
        personId: p.id,
        personName: p.name,
        date: dw.date,
      });
    }
  }

  // 3. Check if 24-hour shifts cannot be equalized without splitting (and which DONT_WANT or WANT blocks a 24h swap)
  const otWanters = result.summaries.filter((s) => s.wantsOvertime);
  if (otWanters.length > 1) {
    const maxOt = Math.max(...otWanters.map((s) => s.overtimeHours));
    const minOt = Math.min(...otWanters.map((s) => s.overtimeHours));
    if (maxOt - minOt >= 12 && splitDays.length === 0 && allDontWants.length > 0) {
      const unmentionedDw = allDontWants.find(
        (dw) => !reportedDwKeys.has(`${dw.personId}|${dw.date}`)
      );
      if (unmentionedDw) {
        const dIdx = getDayIndexRelative(unmentionedDw.date, year, month);
        const p = personMap.get(unmentionedDw.personId);
        if (p && dIdx >= 1 && dIdx <= daysInMonth) {
          reportedDwKeys.add(`${p.id}|${unmentionedDw.date}`);
          suggestions.push({
            id: `ot-dw-${p.id}-${unmentionedDw.date}`,
            category: 'REQUEST_IMPACT',
            severity: 'OPTIMIZATION',
            title: `Fazla Mesai ve Bölünmesiz Dağıtım Esnekliği (${p.name})`,
            message: `${p.name}'in ayın ${dIdx}'ündeki (${formatDateTR(unmentionedDw.date)}) boşluk isteği olmazsa nöbetler 12+12 bölünmeye gerek kalmadan daha yakın saatlerle dağıtılabilirdi.`,
            personId: p.id,
            personName: p.name,
            date: unmentionedDw.date,
          });
        }
      }
    }
  }

  // 4. Driver Support Status (`DRIVER_SUPPORT`)
  const supportDays = assignments.filter((d) =>
    [...d.es, ...d.ysp, ...d.src].some((s) => s.isSupport)
  );
  if (supportDays.length === 0) {
    suggestions.push({
      id: 'driver-support-zero',
      category: 'DRIVER_SUPPORT',
      severity: 'INFO',
      title: 'Sürücülerden Destek Alınmadı (%100 Havuz Korundu)',
      message:
        'Mecbur kalınmadıkça sürücülerden destek alınmaması kuralı tam olarak sağlandı. E.S. ve YSP nöbetlerinin tamamı kendi havuzundaki personellerle dolduruldu (0 sürücü desteği).',
    });
  } else {
    const supDatesStr = supportDays.map((d) => `Ayın ${d.dayOfMonth}'ü`).join(', ');
    suggestions.push({
      id: 'driver-support-used',
      category: 'DRIVER_SUPPORT',
      severity: 'ACTIONABLE',
      title: `Zorunlu Havuz Dışı Destek Kullanıldı (${supportDays.length} Gün)`,
      message: `${supDatesStr} tarihlerinde E.S./YSP havuzundaki izin, eğitim ve dinlenme kısıtları nedeniyle sürücü desteği kullanıldı. İlgili günlerdeki boşluk istekleri kaldırılırsa sürücü desteği sıfırlanabilir.`,
    });
  }

  // 5. Overtime Priority & Annual Leave Overtime Reduction Summary (`OVERTIME_BALANCE` & `LEAVE_OPTIMIZATION`)
  const prioritySummaries = result.summaries.filter((s) => s.wantsOvertime && s.overtimePriority);
  const normalNoLeaveSummaries = result.summaries.filter(
    (s) => s.wantsOvertime && !s.overtimePriority && (s.leaveDeductedHours ?? 0) === 0
  );
  const leaveOtSummaries = result.summaries.filter(
    (s) => s.wantsOvertime && !s.overtimePriority && (s.leaveDeductedHours ?? 0) > 0
  );

  if (prioritySummaries.length > 0) {
    const prioNames = prioritySummaries
      .map((s) => `${s.personName} (+${s.overtimeHours}s FM)`)
      .join(', ');
    const avgPrioOt =
      prioritySummaries.reduce((a, b) => a + b.overtimeHours, 0) / prioritySummaries.length;
    const avgNormOt =
      normalNoLeaveSummaries.length > 0
        ? normalNoLeaveSummaries.reduce((a, b) => a + b.overtimeHours, 0) /
          normalNoLeaveSummaries.length
        : 0;

    suggestions.push({
      id: 'overtime-priority-summary',
      category: 'OVERTIME_BALANCE',
      severity: avgPrioOt >= avgNormOt ? 'INFO' : 'OPTIMIZATION',
      title: 'Fazla Mesai Önceliklendirmesi Analizi',
      message:
        avgPrioOt >= avgNormOt
          ? `Fazla mesai önceliği seçilen personellere (${prioNames}) normal personellere kıyasla (ortalama +${Math.round(avgPrioOt)}s vs +${Math.round(avgNormOt)}s) bir kademe daha fazla mesai yönlendirildi.`
          : `Fazla mesai önceliği seçilen personeller (${prioNames}) izin/dinlenme ve 9 gün boşluk kısıtları nedeniyle ortalama +${Math.round(avgPrioOt)}s fazla mesai alabildi. Üstteki "Fazla Mesaileri Eşit Dağıt" aracından öncelikli personelleri seçerek ek dengeleme yapabilirsiniz.`,
    });
  }

  if (leaveOtSummaries.length > 0 && normalNoLeaveSummaries.length > 0) {
    const avgLeaveOt =
      leaveOtSummaries.reduce((a, b) => a + b.overtimeHours, 0) / leaveOtSummaries.length;
    const avgNoLeaveOt =
      normalNoLeaveSummaries.reduce((a, b) => a + b.overtimeHours, 0) /
      normalNoLeaveSummaries.length;
    const leaveNames = leaveOtSummaries
      .map((s) => `${s.personName} (+${s.overtimeHours}s FM)`)
      .join(', ');

    suggestions.push({
      id: 'annual-leave-ot-summary',
      category: 'LEAVE_OPTIMIZATION',
      severity: 'INFO',
      title: 'Yıllık İzin Kullanan Personel Fazla Mesai Dengesi',
      message: `Bu ay yıllık izin kullanan personellere (${leaveNames}) izin kullanmayan personellere göre (ortalama +${Math.round(avgLeaveOt)}s vs +${Math.round(avgNoLeaveOt)}s) daha az fazla mesai yazılması önceliklendirildi.`,
    });
  }

  // 5B. Target Overtime Hours (`targetOvertimeHours`) Analysis
  const targetOtSummaries = result.summaries.filter(
    (s) =>
      typeof s.targetOvertimeHours === 'number' &&
      !isNaN(s.targetOvertimeHours) &&
      s.targetOvertimeHours >= 0
  );
  if (targetOtSummaries.length > 0) {
    const details = targetOtSummaries
      .map((s) => {
        const target = s.targetOvertimeHours as number;
        const diff = s.overtimeHours - target;
        const diffStr =
          diff === 0 ? 'Tam Hedef' : diff > 0 ? `+${diff}s fark` : `${diff}s fark`;
        return `${s.personName} (Hedef: +${target}s / Gerçekleşen: +${s.overtimeHours}s — ${diffStr})`;
      })
      .join(' · ');

    const maxAbsDiff = Math.max(
      ...targetOtSummaries.map((s) => Math.abs(s.overtimeHours - (s.targetOvertimeHours as number)))
    );

    suggestions.push({
      id: 'target-overtime-analysis',
      category: 'OVERTIME_BALANCE',
      severity: maxAbsDiff <= 8 ? 'INFO' : 'OPTIMIZATION',
      title: 'Personel Hedef Fazla Mesai Uyum Analizi',
      message:
        maxAbsDiff <= 8
          ? `Hedef fazla mesai girilen tüm personellerde hedefe en yakın dağılım sağlandı: ${details}.`
          : `Hedef fazla mesai durumu: ${details}. 24 saatlik tam nöbet blokları ve dinlenme kuralları nedeniyle kalan farkı daha da kapatmak isterseniz üstteki "Fazla Mesaileri Eşit Dağıt" bölümünden 1× veya 2× 12+12 bölme seçeneğini kullanabilirsiniz.`,
    });
  }

  // 6. Long Trainings (>9 Days) & Pre-Training Rest Info (`TRAINING_INFO`)
  for (const p of data.personnel) {
    const pTrainings = data.trainings.filter((t) => t.personId === p.id);
    if (pTrainings.length === 0) continue;
    let trainingDaysCount = 0;
    const preTrainDays: number[] = [];
    for (let d = 1; d <= daysInMonth; d++) {
      const dStr = makeDateStr(year, month, d);
      if (isPersonInTraining(p.id, dStr, data)) trainingDaysCount++;
      if (isDayBeforeTrainingStart(p.id, dStr, data)) preTrainDays.push(d);
    }
    if (trainingDaysCount > 0) {
      const pSum = summaryMap.get(p.id);
      const preStr =
        preTrainDays.length > 0
          ? `Eğitim başlangıcından önceki gün (${preTrainDays.map((d) => `Ayın ${d}'ü`).join(', ')}) 00:00'dan sonra gece nöbeti yazılmadı (gündüz 12/8 saatlik nöbet serbest).`
          : '';
      suggestions.push({
        id: `training-info-${p.id}`,
        category: 'TRAINING_INFO',
        severity: 'INFO',
        title: `${p.name} — Eğitim Dönemi (${trainingDaysCount} Gün) ve Nöbet Planlaması`,
        message: `${p.name} bu ay ${trainingDaysCount} gün eğitimde olduğu için eğitim süresince nöbet listesinde yer almadı${trainingDaysCount > 9 ? ' (9 günden uzun eğitim kuralı aktif; kalan nöbetleri sonraki aya devreder)' : ''}. ${preStr} İstasyon içi çalışma süresi ${pSum?.totalHours ?? 0} saat (${pSum?.shiftCount ?? 0} nöbet) olarak planlandı.`,
        personId: p.id,
        personName: p.name,
      });
    }
  }

  return suggestions;
}

/**
 * Central Function 9: distributeShifts
 * Alias for `generateMonthlySchedule` to provide the centralized shift distribution entry point.
 */
export const distributeShifts = generateMonthlySchedule;

/**
 * Distributes Saturday and Sunday shifts as evenly as possible among eligible personnel
 * within each pool (ES/YSP and SRC) using rule-compliant same-duration Weekend <-> Weekday swaps.
 * Preserves every person's exact total monthly hours and overtime, fixed assignments, satisfied WANT
 * requests, worker-driver rules, and creates zero new rule violations.
 */
export function balanceScheduleWeekends(
  baseResult: ScheduleResult,
  data: StationWorkspaceData
): WeekendBalanceResult {
  const { year, month } = data.settings;
  const cloneAssignments = (list: DailyAssignment[]): DailyAssignment[] =>
    list.map((d) => ({
      ...d,
      es: d.es.map((s) => ({ ...s })),
      ysp: d.ysp.map((s) => ({ ...s })),
      src: d.src.map((s) => ({ ...s })),
    }));

  const isWeekendDate = (dateStr: string): boolean => {
    const { year: y, month: m, day: d } = parseDateStr(dateStr);
    const dow = new Date(y, m - 1, d, 12, 0, 0).getDay();
    return dow === 0 || dow === 6;
  };

  const getDow = (dateStr: string): number => {
    const { year: y, month: m, day: d } = parseDateStr(dateStr);
    return new Date(y, m - 1, d, 12, 0, 0).getDay();
  };

  const roleToKey = (role: RoleType): 'es' | 'ysp' | 'src' =>
    role === 'ES' ? 'es' : role === 'YSP' ? 'ysp' : 'src';

  const personMap = new Map<string, Person>(data.personnel.map((p) => [p.id, p]));

  const isPersonEligibleForRole = (p: Person, role: RoleType): boolean => {
    if (role === 'ES') return canTitleBeES(p.title) && p.canES;
    if (role === 'YSP') return p.canYSP;
    return p.canSRC;
  };

  const isLockedUserShift = (dateStr: string, seg: AssignmentSegment): boolean => {
    if (isWorkerDriverId(seg.personId)) return true;
    if (seg.role === 'SRC') {
      if (data.fixedSRC.some((f) => f.personId === seg.personId && f.date === dateStr)) {
        return true;
      }
    } else if (
      data.workModels.some(
        (wm) => wm.personId === seg.personId && wm.date === dateStr && wm.role === seg.role
      )
    ) {
      return true;
    }
    if (
      data.preferences.some(
        (pref) =>
          pref.personId === seg.personId &&
          pref.date === dateStr &&
          pref.type === 'WANT'
      )
    ) {
      return true;
    }
    return false;
  };

  const computeWeekendMetrics = (sched: DailyAssignment[]) => {
    const hoursMap = new Map<string, number>();
    const satMap = new Map<string, number>();
    const sunMap = new Map<string, number>();
    const daySetMap = new Map<string, Set<string>>();
    for (const p of data.personnel) {
      hoursMap.set(p.id, 0);
      satMap.set(p.id, 0);
      sunMap.set(p.id, 0);
      daySetMap.set(p.id, new Set<string>());
    }
    for (const day of sched) {
      const dow = getDow(day.date);
      if (dow !== 0 && dow !== 6) continue;
      for (const seg of [...day.es, ...day.ysp, ...day.src]) {
        if (isWorkerDriverId(seg.personId) || !hoursMap.has(seg.personId)) continue;
        hoursMap.set(seg.personId, (hoursMap.get(seg.personId) || 0) + seg.hours);
        const dSet = daySetMap.get(seg.personId)!;
        if (!dSet.has(day.date)) {
          dSet.add(day.date);
          if (dow === 6) satMap.set(seg.personId, (satMap.get(seg.personId) || 0) + 1);
          else sunMap.set(seg.personId, (sunMap.get(seg.personId) || 0) + 1);
        }
      }
    }
    return { hoursMap, satMap, sunMap, daySetMap };
  };

  const getPoolVariance = (
    poolIds: string[],
    hoursMap: Map<string, number>
  ): { sumSq: number; spread: number } => {
    if (poolIds.length <= 1) return { sumSq: 0, spread: 0 };
    const vals = poolIds.map((id) => hoursMap.get(id) || 0);
    const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
    const sumSq = vals.reduce((acc, v) => acc + (v - mean) * (v - mean), 0);
    const spread = Math.max(...vals) - Math.min(...vals);
    return { sumSq, spread };
  };

  const countExistingExtraSplits = (sched: DailyAssignment[]): number => {
    let splits = 0;
    for (const day of sched) {
      if (day.es.length > 1) splits++;
      if (day.ysp.length > 1) splits++;
      const nonWorkerSrc = day.src.filter((s) => !isWorkerDriverId(s.personId));
      if (nonWorkerSrc.length > 1) splits++;
    }
    return splits;
  };

  const working = cloneAssignments(baseResult.assignments);
  const allowedExtraSplits = countExistingExtraSplits(working);

  const countIssues = (sched: DailyAssignment[]) => {
    const issues = runFinalValidator(sched, data, allowedExtraSplits);
    let errors = 0;
    let avoidIssues = 0;
    let minimizeIssues = 0;
    let conflictIssues = 0;
    for (const iss of issues) {
      if (iss.severity === 'ERROR') errors++;
      if (iss.ruleId.includes('AVOID_EVERY_OTHER')) avoidIssues++;
      if (iss.ruleId.includes('MINIMIZE_EVERY_OTHER')) minimizeIssues++;
      if (iss.ruleId.includes('CONFLICT_PAIR')) conflictIssues++;
    }
    return { errors, avoidIssues, minimizeIssues, conflictIssues, issues };
  };

  const beforeMetrics = computeWeekendMetrics(working);
  const baseCounts = countIssues(working);

  const healthIds = data.personnel.filter((p) => p.primaryPool === 'ES_YSP').map((p) => p.id);
  const srcIds = data.personnel.filter((p) => p.primaryPool === 'SRC').map((p) => p.id);

  // Also check `avoidEveryOtherDay` count directly using summaries so soft constraints never regress
  const getSoftCounts = (sched: DailyAssignment[]) => {
    const sums = computeMonthlySummaries(sched, data);
    let avoidEo = 0;
    let minEo = 0;
    let wantSat = 0;
    for (const s of sums) {
      const p = personMap.get(s.personId);
      if (p?.avoidEveryOtherDay) avoidEo += s.everyOtherCount;
      if (p?.minimizeEveryOtherDay) minEo += s.everyOtherCount;
    }
    for (const pref of data.preferences) {
      if (pref.type !== 'WANT') continue;
      const day = sched.find((d) => d.date === pref.date);
      if (!day) continue;
      if ([...day.es, ...day.ysp, ...day.src].some((s) => s.personId === pref.personId)) {
        wantSat++;
      }
    }
    return { avoidEo, minEo, wantSat };
  };

  let currSoft = getSoftCounts(working);
  let swapsCount = 0;
  const maxIterations = 60;

  for (let iter = 0; iter < maxIterations; iter++) {
    const metrics = computeWeekendMetrics(working);
    const currHealthVar = getPoolVariance(healthIds, metrics.hoursMap);
    const currSrcVar = getPoolVariance(srcIds, metrics.hoursMap);

    type SwapCandidate = {
      wkDayIdx: number;
      wkRole: RoleType;
      wkSegIdx: number;
      wdDayIdx: number;
      wdRole: RoleType;
      wdSegIdx: number;
      gain: number;
      dayTypeGain: number;
    };

    const candidates: SwapCandidate[] = [];

    for (let wkIdx = 0; wkIdx < working.length; wkIdx++) {
      const wkDay = working[wkIdx];
      if (!isWeekendDate(wkDay.date)) continue;
      const wkDow = getDow(wkDay.date);

      for (const wkRole of ['ES', 'YSP', 'SRC'] as const) {
        const wkKey = roleToKey(wkRole);
        const wkSegs = wkDay[wkKey];
        for (let wkSegIdx = 0; wkSegIdx < wkSegs.length; wkSegIdx++) {
          const wkSeg = wkSegs[wkSegIdx];
          if (isLockedUserShift(wkDay.date, wkSeg)) continue;
          const donor = personMap.get(wkSeg.personId);
          if (!donor) continue;
          if (wkSeg.isSupport) continue;

          const poolIds = donor.primaryPool === 'SRC' ? srcIds : healthIds;
          const currVar = donor.primaryPool === 'SRC' ? currSrcVar : currHealthVar;
          const donorHours = metrics.hoursMap.get(donor.id) || 0;
          const donorDowCount =
            wkDow === 6 ? metrics.satMap.get(donor.id) || 0 : metrics.sunMap.get(donor.id) || 0;

          for (let wdIdx = 0; wdIdx < working.length; wdIdx++) {
            const wdDay = working[wdIdx];
            if (isWeekendDate(wdDay.date)) continue;

            const compatibleRoles: RoleType[] =
              donor.primaryPool === 'SRC' ? ['SRC'] : ['ES', 'YSP'];

            for (const wdRole of compatibleRoles) {
              const wdKey = roleToKey(wdRole);
              const wdSegs = wdDay[wdKey];
              for (let wdSegIdx = 0; wdSegIdx < wdSegs.length; wdSegIdx++) {
                const wdSeg = wdSegs[wdSegIdx];
                if (wdSeg.personId === donor.id) continue;
                if (wdSeg.isSupport) continue;
                if (wdSeg.hours !== wkSeg.hours || wdSeg.startTime !== wkSeg.startTime) continue;
                if (isLockedUserShift(wdDay.date, wdSeg)) continue;

                const recv = personMap.get(wdSeg.personId);
                if (!recv || recv.primaryPool !== donor.primaryPool) continue;
                if (!isPersonEligibleForRole(donor, wdRole)) continue;
                if (!isPersonEligibleForRole(recv, wkRole)) continue;

                const recvHours = metrics.hoursMap.get(recv.id) || 0;
                if (donorHours - recvHours <= 0) continue;

                // Simulated variance change for moving `wkSeg.hours` from donor to recv
                const nextHoursMap = new Map(metrics.hoursMap);
                nextHoursMap.set(donor.id, donorHours - wkSeg.hours);
                nextHoursMap.set(recv.id, recvHours + wkSeg.hours);
                const nextVar = getPoolVariance(poolIds, nextHoursMap);

                const gain = currVar.sumSq - nextVar.sumSq;
                if (gain <= 0.001) continue;

                const recvDowCount =
                  wkDow === 6
                    ? metrics.satMap.get(recv.id) || 0
                    : metrics.sunMap.get(recv.id) || 0;
                const dayTypeGain = donorDowCount - recvDowCount;

                candidates.push({
                  wkDayIdx: wkIdx,
                  wkRole,
                  wkSegIdx,
                  wdDayIdx: wdIdx,
                  wdRole,
                  wdSegIdx,
                  gain,
                  dayTypeGain,
                });
              }
            }
          }
        }
      }
    }

    candidates.sort((a, b) => {
      if (Math.abs(b.gain - a.gain) > 0.001) return b.gain - a.gain;
      return b.dayTypeGain - a.dayTypeGain;
    });

    let accepted = false;
    for (const c of candidates) {
      const testSched = cloneAssignments(working);
      const wkSeg = testSched[c.wkDayIdx][roleToKey(c.wkRole)][c.wkSegIdx];
      const wdSeg = testSched[c.wdDayIdx][roleToKey(c.wdRole)][c.wdSegIdx];
      const tmp = wkSeg.personId;
      wkSeg.personId = wdSeg.personId;
      wdSeg.personId = tmp;

      const check = countIssues(testSched);
      if (check.errors > baseCounts.errors) continue;
      if (check.avoidIssues > baseCounts.avoidIssues) continue;
      if (check.conflictIssues > baseCounts.conflictIssues) continue;

      const testSoft = getSoftCounts(testSched);
      if (testSoft.wantSat < currSoft.wantSat) continue;
      if (testSoft.avoidEo > currSoft.avoidEo) continue;
      if (testSoft.minEo > currSoft.minEo) continue;

      working.splice(0, working.length, ...testSched);
      currSoft = testSoft;
      swapsCount++;
      accepted = true;
      break;
    }

    if (!accepted) break;
  }

  const afterMetrics = computeWeekendMetrics(working);
  const finalIssues = runFinalValidator(working, data, allowedExtraSplits);
  const finalSummaries = computeMonthlySummaries(working, data);
  const strictViolationsCount = finalIssues.filter((i) => i.severity === 'ERROR').length;

  const personStats: WeekendBalancePersonStat[] = data.personnel.map(
    (p) => ({
      personId: p.id,
      name: p.name,
      primaryPool: p.primaryPool,
      beforeDays: beforeMetrics.daySetMap.get(p.id)?.size || 0,
      afterDays: afterMetrics.daySetMap.get(p.id)?.size || 0,
      beforeHours: beforeMetrics.hoursMap.get(p.id) || 0,
      afterHours: afterMetrics.hoursMap.get(p.id) || 0,
      saturdayCount: afterMetrics.satMap.get(p.id) || 0,
      sundayCount: afterMetrics.sunMap.get(p.id) || 0,
    })
  );

  const healthRangeBefore = getPoolVariance(healthIds, beforeMetrics.hoursMap).spread;
  const healthRangeAfter = getPoolVariance(healthIds, afterMetrics.hoursMap).spread;
  const srcRangeBefore = getPoolVariance(srcIds, beforeMetrics.hoursMap).spread;
  const srcRangeAfter = getPoolVariance(srcIds, afterMetrics.hoursMap).spread;

  const updatedResult: ScheduleResult = {
    ...baseResult,
    success: true,
    assignments: working,
    summaries: finalSummaries,
    validationIssues: finalIssues,
  };

  const monthLabel = formatMonthYearTR(year, month, false);
  const statusMessage =
    swapsCount > 0
      ? `Haftasonu nöbetleri dengelendi (${swapsCount} karşılıklı değişim yapıldı).`
      : 'Haftasonu dağılımı mevcut kurallarla zaten mümkün olan en dengeli durumda.';

  const detailedMessage =
    swapsCount > 0
      ? `${monthLabel} için Cumartesi ve Pazar nöbetleri aynı süreli hafta içi nöbetleriyle takas edildi. Sağlıkçı farkı: ${healthRangeBefore}s → ${healthRangeAfter}s, Sürücü farkı: ${srcRangeBefore}s → ${srcRangeAfter}s. Toplam aylık mesai saatleri değişmedi.`
      : `Kural ihlali, sabit görev veya özel istek bozulmadan daha eşit bir haftasonu değişimi bulunamadı. Sağlıkçı farkı: ${healthRangeAfter}s, Sürücü farkı: ${srcRangeAfter}s.`;

  return {
    scheduleResult: updatedResult,
    applied: swapsCount > 0,
    swapsCount,
    strictViolationsCount,
    isValid: strictViolationsCount <= baseCounts.errors,
    statusMessage,
    detailedMessage,
    personStats,
  };
}


