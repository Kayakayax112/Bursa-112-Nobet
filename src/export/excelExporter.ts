import ExcelJS from 'exceljs';
import {
  AssignmentSegment,
  computePersonMonthlyLeaveDeduction,
  DailyAssignment,
  formatMonthYearTR,
  getDayOfWeekTR,
  getDaysInMonth,
  getTurkishOfficialHolidayName,
  getWorkerDriverDisplayNameById,
  isDualWorkerDriverMode,
  isTurkishOfficialHoliday,
  isWorkerDriverId,
  makeDateStr,
  parseDateStr,
  Person,
  PersonMonthlySummary,
  StationWorkspaceData,
  TURKISH_MONTHS,
  WORKER_DRIVER_2_ID,
  WORKER_DRIVER_ID,
} from '../types/models';
import {
  calculateEveryOtherDay,
  getDayIndexRelative,
  getPersonShiftIntervals,
  isPersonInTraining,
  isPersonOnLeave,
} from '../engine/ruleEngine';

/**
 * Cell status types for the monthly personnel x days matrix
 */
export type MatrixCellStatus =
  | 'SHIFT_24_NORMAL'    // 24 saat normal nöbet -> Gri
  | 'SHIFT_24_REQUEST'   // 24 saat nöbet isteği -> Sarı
  | 'DONT_WANT_X'        // X - Çalışmama isteği -> Sarı
  | 'UNASSIGNABLE_BLACK' // Nöbet yazılamaz -> Siyah
  | 'ANNUAL_LEAVE_I'     // İ - Yıllık izin -> Kırmızı tonlu
  | 'TRAINING_E'         // E - Eğitim -> Yeşil tonlu
  | 'SHIFT_12_NIGHT'     // 12G - Gece 12 saat -> Açık Mor/İndigo
  | 'SHIFT_12_DAY'       // 12 - Gündüz 12 saat -> Açık Turkuaz
  | 'SHIFT_16_NIGHT'     // 16 - Gece 16 saat (17:00-09:00)
  | 'SHIFT_8_DAY'        // 8 - Gündüz 8 saat (09:00-17:00)
  | 'EMPTY';             // Boş hücre

export type HeaderCellStatus =
  | 'HOLIDAY_HEADER'     // Bayram günü başlığı -> Mavi
  | 'WEEKEND_HEADER'     // Hafta sonu gün başlığı -> Koyu sarı
  | 'WEEKDAY_HEADER'     // Normal hafta içi gün başlığı
  | 'TABLE_HEADER_DARK'; // Tablo ana sütun başlığı (No, PERSONEL, Özet başlıkları)

export interface CellVisualStyle {
  fillArgb?: string;
  fontArgb: string;
  bold?: boolean;
  fontSize?: number;
  horizontal?: 'center' | 'left' | 'right';
}

/**
 * Centralized style definitions for all Excel cells, headers, and legend items.
 * Changing a color here updates the entire workbook (main table, headers, legend, summary).
 */
export const EXCEL_STYLES: Record<MatrixCellStatus | HeaderCellStatus, CellVisualStyle> = {
  // 24 saat normal nöbet -> Gri
  SHIFT_24_NORMAL: {
    fillArgb: 'FFC4C7CE',
    fontArgb: 'FF0F172A',
    bold: true,
    fontSize: 10,
    horizontal: 'center',
  },
  // 24 saat nöbet isteği -> Sarı
  SHIFT_24_REQUEST: {
    fillArgb: 'FFFFF200',
    fontArgb: 'FF0F172A',
    bold: true,
    fontSize: 10,
    horizontal: 'center',
  },
  // X - Çalışmama isteği -> Sarı
  DONT_WANT_X: {
    fillArgb: 'FFFFF200',
    fontArgb: 'FF991B1B',
    bold: true,
    fontSize: 10,
    horizontal: 'center',
  },
  // Nöbet yazılamaz -> Siyah
  UNASSIGNABLE_BLACK: {
    fillArgb: 'FF000000',
    fontArgb: 'FFFFFFFF',
    bold: true,
    fontSize: 9,
    horizontal: 'center',
  },
  // İ - Yıllık izin -> Kırmızı tonlu
  ANNUAL_LEAVE_I: {
    fillArgb: 'FFF87171',
    fontArgb: 'FF450A0A',
    bold: true,
    fontSize: 10,
    horizontal: 'center',
  },
  // E - Eğitim -> Yeşil tonlu
  TRAINING_E: {
    fillArgb: 'FF86EFAC',
    fontArgb: 'FF052E16',
    bold: true,
    fontSize: 10,
    horizontal: 'center',
  },
  // 12G - Gece 12 saat -> Okunaklı mor/indigo tonu
  SHIFT_12_NIGHT: {
    fillArgb: 'FFC7D2FE',
    fontArgb: 'FF1E1B4B',
    bold: true,
    fontSize: 9.5,
    horizontal: 'center',
  },
  // 12 - Gündüz 12 saat -> Okunaklı turkuaz/camgöbeği tonu
  SHIFT_12_DAY: {
    fillArgb: 'FFA5F3FC',
    fontArgb: 'FF083344',
    bold: true,
    fontSize: 10,
    horizontal: 'center',
  },
  // 16 - Gece 16 saat
  SHIFT_16_NIGHT: {
    fillArgb: 'FFDDD6FE',
    fontArgb: 'FF2E1065',
    bold: true,
    fontSize: 9.5,
    horizontal: 'center',
  },
  // 8 - Gündüz 8 saat
  SHIFT_8_DAY: {
    fillArgb: 'FFBAE6FD',
    fontArgb: 'FF0C4A6E',
    bold: true,
    fontSize: 10,
    horizontal: 'center',
  },
  // Boş gün hücresi
  EMPTY: {
    fillArgb: 'FFFFFFFF',
    fontArgb: 'FF334155',
    bold: false,
    fontSize: 9.5,
    horizontal: 'center',
  },
  // Bayram günü başlığı -> Mavi
  HOLIDAY_HEADER: {
    fillArgb: 'FF38BDF8',
    fontArgb: 'FF082F49',
    bold: true,
    fontSize: 9.5,
    horizontal: 'center',
  },
  // Hafta sonu gün başlığı -> Koyu sarı
  WEEKEND_HEADER: {
    fillArgb: 'FFEAB308',
    fontArgb: 'FF1E293B',
    bold: true,
    fontSize: 9.5,
    horizontal: 'center',
  },
  // Hafta içi normal gün başlığı
  WEEKDAY_HEADER: {
    fillArgb: 'FFF1F5F9',
    fontArgb: 'FF0F172A',
    bold: true,
    fontSize: 9.5,
    horizontal: 'center',
  },
  // Ana tablo koyu başlıkları
  TABLE_HEADER_DARK: {
    fillArgb: 'FF1E293B',
    fontArgb: 'FFFFFFFF',
    bold: true,
    fontSize: 10,
    horizontal: 'center',
  },
};

const THIN_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FF64748B' } },
  bottom: { style: 'thin', color: { argb: 'FF64748B' } },
  left: { style: 'thin', color: { argb: 'FF64748B' } },
  right: { style: 'thin', color: { argb: 'FF64748B' } },
};

export interface PersonDayCellData {
  day: number;
  dateStr: string;
  code: string;
  status: MatrixCellStatus;
  role?: 'ES' | 'YSP' | 'SRC';
  hours?: number;
  hasSrcDuty?: boolean;
}

export interface CalculatedPersonnelStatistics {
  no: number;
  person: Person;
  displayNameWithTarget: string;
  requiredHours: number;
  actualHours: number;
  overtimeHours: number;
  missingHours: number;
  shift24Count: number;
  night12Count: number;
  day12Count: number;
  shift16Count: number;
  shift8Count: number;
  totalShiftCount: number; // Sadece 24 saatlik nöbetleri sayar
  everyOtherCount: number; // Mevcut uygulamanın günaşırı algoritması
  leaveDayCount: number;   // İ sayısı
  trainingDayCount: number; // E sayısı
  esCount: number;
  yspCount: number;
  srcCount: number;
  dayCells: Map<number, PersonDayCellData>;
}

/**
 * Applies a centralized visual style and clean thin border to an ExcelJS cell.
 */
export function applyCellStyles(
  cell: ExcelJS.Cell,
  styleKey: MatrixCellStatus | HeaderCellStatus,
  overrides?: Partial<CellVisualStyle>
): void {
  const base = EXCEL_STYLES[styleKey];
  const fillArgb = overrides?.fillArgb ?? base.fillArgb;
  const fontArgb = overrides?.fontArgb ?? base.fontArgb;
  const bold = overrides?.bold ?? base.bold ?? false;
  const fontSize = overrides?.fontSize ?? base.fontSize ?? 10;
  const horizontal = overrides?.horizontal ?? base.horizontal ?? 'center';

  if (fillArgb) {
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: fillArgb },
    };
  }
  cell.font = {
    name: 'Calibri',
    size: fontSize,
    bold,
    color: { argb: fontArgb },
  };
  cell.alignment = {
    vertical: 'middle',
    horizontal,
    wrapText: true,
  };
  cell.border = THIN_BORDER;
}

/**
 * Determines whether a person's date cell is strictly unassignable ("Siyah — Nöbet Yazılamaz")
 * when no shift, leave (İ), training (E), or DONT_WANT (X) is present on that date.
 */
function isDateStrictlyUnassignableBlack(
  personId: string,
  dateStr: string,
  dayOfMonth: number,
  data: StationWorkspaceData
): boolean {
  // Day 1 of the month if the person worked a shift on the last day of the previous month (e.g. Oct 31 -> Nov 1)
  if (dayOfMonth === 1) {
    const parsed = parseDateStr(dateStr);
    const year = parsed?.year || data.settings.year;
    const month = parsed?.month || data.settings.month;
    const workedPrevLastDay = data.previousDuties.some((pd) => {
      if (pd.personId !== personId) return false;
      const relIdx = getDayIndexRelative(pd.date, year, month);
      if (relIdx === 0 && pd.hours >= 12) {
        return true;
      }
      const pdParsed = parseDateStr(pd.date);
      if (pdParsed) {
        const daysInPdMonth = getDaysInMonth(pdParsed.year, pdParsed.month);
        const isPrevMonth =
          (pdParsed.year === year && pdParsed.month === month - 1) ||
          (month === 1 && pdParsed.year === year - 1 && pdParsed.month === 12);
        if (isPrevMonth && pdParsed.day === daysInPdMonth && pd.hours >= 12) {
          return true;
        }
      }
      return false;
    });
    if (workedPrevLastDay) {
      return true;
    }
  }

  return false;
}

/**
 * Resolves each person's daily cell codes/colors AND computes all required summary statistics
 * directly from the current application's schedule and workspace data.
 */
export function calculatePersonnelStatistics(
  assignments: DailyAssignment[],
  summaries: PersonMonthlySummary[],
  data: StationWorkspaceData
): CalculatedPersonnelStatistics[] {
  const parsedFirstDate =
    assignments.length > 0 && assignments[0].date
      ? parseDateStr(assignments[0].date)
      : null;
  const year = parsedFirstDate?.year || data.settings.year;
  const month = parsedFirstDate?.month || data.settings.month;
  const stationRequiredHours = data.settings.requiredHours;
  const daysInMonth = Math.max(assignments.length, getDaysInMonth(year, month));
  const summaryMap = new Map<string, PersonMonthlySummary>(
    summaries.map((s) => [s.personId, s])
  );

  // Index daily segments per (personId, dayOfMonth)
  const assignmentByPersonDay = new Map<string, AssignmentSegment[]>();
  for (const day of assignments) {
    const allSegs: AssignmentSegment[] = [...day.es, ...day.ysp, ...day.src];
    for (const seg of allSegs) {
      const key = `${seg.personId}|${day.dayOfMonth}`;
      const existing = assignmentByPersonDay.get(key) || [];
      existing.push(seg);
      assignmentByPersonDay.set(key, existing);
    }
  }

  const regularStats: CalculatedPersonnelStatistics[] = data.personnel.map((person, idx) => {
    const existingSummary = summaryMap.get(person.id);
    const leaveInfo = computePersonMonthlyLeaveDeduction(
      person.id,
      data.leaves,
      year,
      month,
      stationRequiredHours,
      person.targetHours
    );

    const personRequiredHours =
      existingSummary?.effectiveRequiredHours ??
      existingSummary?.normalHours ??
      leaveInfo.effectiveRequiredHours;

    const dayCells = new Map<number, PersonDayCellData>();
    let actualHours = 0;
    let shift24Count = 0;
    let night12Count = 0;
    let day12Count = 0;
    let shift16Count = 0;
    let shift8Count = 0;
    let leaveDayCount = 0;
    let trainingDayCount = 0;
    let esCount = 0;
    let yspCount = 0;
    let srcCount = 0;

    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = makeDateStr(year, month, d);
      const segs = assignmentByPersonDay.get(`${person.id}|${d}`) || [];

      const onLeave = isPersonOnLeave(person.id, dateStr, data);
      const inTraining = isPersonInTraining(person.id, dateStr, data);
      const hasWantRequest =
        data.preferences.some(
          (pr) => pr.personId === person.id && pr.date === dateStr && pr.type === 'WANT'
        ) ||
        data.workModels.some(
          (wm) => wm.personId === person.id && wm.date === dateStr && Boolean(wm.hours)
        );
      const hasDontWantRequest = data.preferences.some(
        (pr) => pr.personId === person.id && pr.date === dateStr && pr.type === 'DONT_WANT'
      );

      if (segs.length > 0) {
        // Person has an assigned shift on this day
        const primarySeg = segs[0];
        const totalDayHours = segs.reduce((acc, s) => acc + s.hours, 0);
        const hasSrcDuty = segs.some((s) => s.role === 'SRC');
        actualHours += totalDayHours;

        for (const s of segs) {
          if (s.role === 'ES') esCount++;
          else if (s.role === 'YSP') yspCount++;
          else if (s.role === 'SRC') srcCount++;
        }

        if (totalDayHours >= 24 || primarySeg.hours === 24) {
          shift24Count++;
          // Distinguish normal 24h shift (Grey) vs requested 24h shift (Yellow)
          const status: MatrixCellStatus = hasWantRequest
            ? 'SHIFT_24_REQUEST'
            : 'SHIFT_24_NORMAL';
          dayCells.set(d, {
            day: d,
            dateStr,
            code: '24',
            status,
            role: hasSrcDuty ? 'SRC' : primarySeg.role,
            hours: 24,
            hasSrcDuty,
          });
        } else if (primarySeg.hours === 12) {
          const isNight12 =
            primarySeg.startTime === '21:00' ||
            (primarySeg.startTime as string) === '20:00';
          if (isNight12) {
            night12Count++;
            dayCells.set(d, {
              day: d,
              dateStr,
              code: '12G',
              status: 'SHIFT_12_NIGHT',
              role: hasSrcDuty ? 'SRC' : primarySeg.role,
              hours: 12,
              hasSrcDuty,
            });
          } else {
            day12Count++;
            dayCells.set(d, {
              day: d,
              dateStr,
              code: '12',
              status: 'SHIFT_12_DAY',
              role: hasSrcDuty ? 'SRC' : primarySeg.role,
              hours: 12,
              hasSrcDuty,
            });
          }
        } else if (primarySeg.hours === 16) {
          shift16Count++;
          dayCells.set(d, {
            day: d,
            dateStr,
            code: '16',
            status: 'SHIFT_16_NIGHT',
            role: hasSrcDuty ? 'SRC' : primarySeg.role,
            hours: 16,
            hasSrcDuty,
          });
        } else {
          shift8Count++;
          dayCells.set(d, {
            day: d,
            dateStr,
            code: '8',
            status: 'SHIFT_8_DAY',
            role: hasSrcDuty ? 'SRC' : primarySeg.role,
            hours: 8,
            hasSrcDuty,
          });
        }
      } else if (onLeave) {
        leaveDayCount++;
        dayCells.set(d, {
          day: d,
          dateStr,
          code: 'İ',
          status: 'ANNUAL_LEAVE_I',
        });
      } else if (inTraining) {
        trainingDayCount++;
        dayCells.set(d, {
          day: d,
          dateStr,
          code: 'E',
          status: 'TRAINING_E',
        });
      } else if (isDateStrictlyUnassignableBlack(person.id, dateStr, d, data)) {
        dayCells.set(d, {
          day: d,
          dateStr,
          code: '',
          status: 'UNASSIGNABLE_BLACK',
        });
      } else if (hasDontWantRequest) {
        dayCells.set(d, {
          day: d,
          dateStr,
          code: 'X',
          status: 'DONT_WANT_X',
        });
      } else {
        dayCells.set(d, {
          day: d,
          dateStr,
          code: '',
          status: 'EMPTY',
        });
      }
    }

    // Use the application's real shift-interval günaşırı algorithm
    const shiftIntervals = getPersonShiftIntervals(person.id, assignments, data);
    const everyOtherCalc = calculateEveryOtherDay(shiftIntervals);
    const everyOtherCount = existingSummary?.everyOtherCount ?? everyOtherCalc.count;

    const overtimeHours = Math.max(0, actualHours - personRequiredHours);
    const missingHours = Math.max(0, personRequiredHours - actualHours);
    const workedDaysCount =
      shift24Count + shift16Count + day12Count + night12Count + shift8Count;

    return {
      no: idx + 1,
      person,
      displayNameWithTarget: `${person.name} (${personRequiredHours})`,
      requiredHours: personRequiredHours,
      actualHours,
      overtimeHours,
      missingHours,
      shift24Count,
      night12Count,
      day12Count,
      shift16Count,
      shift8Count,
      totalShiftCount: workedDaysCount, // Çalıştığı gün sayısı
      everyOtherCount,
      leaveDayCount,
      trainingDayCount,
      esCount,
      yspCount,
      srcCount,
      dayCells,
    };
  });

  if (data.settings.workerDriverEnabled) {
    const workerIds = isDualWorkerDriverMode(data.settings)
      ? [WORKER_DRIVER_ID, WORKER_DRIVER_2_ID]
      : [WORKER_DRIVER_ID];

    for (const workerId of workerIds) {
      const wdDayCells = new Map<number, PersonDayCellData>();
      let wdActualHours = 0;
      let wdShift8Count = 0;
      let wdDay12Count = 0;
      let wdNight12Count = 0;

      for (let d = 1; d <= daysInMonth; d++) {
        const dateStr = makeDateStr(year, month, d);
        const segs = assignmentByPersonDay.get(`${workerId}|${d}`) || [];
        if (segs.length > 0) {
          const hrs = segs.reduce((acc, s) => acc + s.hours, 0);
          wdActualHours += hrs;
          const seg = segs[0];
          let status: MatrixCellStatus = 'SHIFT_8_DAY';
          let code = String(hrs);
          if (seg.hours === 12 && seg.startTime === '09:00') {
            status = 'SHIFT_12_DAY';
            code = '12';
            wdDay12Count++;
          } else if (seg.hours === 12 && seg.startTime === '21:00') {
            status = 'SHIFT_12_NIGHT';
            code = '12G';
            wdNight12Count++;
          } else {
            wdShift8Count++;
          }
          wdDayCells.set(d, {
            day: d,
            dateStr,
            code,
            status,
            role: 'SRC',
            hours: hrs,
            hasSrcDuty: true,
          });
        } else {
          wdDayCells.set(d, {
            day: d,
            dateStr,
            code: '',
            status: 'EMPTY',
          });
        }
      }

      const totalWdShifts = wdShift8Count + wdDay12Count + wdNight12Count;
      if (totalWdShifts > 0) {
        const wdName = getWorkerDriverDisplayNameById(workerId, data.settings);
        const syntheticWorker: Person = {
          id: workerId,
          name: wdName,
          title: 'ATT',
          primaryPool: 'SRC',
          canES: false,
          canYSP: false,
          canSRC: true,
          wantsOvertime: false,
          overtimePriority: false,
          avoidEveryOtherDay: false,
          minimizeEveryOtherDay: false,
        };
        regularStats.push({
          no: regularStats.length + 1,
          person: syntheticWorker,
          displayNameWithTarget: `${wdName} (${wdActualHours})`,
          requiredHours: wdActualHours,
          actualHours: wdActualHours,
          overtimeHours: 0,
          missingHours: 0,
          shift24Count: 0,
          night12Count: wdNight12Count,
          day12Count: wdDay12Count,
          shift16Count: 0,
          shift8Count: wdShift8Count,
          totalShiftCount: totalWdShifts,
          everyOtherCount: 0,
          leaveDayCount: 0,
          trainingDayCount: 0,
          esCount: 0,
          yspCount: 0,
          srcCount: totalWdShifts,
          dayCells: wdDayCells,
        });
      }
    }
  }

  return regularStats;
}

/**
 * Creates the "AÇIKLAMALAR" legend block below the main schedule table.
 */
export function createLegend(sheet: ExcelJS.Worksheet, startRow: number): number {
  let currentRow = startRow;

  // Legend Title Banner
  sheet.mergeCells(currentRow, 1, currentRow, 14);
  const titleCell = sheet.getCell(currentRow, 1);
  titleCell.value = 'AÇIKLAMALAR';
  applyCellStyles(titleCell, 'TABLE_HEADER_DARK', {
    fontSize: 10.5,
    horizontal: 'left',
  });
  sheet.getRow(currentRow).height = 22;
  currentRow++;

  const legendItems: Array<{
    sampleText: string;
    description: string;
    styleKey: MatrixCellStatus | HeaderCellStatus;
  }> = [
    { sampleText: 'İ', description: 'İ — YILLIK İZİN', styleKey: 'ANNUAL_LEAVE_I' },
    { sampleText: 'E', description: 'E — EĞİTİM', styleKey: 'TRAINING_E' },
    { sampleText: '24', description: '24 — NÖBET (NORMAL 24 SAAT)', styleKey: 'SHIFT_24_NORMAL' },
    { sampleText: '24', description: '24 — NÖBET İSTEĞİ', styleKey: 'SHIFT_24_REQUEST' },
    { sampleText: 'X', description: 'X — ÇALIŞMAMA İSTEĞİ', styleKey: 'DONT_WANT_X' },
    { sampleText: 'BAYRAM', description: 'MAVİ — BAYRAM GÜNÜ', styleKey: 'HOLIDAY_HEADER' },
    { sampleText: 'H.SONU', description: 'KOYU SARI — HAFTA SONU', styleKey: 'WEEKEND_HEADER' },
    { sampleText: '', description: 'SİYAH — NÖBET YAZILAMAZ', styleKey: 'UNASSIGNABLE_BLACK' },
    { sampleText: '12G', description: '12G — GECE 12 SAAT', styleKey: 'SHIFT_12_NIGHT' },
    { sampleText: '12', description: '12 — GÜNDÜZ 12 SAAT', styleKey: 'SHIFT_12_DAY' },
  ];

  // Render in 2 neat rows x 5 items so it fits cleanly under the horizontal matrix
  const itemsPerRow = 5;
  for (let r = 0; r < Math.ceil(legendItems.length / itemsPerRow); r++) {
    const rowIdx = currentRow + r;
    sheet.getRow(rowIdx).height = 20;
    const rowItems = legendItems.slice(r * itemsPerRow, (r + 1) * itemsPerRow);

    rowItems.forEach((item, idx) => {
      // Place each legend pair across columns:
      // idx=0: col 1 (sample) + cols 2..3 (desc)
      // idx=1..4: 6 columns each across the day columns
      const sampleCol = idx === 0 ? 1 : 4 + (idx - 1) * 6;
      const descStartCol = sampleCol + 1;
      const descEndCol = idx === 0 ? 3 : sampleCol + 5;

      const sampleCell = sheet.getCell(rowIdx, sampleCol);
      sampleCell.value = item.sampleText;
      applyCellStyles(sampleCell, item.styleKey, { fontSize: 9, horizontal: 'center' });

      sheet.mergeCells(rowIdx, descStartCol, rowIdx, descEndCol);
      for (let c = descStartCol; c <= descEndCol; c++) {
        sheet.getCell(rowIdx, c).border = THIN_BORDER;
      }
      const descCell = sheet.getCell(rowIdx, descStartCol);
      descCell.value = item.description;
      applyCellStyles(descCell, 'EMPTY', {
        fillArgb: 'FFF8FAFC',
        fontArgb: 'FF0F172A',
        bold: true,
        fontSize: 9,
        horizontal: 'left',
      });
    });
  }

  return currentRow + Math.ceil(legendItems.length / itemsPerRow);
}

/**
 * Creates the "PERSONEL ÖZETİ" table below the legend on the main worksheet.
 */
export function createPersonnelSummary(
  sheet: ExcelJS.Worksheet,
  startRow: number,
  statsList: CalculatedPersonnelStatistics[],
  monthYearUpper: string
): number {
  let currentRow = startRow;
  const hasAny8 = statsList.some((s) => s.shift8Count > 0);

  const colDefs: Array<{
    header: string;
    spanWidth: number;
    align: 'left' | 'center' | 'right';
    getValue: (st: CalculatedPersonnelStatistics) => string | number;
    kind: string;
  }> = [
    { header: 'Personel', spanWidth: 2, align: 'left', getValue: (st) => `${st.no}. ${st.person.name}`, kind: 'NAME' },
    { header: 'Çalışması Gereken Saat', spanWidth: 3, align: 'center', getValue: (st) => st.requiredHours, kind: 'REQ' },
    { header: 'Gerçekleşen Saat', spanWidth: 3, align: 'center', getValue: (st) => st.actualHours, kind: 'ACT' },
    { header: 'Fazla Mesai', spanWidth: 2, align: 'center', getValue: (st) => st.overtimeHours, kind: 'OT' },
    { header: 'Eksik Saat', spanWidth: 2, align: 'center', getValue: (st) => st.missingHours, kind: 'MISS' },
    { header: '24 Saat Nöbet', spanWidth: 2, align: 'center', getValue: (st) => st.shift24Count, kind: 'S24' },
    { header: '16 Saat Nöbet', spanWidth: 2, align: 'center', getValue: (st) => st.shift16Count, kind: 'S16' },
    { header: '12G', spanWidth: 2, align: 'center', getValue: (st) => st.night12Count, kind: 'S12N' },
    { header: '12 Gündüz', spanWidth: 2, align: 'center', getValue: (st) => st.day12Count, kind: 'S12D' },
  ];

  if (hasAny8) {
    colDefs.push({
      header: '8 Saat Nöbet',
      spanWidth: 2,
      align: 'center',
      getValue: (st) => st.shift8Count,
      kind: 'S8',
    });
  }

  colDefs.push(
    { header: 'Nöbet Sayısı', spanWidth: 2, align: 'center', getValue: (st) => st.totalShiftCount, kind: 'TOTAL' },
    { header: 'Günaşırı Sayısı', spanWidth: 2, align: 'center', getValue: (st) => st.everyOtherCount, kind: 'EO' },
    { header: 'Yıllık İzin', spanWidth: 2, align: 'center', getValue: (st) => st.leaveDayCount, kind: 'LEAVE' },
    { header: 'Eğitim', spanWidth: 2, align: 'center', getValue: (st) => st.trainingDayCount, kind: 'TRAIN' }
  );

  let nextCol = 1;
  const colSpans = colDefs.map((def) => {
    const startCol = nextCol;
    const endCol = nextCol + def.spanWidth - 1;
    nextCol = endCol + 1;
    return { ...def, startCol, endCol };
  });

  const lastCol = colSpans[colSpans.length - 1].endCol;

  // Section Banner
  sheet.mergeCells(currentRow, 1, currentRow, lastCol);
  const bannerCell = sheet.getCell(currentRow, 1);
  bannerCell.value = `PERSONEL ÖZETİ — ${monthYearUpper}`;
  applyCellStyles(bannerCell, 'TABLE_HEADER_DARK', {
    fontSize: 11,
    horizontal: 'center',
  });
  sheet.getRow(currentRow).height = 24;
  currentRow++;

  // Header Row
  sheet.getRow(currentRow).height = 28;
  for (const span of colSpans) {
    sheet.mergeCells(currentRow, span.startCol, currentRow, span.endCol);
    for (let c = span.startCol; c <= span.endCol; c++) {
      sheet.getCell(currentRow, c).border = THIN_BORDER;
    }
    const hCell = sheet.getCell(currentRow, span.startCol);
    hCell.value = span.header;
    applyCellStyles(hCell, 'WEEKDAY_HEADER', {
      fillArgb: 'FF334155',
      fontArgb: 'FFFFFFFF',
      bold: true,
      fontSize: 9.5,
      horizontal: 'center',
    });
  }
  currentRow++;

  // Personnel Summary Data Rows
  for (let i = 0; i < statsList.length; i++) {
    const st = statsList[i];
    const rowIdx = currentRow + i;
    sheet.getRow(rowIdx).height = 20;
    const zebraBg = i % 2 === 0 ? 'FFFFFFFF' : 'FFF8FAFC';

    colSpans.forEach((span) => {
      sheet.mergeCells(rowIdx, span.startCol, rowIdx, span.endCol);
      for (let c = span.startCol; c <= span.endCol; c++) {
        sheet.getCell(rowIdx, c).border = THIN_BORDER;
      }
      const cell = sheet.getCell(rowIdx, span.startCol);
      cell.value = span.getValue(st);

      let cellBg = zebraBg;
      let fontColor = 'FF0F172A';
      if (span.kind === 'OT' && st.overtimeHours > 0) {
        cellBg = 'FFFEF9C3';
        fontColor = 'FF854D0E';
      } else if (span.kind === 'MISS' && st.missingHours > 0) {
        cellBg = 'FFFEE2E2';
        fontColor = 'FF991B1B';
      } else if ((span.kind === 'S16' && st.shift16Count > 0) || (span.kind === 'S8' && st.shift8Count > 0)) {
        cellBg = 'FFE0F2FE';
        fontColor = 'FF075985';
      } else if (span.kind === 'LEAVE' && st.leaveDayCount > 0) {
        cellBg = 'FFFEE2E2';
        fontColor = 'FF7F1D1D';
      } else if (span.kind === 'TRAIN' && st.trainingDayCount > 0) {
        cellBg = 'FFDCFCE7';
        fontColor = 'FF14532D';
      }

      applyCellStyles(cell, 'EMPTY', {
        fillArgb: cellBg,
        fontArgb: fontColor,
        bold: span.kind === 'NAME' || span.kind === 'ACT' || span.kind === 'OT' || span.kind === 'TOTAL',
        fontSize: 9.5,
        horizontal: span.align,
      });
    });
  }

  return currentRow + statsList.length;
}

/**
 * Builds the complete, styled ExcelJS Workbook (`createMonthlyExcel`):
 * - Sheet 1: Horizontal Personnel x Days Matrix (`<AY> AYI NÖBET LİSTESİ`) + `AÇIKLAMALAR` + `PERSONEL ÖZETİ`
 * - Sheet 2: Standalone `PERSONEL ÖZETİ` sheet for direct sorting/filtering
 * - Sheet 3: Daily Role Assignment List (`Günlük Ekip Listesi` - E.S. / YSP / SRC) preserving existing view
 */
export async function createMonthlyExcel(
  assignments: DailyAssignment[],
  summaries: PersonMonthlySummary[],
  data: StationWorkspaceData
): Promise<ExcelJS.Workbook> {
  const { year, month, requiredHours } = data.settings;
  const daysInMonth = getDaysInMonth(year, month);
  const monthNameTR = TURKISH_MONTHS[month - 1] || 'Ay';
  const monthNameUpper = monthNameTR.toLocaleUpperCase('tr-TR');
  const monthYearUpper = formatMonthYearTR(year, month, true);
  const personMap = new Map<string, Person>(data.personnel.map((p) => [p.id, p]));

  const statsList = calculatePersonnelStatistics(assignments, summaries, data);

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Bursa 112 ASHİ Nöbet (Ulus Nokta Katkılarıyla...)';
  workbook.created = new Date();

  // ============================================================================
  // SHEET 1: ANA NÖBET LİSTESİ MATRİSİ (No | PERSONEL | 1..daysInMonth)
  // ============================================================================
  const matrixSheet = workbook.addWorksheet(`${monthNameTR} Ayı Nöbet Listesi`, {
    pageSetup: {
      paperSize: 9, // A4
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 1,
      horizontalCentered: true,
      margins: {
        left: 0.25,
        right: 0.25,
        top: 0.3,
        bottom: 0.3,
        header: 0.15,
        footer: 0.15,
      },
    },
    views: [{ state: 'frozen', xSplit: 2, ySplit: 3 }],
  });

  const totalMatrixCols = 2 + daysInMonth;

  // Set column widths: No (col 1), PERSONEL (col 2), Days 1..daysInMonth (cols 3..totalMatrixCols)
  matrixSheet.getColumn(1).width = 5;
  matrixSheet.getColumn(2).width = 28;
  for (let d = 1; d <= daysInMonth; d++) {
    matrixSheet.getColumn(2 + d).width = 4.6;
  }

  // Row 1: Merged Main Title ("KASIM AYI NÖBET LİSTESİ")
  matrixSheet.mergeCells(1, 1, 1, totalMatrixCols);
  const mainTitleCell = matrixSheet.getCell(1, 1);
  mainTitleCell.value = `${monthNameUpper} AYI NÖBET LİSTESİ`;
  applyCellStyles(mainTitleCell, 'TABLE_HEADER_DARK', {
    fillArgb: 'FF0F172A',
    fontArgb: 'FFFFFFFF',
    bold: true,
    fontSize: 14,
    horizontal: 'center',
  });
  matrixSheet.getRow(1).height = 30;

  // Row 2 & Row 3: Header rows
  // Col 1: "No" (merged rows 2..3)
  // Col 2: "PERSONEL" (merged rows 2..3)
  // Cols 3..(2+daysInMonth): Row 2 = Day Number (1..daysInMonth), Row 3 = Day of Week (Pzt, Sal, ...)
  matrixSheet.mergeCells(2, 1, 3, 1);
  matrixSheet.mergeCells(2, 2, 3, 2);
  matrixSheet.getRow(2).height = 20;
  matrixSheet.getRow(3).height = 18;

  const noHeaderCell = matrixSheet.getCell(2, 1);
  noHeaderCell.value = 'No';
  applyCellStyles(noHeaderCell, 'TABLE_HEADER_DARK', { fontSize: 10, horizontal: 'center' });
  matrixSheet.getCell(3, 1).border = THIN_BORDER;

  const personelHeaderCell = matrixSheet.getCell(2, 2);
  personelHeaderCell.value = 'PERSONEL';
  applyCellStyles(personelHeaderCell, 'TABLE_HEADER_DARK', { fontSize: 10.5, horizontal: 'center' });
  matrixSheet.getCell(3, 2).border = THIN_BORDER;

  for (let d = 1; d <= daysInMonth; d++) {
    const colIdx = 2 + d;
    const dateStr = makeDateStr(year, month, d);
    const { year: y, month: m, day: dy } = parseDateStr(dateStr);
    const dow = new Date(y, m - 1, dy, 12, 0, 0).getDay();
    const isWeekend = dow === 0 || dow === 6;
    const isHoliday = isTurkishOfficialHoliday(dateStr);
    const dayShort = getDayOfWeekTR(dateStr, false);

    // Priority: Official Holiday -> Blue (MAVİ), Weekend -> Dark Yellow (KOYU SARI), Weekday -> Light Slate
    const headerStatus: HeaderCellStatus = isHoliday
      ? 'HOLIDAY_HEADER'
      : isWeekend
      ? 'WEEKEND_HEADER'
      : 'WEEKDAY_HEADER';

    const dayNumCell = matrixSheet.getCell(2, colIdx);
    dayNumCell.value = d;
    applyCellStyles(dayNumCell, headerStatus, { fontSize: 10, bold: true });

    const dayNameCell = matrixSheet.getCell(3, colIdx);
    dayNameCell.value = dayShort;
    applyCellStyles(dayNameCell, headerStatus, { fontSize: 8.5, bold: true });
  }

  // Rows 4..(3 + statsList.length): One row per person
  let currentRow = 4;
  for (const st of statsList) {
    const row = matrixSheet.getRow(currentRow);
    row.height = 22;

    // Col 1: No
    const noCell = matrixSheet.getCell(currentRow, 1);
    noCell.value = st.no;
    applyCellStyles(noCell, 'WEEKDAY_HEADER', {
      fillArgb: 'FFF8FAFC',
      fontArgb: 'FF0F172A',
      bold: true,
      fontSize: 9.5,
      horizontal: 'center',
    });

    // Col 2: PERSONEL (Name + monthly target in parentheses)
    const nameCell = matrixSheet.getCell(currentRow, 2);
    nameCell.value = st.displayNameWithTarget;
    applyCellStyles(nameCell, 'EMPTY', {
      fillArgb: 'FFFFFFFF',
      fontArgb: 'FF0F172A',
      bold: true,
      fontSize: 10,
      horizontal: 'left',
    });

    // Cols 3..(2 + daysInMonth): Daily cells
    for (let d = 1; d <= daysInMonth; d++) {
      const colIdx = 2 + d;
      const cellData = st.dayCells.get(d)!;
      const cell = matrixSheet.getCell(currentRow, colIdx);
      cell.value = cellData.code;
      applyCellStyles(cell, cellData.status);
    }

    currentRow++;
  }

  // Leave 1 blank row, then add "AÇIKLAMALAR" legend
  currentRow += 1;
  currentRow = createLegend(matrixSheet, currentRow);

  // Leave 1 blank row, then add "PERSONEL ÖZETİ" table directly below
  currentRow += 1;
  createPersonnelSummary(matrixSheet, currentRow, statsList, monthYearUpper);

  // ============================================================================
  // SHEET 2: PERSONEL ÖZETİ (Bağımsız Tablo)
  // ============================================================================
  const summarySheet = workbook.addWorksheet('Personel Özeti', {
    pageSetup: {
      paperSize: 9,
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 1,
    },
  });

  const hasAny8ForSheet = statsList.some((s) => s.shift8Count > 0);
  const sheet2ColDefs: Array<{
    key: string;
    width: number;
    header: string;
    getVal: (st: CalculatedPersonnelStatistics) => string | number;
    bold?: boolean;
  }> = [
    { key: 'personName', width: 28, header: 'Personel', getVal: (st) => st.person.name, bold: true },
    { key: 'requiredHours', width: 20, header: 'Çalışması Gereken Saat', getVal: (st) => st.requiredHours },
    { key: 'actualHours', width: 18, header: 'Gerçekleşen Saat', getVal: (st) => st.actualHours, bold: true },
    { key: 'overtimeHours', width: 15, header: 'Fazla Mesai', getVal: (st) => st.overtimeHours, bold: true },
    { key: 'missingHours', width: 15, header: 'Eksik Saat', getVal: (st) => st.missingHours },
    { key: 'shift24Count', width: 16, header: '24 Saat Nöbet', getVal: (st) => st.shift24Count },
    { key: 'shift16Count', width: 16, header: '16 Saat Nöbet', getVal: (st) => st.shift16Count },
    { key: 'night12Count', width: 12, header: '12G', getVal: (st) => st.night12Count },
    { key: 'day12Count', width: 14, header: '12 Gündüz', getVal: (st) => st.day12Count },
  ];
  if (hasAny8ForSheet) {
    sheet2ColDefs.push({
      key: 'shift8Count',
      width: 15,
      header: '8 Saat Nöbet',
      getVal: (st) => st.shift8Count,
    });
  }
  sheet2ColDefs.push(
    { key: 'totalShiftCount', width: 15, header: 'Nöbet Sayısı', getVal: (st) => st.totalShiftCount, bold: true },
    { key: 'everyOtherCount', width: 16, header: 'Günaşırı Sayısı', getVal: (st) => st.everyOtherCount },
    { key: 'leaveDayCount', width: 14, header: 'Yıllık İzin', getVal: (st) => st.leaveDayCount },
    { key: 'trainingDayCount', width: 14, header: 'Eğitim', getVal: (st) => st.trainingDayCount }
  );

  summarySheet.columns = sheet2ColDefs.map((c) => ({ key: c.key, width: c.width }));

  summarySheet.mergeCells(1, 1, 1, sheet2ColDefs.length);
  const sumTitle = summarySheet.getCell('A1');
  sumTitle.value = `${monthNameUpper} AYI PERSONEL ÖZETİ (${year})`;
  applyCellStyles(sumTitle, 'TABLE_HEADER_DARK', {
    fillArgb: 'FF0F172A',
    fontArgb: 'FFFFFFFF',
    fontSize: 13,
    horizontal: 'center',
  });
  summarySheet.getRow(1).height = 28;

  const sumHeaderRow = summarySheet.getRow(2);
  sumHeaderRow.values = sheet2ColDefs.map((c) => c.header);
  sumHeaderRow.height = 26;
  for (let c = 1; c <= sheet2ColDefs.length; c++) {
    applyCellStyles(sumHeaderRow.getCell(c), 'TABLE_HEADER_DARK', {
      fillArgb: 'FF1E293B',
      fontArgb: 'FFFFFFFF',
      fontSize: 10,
      horizontal: 'center',
    });
  }

  statsList.forEach((st, idx) => {
    const r = summarySheet.getRow(3 + idx);
    r.values = sheet2ColDefs.map((c) => c.getVal(st));
    r.height = 22;
    const rowBg = idx % 2 === 0 ? 'FFFFFFFF' : 'FFF8FAFC';
    for (let c = 1; c <= sheet2ColDefs.length; c++) {
      applyCellStyles(r.getCell(c), 'EMPTY', {
        fillArgb: rowBg,
        fontArgb: 'FF0F172A',
        bold: Boolean(sheet2ColDefs[c - 1].bold),
        fontSize: 10,
        horizontal: c === 1 ? 'left' : 'center',
      });
    }
  });

  // ============================================================================
  // SHEET 3: GÜNLÜK EKİP LİSTESİ (E.S. / YSP / SRC - Mevcut Görünüm Korundu)
  // ============================================================================
  const dailyRoleSheet = workbook.addWorksheet('Günlük Ekip Listesi', {
    pageSetup: { paperSize: 9, orientation: 'portrait', fitToPage: true },
  });

  dailyRoleSheet.columns = [
    { key: 'date', width: 16 },
    { key: 'dayName', width: 14 },
    { key: 'es', width: 28 },
    { key: 'ysp', width: 28 },
    { key: 'src', width: 28 },
    { key: 'hours', width: 24 },
  ];

  dailyRoleSheet.mergeCells('A1:F1');
  const roleTitle = dailyRoleSheet.getCell('A1');
  roleTitle.value = `BURSA 112 ASHİ NÖBET (E.S. / YSP / SRC GÜNLÜK EKİP DAĞILIMI) — ${monthYearUpper}`;
  applyCellStyles(roleTitle, 'TABLE_HEADER_DARK', {
    fillArgb: 'FFF1F5F9',
    fontArgb: 'FF0F172A',
    fontSize: 12,
    horizontal: 'center',
  });
  dailyRoleSheet.getRow(1).height = 26;

  dailyRoleSheet.mergeCells('A2:F2');
  const roleSub = dailyRoleSheet.getCell('A2');
  roleSub.value = `Seçilen Ay: ${monthNameTR} ${year} (${assignments.length} Gün) | Aylık Standart Çalışma Süresi: ${requiredHours} Saat`;
  applyCellStyles(roleSub, 'EMPTY', {
    fillArgb: 'FFFFFFFF',
    fontArgb: 'FF475569',
    fontSize: 9.5,
    horizontal: 'center',
  });
  dailyRoleSheet.getRow(2).height = 18;

  const roleHeaderRow = dailyRoleSheet.getRow(3);
  roleHeaderRow.values = [
    'TARİH',
    'GÜN',
    'E.S. (EKİP SORUMLUSU)',
    'YSP (YARDIMCI SAĞLIK)',
    'SRC (SÜRÜCÜ)',
    'ÇALIŞMA SAATLERİ',
  ];
  roleHeaderRow.height = 24;
  const roleHeaderColors = ['FF334155', 'FF334155', 'FF0369A1', 'FF15803D', 'FFC2410C', 'FF334155'];
  for (let c = 1; c <= 6; c++) {
    applyCellStyles(roleHeaderRow.getCell(c), 'TABLE_HEADER_DARK', {
      fillArgb: roleHeaderColors[c - 1],
      fontArgb: 'FFFFFFFF',
      fontSize: 10,
      horizontal: 'center',
    });
  }

  const formatExcelRoleCell = (segs: AssignmentSegment[]): string =>
    segs
      .map((s) => {
        const rawName = isWorkerDriverId(s.personId)
          ? getWorkerDriverDisplayNameById(s.personId, data.settings)
          : personMap.get(s.personId)?.name || s.personId;
        const pName = rawName.toLocaleUpperCase('tr-TR');
        return `${pName}\n(${s.startTime}–${s.endTime})`;
      })
      .join('\n---\n');

  const formatExcelShiftHoursSummary = (day: DailyAssignment): string => {
    const modes = new Set([day.splitModeES_YSP, day.splitModeSRC]);
    if (modes.size === 1 && modes.has('24')) {
      return '09:00–09:00 (24 Saat)';
    }
    return `E.S./YSP: ${day.splitModeES_YSP} | SRC: ${day.splitModeSRC}`;
  };

  assignments.forEach((day, idx) => {
    const r = dailyRoleSheet.getRow(4 + idx);
    const dayLong = getDayOfWeekTR(day.date, true);
    const isWeekend = dayLong === 'Cumartesi' || dayLong === 'Pazar';
    const holidayName = getTurkishOfficialHolidayName(day.date);
    const hasSplit = day.es.length > 1 || day.ysp.length > 1 || day.src.length > 1;

    r.values = [
      `${day.dayOfMonth} ${monthNameTR} ${year}`,
      holidayName ? `${dayLong}\n(${holidayName})` : dayLong,
      formatExcelRoleCell(day.es),
      formatExcelRoleCell(day.ysp),
      formatExcelRoleCell(day.src),
      formatExcelShiftHoursSummary(day),
    ];
    r.height = hasSplit ? 50 : 32;

    const dateBg = holidayName ? 'FFBAE6FD' : isWeekend ? 'FFFEF08A' : 'FFFFFFFF';
    const fills = [dateBg, dateBg, 'FFE0F2FE', 'FFDCFCE7', 'FFFFEDD5', 'FFFFFFFF'];
    const fonts = ['FF0F172A', 'FF1E293B', 'FF0C4A6E', 'FF14532D', 'FF7C2D12', 'FF334155'];

    for (let c = 1; c <= 6; c++) {
      applyCellStyles(r.getCell(c), 'EMPTY', {
        fillArgb: fills[c - 1],
        fontArgb: fonts[c - 1],
        bold: c === 1 || (c >= 3 && c <= 5),
        fontSize: c >= 3 && c <= 5 ? 10 : 9.5,
        horizontal: 'center',
      });
    }
  });

  return workbook;
}

/**
 * Converts Turkish characters in month names for clean cross-platform file names
 * e.g. "Kasım" -> "Kasim", "Şubat" -> "Subat"
 */
function toSafeFileSlug(text: string): string {
  const map: Record<string, string> = {
    ç: 'c',
    Ç: 'C',
    ğ: 'g',
    Ğ: 'G',
    ı: 'i',
    İ: 'I',
    ö: 'o',
    Ö: 'O',
    ş: 's',
    Ş: 'S',
    ü: 'u',
    Ü: 'U',
  };
  return text
    .split('')
    .map((ch) => map[ch] || ch)
    .join('')
    .replace(/[^a-zA-Z0-9_-]/g, '');
}

/**
 * Downloads the generated `.xlsx` file (`UlusNobet-<Ay>-<Yil>.xlsx`).
 */
export async function exportScheduleToExcel(
  assignments: DailyAssignment[],
  summaries: PersonMonthlySummary[],
  data: StationWorkspaceData
): Promise<void> {
  const { year, month } = data.settings;
  const monthNameTR = TURKISH_MONTHS[month - 1] || 'Ay';
  const safeMonth = toSafeFileSlug(monthNameTR);

  const workbook = await createMonthlyExcel(assignments, summaries, data);
  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `UlusNobet-${safeMonth}-${year}.xlsx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function generateScheduleExcelBuffer(
  assignments: DailyAssignment[],
  summaries: PersonMonthlySummary[],
  data: StationWorkspaceData
): Promise<ArrayBuffer> {
  const workbook = await createMonthlyExcel(assignments, summaries, data);
  const buf = await workbook.xlsx.writeBuffer();
  return buf as ArrayBuffer;
}

export interface UserTemplateExportResult {
  sheetName: string;
  matchedCount: number;
  matchedNames: string[];
  unmatchedRows: Array<{ row: number; rawName: string }>;
  outputFileName: string;
  summaryCellsFilledCount?: number;
  srcLegendDetected?: boolean;
  summaryCreatedOrCloned?: boolean;
}

/**
 * Returns the ExcelJS library instance (prefers CDN window.ExcelJS if loaded, falls back to bundled ExcelJS).
 */
function getExcelJSRuntime(): typeof ExcelJS {
  if (typeof window !== 'undefined') {
    const winExcel = (window as unknown as { ExcelJS?: typeof ExcelJS }).ExcelJS;
    if (winExcel && typeof winExcel.Workbook === 'function') {
      return winExcel;
    }
  }
  return ExcelJS;
}

/**
 * Extracts plain text from an ExcelJS cell value (supports string, richText, formula result, number).
 */
function extractCellText(cell: ExcelJS.Cell): string {
  const val = cell.value;
  if (val === null || val === undefined) return '';
  if (typeof val === 'string') return val;
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  if (typeof val === 'object') {
    if ('richText' in val && Array.isArray(val.richText)) {
      return val.richText.map((part) => part.text || '').join('');
    }
    if ('result' in val && val.result !== undefined && val.result !== null) {
      return String(val.result);
    }
    if ('text' in val && typeof (val as { text?: string }).text === 'string') {
      return (val as { text: string }).text;
    }
  }
  return String(val);
}

/**
 * Turkish-character & case-insensitive name normalizer for matching personnel names
 * between the uploaded Excel sheet (`B3:B10`, `B15:B17`, and summary boxes) and `data.personnel`.
 */
export function normalizePersonnelNameTR(raw: string): string {
  let cleaned = raw
    .replace(/\s*\([^)]*\)/g, ' ') // Strip all parentheticals like "(7N)", "(SRC)", "(176)"
    .replace(/\s*\[[^\]]*\]/g, ' ') // Strip bracketed tags like "[SRC]"
    .trim();

  // If a cell contains "Personel Adı 9n+12", "Personel Adı 7n", "Personel Adı 168 saat", strip the trailing value part
  const nameWithValueMatch = cleaned.match(
    /^([a-zA-ZçğıöşüÇĞİÖŞÜ.\s]{3,}?)\s*[-:=]?\s*\d+\s*(?:n(?:\s*\+\s*\d+)?|saat|s|gün|gun)?\s*$/i
  );
  if (nameWithValueMatch) {
    cleaned = nameWithValueMatch[1];
  }

  return cleaned
    .replace(/İ/g, 'i')
    .replace(/I/g, 'i')
    .replace(/ı/g, 'i')
    .toLocaleLowerCase('tr-TR')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ı/g, 'i')
    .replace(/i̇/g, 'i')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const PERSONNEL_TITLE_NOISE_TOKENS = new Set([
  'att',
  'aabt',
  'src',
  'ysp',
  'es',
  'prm',
  'paramedik',
  'sofor',
  'surucu',
  'isci',
  'saglikci',
  'modul',
  '4',
]);

function stripRoleTitleTokensForMatch(norm: string): string {
  const tokens = norm.split(' ').filter(Boolean);
  const filtered = tokens.filter((t) => !PERSONNEL_TITLE_NOISE_TOKENS.has(t));
  return filtered.length > 0 ? filtered.join(' ') : norm;
}

function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const dp: number[] = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = tmp;
    }
  }
  return dp[b.length];
}

function areTokensFuzzyEqual(a: string, b: string): boolean {
  if (a === b) return true;
  if (a.length >= 4 && b.length >= 4 && Math.abs(a.length - b.length) <= 1) {
    return levenshteinDistance(a, b) <= 1;
  }
  return false;
}

/**
 * Matches a raw name from the Excel sheet against `statsList` with Turkish normalization,
 * title/parenthesis stripping, multi-word middle-name tolerance, reversed-order support,
 * and unambiguous 1-character typo tolerance (e.g. "Burak Samet Çakır" <-> "Burak Samed Çakır").
 */
function findMatchingPersonStat(
  rawExcelName: string,
  statsList: CalculatedPersonnelStatistics[],
  usedPersonIds?: Set<string>
): CalculatedPersonnelStatistics | null {
  const trimmed = rawExcelName.trim();
  if (!trimmed) return null;

  // Pure numbers or shift codes like "7n", "9n+12", "12G", "168" are never person names
  if (
    /^-?\d+([.,]\d+)?$/.test(trimmed) ||
    /^\d+\s*n(\s*\+\s*\d+)?$/i.test(trimmed) ||
    /^12g$/i.test(trimmed)
  ) {
    return null;
  }

  const cleanedRaw = trimmed.replace(/^\s*\d+\s*[-.)]\s*/, '').trim();
  const normExcelRaw = normalizePersonnelNameTR(cleanedRaw);
  const normExcel = stripRoleTitleTokensForMatch(normExcelRaw);
  if (!normExcel || normExcel.length < 2) return null;

  const availableStats = statsList.filter((st) => !usedPersonIds?.has(st.person.id));
  if (availableStats.length === 0) return null;

  const preparedStats = availableStats.map((st) => {
    const pNormRaw = normalizePersonnelNameTR(st.person.name);
    const pNorm = stripRoleTitleTokensForMatch(pNormRaw);
    return {
      st,
      pNormRaw,
      pNorm,
      pTokens: pNorm.split(' ').filter(Boolean),
      pCompact: pNorm.replace(/\s+/g, ''),
    };
  });

  // 1. Exact normalized match (raw or role-stripped)
  for (const item of preparedStats) {
    if (item.pNormRaw === normExcelRaw || item.pNorm === normExcel) {
      return item.st;
    }
  }

  // 1b. Compact (no-space) exact match (e.g. "HasanYETİM" <-> "Hasan YETİM")
  const excelCompact = normExcel.replace(/\s+/g, '');
  if (excelCompact.length >= 5) {
    const compactMatches = preparedStats.filter((item) => item.pCompact === excelCompact);
    if (compactMatches.length === 1) {
      return compactMatches[0].st;
    }
  }

  const excelTokens = normExcel.split(' ').filter(Boolean);

  // 2. First + Last token match (normal order OR reversed order "SOYAD AD", or initial + last name)
  if (excelTokens.length >= 2) {
    const excelFirst = excelTokens[0];
    const excelLast = excelTokens[excelTokens.length - 1];
    for (const item of preparedStats) {
      if (item.pTokens.length >= 2) {
        const pFirst = item.pTokens[0];
        const pLast = item.pTokens[item.pTokens.length - 1];
        if (excelFirst === pFirst && excelLast === pLast) {
          return item.st;
        }
        if (excelFirst === pLast && excelLast === pFirst) {
          return item.st;
        }
        if (excelFirst.length === 1 && pFirst.startsWith(excelFirst) && excelLast === pLast) {
          return item.st;
        }
      }
    }

    // 2b. Subset token match: all tokens of shorter name appear in longer name
    // (handles "Samed Çakır" or "Burak Samed" matching "Burak Samed Çakır")
    const subsetMatches = preparedStats.filter((item) => {
      if (item.pTokens.length < 2) return false;
      const [shorter, longer] =
        excelTokens.length <= item.pTokens.length
          ? [excelTokens, item.pTokens]
          : [item.pTokens, excelTokens];
      return shorter.every((tok) => longer.includes(tok));
    });
    if (subsetMatches.length === 1) {
      return subsetMatches[0].st;
    }

    // 2c. Fuzzy token-by-token match (handles 1-char typo like "Burak Samet Çakır" <-> "Burak Samed Çakır")
    const fuzzyTokenMatches = preparedStats.filter((item) => {
      if (item.pTokens.length < 2) return false;
      const [shorter, longer] =
        excelTokens.length <= item.pTokens.length
          ? [excelTokens, item.pTokens]
          : [item.pTokens, excelTokens];
      const usedIdx = new Set<number>();
      return shorter.every((tok) => {
        const matchIdx = longer.findIndex(
          (lTok, idx) => !usedIdx.has(idx) && areTokensFuzzyEqual(tok, lTok)
        );
        if (matchIdx === -1) return false;
        usedIdx.add(matchIdx);
        return true;
      });
    });
    if (fuzzyTokenMatches.length === 1) {
      return fuzzyTokenMatches[0].st;
    }
  }

  // 3. Unique single-token match (e.g., first name only or last name only inside small summary boxes)
  if (excelTokens.length === 1 && excelTokens[0].length >= 3) {
    const token = excelTokens[0];
    const candidates = preparedStats.filter((item) => item.pTokens.includes(token));
    if (candidates.length === 1) {
      return candidates[0].st;
    }
  }

  // 4. Substring fallback if at least 5 chars and unambiguous
  if (normExcel.length >= 5) {
    const subCandidates = preparedStats.filter(
      (item) => item.pNorm.includes(normExcel) || normExcel.includes(item.pNorm)
    );
    if (subCandidates.length === 1) {
      return subCandidates[0].st;
    }
  }

  // 5. Overall compact Levenshtein fallback (<= 2 edits for >= 8 char full names, unambiguous)
  if (excelCompact.length >= 8) {
    const maxDist = excelCompact.length >= 11 ? 2 : 1;
    const distMatches = preparedStats.filter(
      (item) =>
        Math.abs(item.pCompact.length - excelCompact.length) <= maxDist &&
        levenshteinDistance(item.pCompact, excelCompact) <= maxDist
    );
    if (distMatches.length === 1) {
      return distMatches[0].st;
    }
  }

  return null;
}

/**
 * Formats the shift count for the `Nöbet Sayısı` summary box:
 * Returns the number of worked days (`st.totalShiftCount` — çalıştığı gün sayısı).
 */
function formatPersonShiftSummaryForExcel(st: CalculatedPersonnelStatistics): number {
  return st.totalShiftCount;
}

type SummaryMetricType =
  | 'EVERY_OTHER'      // Günaşırı
  | 'REQUIRED_HOURS'   // Mesai Karşılığı (aylık çalışması gereken süre, örn. 168, 136)
  | 'OVERTIME_HOURS'   // Fazla Mesai
  | 'SHIFT_COUNT'      // Nöbet Sayısı (çalıştığı gün sayısı)
  | 'ACTUAL_HOURS'     // Gerçekleşen / Çalışılan Saat (varsa)
  | 'SHIFT_16_COUNT'   // 16 Saatlik Mesai / Nöbet Sayısı (varsa)
  | 'SHIFT_12_COUNT'   // 12 Saatlik Mesai / Nöbet Sayısı (varsa)
  | 'SHIFT_8_COUNT'    // 8 Saatlik Mesai / Nöbet Sayısı (varsa)
  | 'LEAVE_DAYS'       // Yıllık İzin Gün (varsa)
  | 'TRAINING_DAYS';   // Eğitim Gün (varsa)

/**
 * Checks whether a normalized text matches any of the 9 legend icon labels.
 */
function isKnownLegendLabelNormalized(norm: string, rawText = ''): boolean {
  if (!norm) return false;
  if (
    norm.includes('nobet istegi') ||
    norm.includes('nobet istek') ||
    norm.includes('calismama iste') ||
    norm.includes('ozel iste') ||
    norm.includes('nobet istemiyor') ||
    norm.includes('yazilamaz') ||
    norm.includes('src nobet') ||
    norm.includes('surucu nobet') ||
    norm.includes('sofor nobet') ||
    norm.includes('saglikci nobet') ||
    norm.includes('saglik nobet') ||
    norm.includes('hafta sonu') ||
    norm.includes('haftasonu') ||
    norm.includes('bayram')
  ) {
    return true;
  }
  const lowerTrim = rawText.trim().toLocaleLowerCase('tr-TR');
  if (
    lowerTrim.startsWith('i -') ||
    lowerTrim.startsWith('i —') ||
    lowerTrim.startsWith('e -') ||
    lowerTrim.startsWith('e —') ||
    lowerTrim.startsWith('x -') ||
    lowerTrim.startsWith('x —') ||
    lowerTrim.startsWith('12g -') ||
    lowerTrim.startsWith('12g —')
  ) {
    return true;
  }
  return false;
}

/**
 * Classifies a section/column/row header text into one of the summary metric types:
 * - Günaşırı -> 'EVERY_OTHER' (`everyOtherCount`)
 * - Fazla Mesai -> 'OVERTIME_HOURS' (`overtimeHours`)
 * - Mesai Karşılığı / Çalışması Gereken Saat -> 'REQUIRED_HOURS' (`requiredHours`, örn. 168, 136)
 * - Nöbet Sayısı -> 'SHIFT_COUNT' (`totalShiftCount` = çalıştığı gün sayısı)
 * - Gerçekleşen / Fiili Çalışılan Saat -> 'ACTUAL_HOURS' (`actualHours`)
 * - 16 Saatlik Mesai / Nöbet -> 'SHIFT_16_COUNT' (`shift16Count`)
 * - 12 Saatlik Mesai / Nöbet -> 'SHIFT_12_COUNT' (`day12Count + night12Count`)
 * - 8 Saatlik Mesai / Nöbet -> 'SHIFT_8_COUNT' (`shift8Count`)
 */
export function classifySummaryMetricHeader(rawText: string): SummaryMetricType | null {
  const norm = normalizePersonnelNameTR(rawText);
  if (!norm || norm.length > 55) return null;

  // Exclude sheet main titles and legend descriptions
  if (
    norm.includes('nobet listesi') ||
    norm.includes('aciklama') ||
    norm.includes('aylik nobet ve mesai') ||
    norm.includes('ay sonu nobet') ||
    norm.includes('ay sonu ozet') ||
    norm.includes('nobet ve mesai ozet') ||
    norm.includes('personel ozet') ||
    isKnownLegendLabelNormalized(norm, rawText)
  ) {
    return null;
  }

  // 1. Günaşırı
  if (norm.includes('gunasiri') || norm.includes('gun asiri')) {
    return 'EVERY_OTHER';
  }

  // 2. Fazla Mesai (must be checked BEFORE "mesai karşılığı" / "mesai")
  if (
    norm.includes('fazla mesai') ||
    norm.includes('fazla calisma') ||
    norm === 'fm'
  ) {
    return 'OVERTIME_HOURS';
  }

  // 3. Partial shift counts (16 Saat, 12 Saat, 8 Saat) — must be checked BEFORE generic "mesai" / "nöbet"
  if (
    norm.includes('16 saat') ||
    norm.includes('16s nobet') ||
    norm.includes('16s mesai') ||
    norm === '16s' ||
    norm === '16 saatlik'
  ) {
    return 'SHIFT_16_COUNT';
  }

  if (
    norm.includes('12 saat') ||
    norm.includes('12s nobet') ||
    norm.includes('12s mesai') ||
    norm.includes('12 gunduz') ||
    norm.includes('12 gece') ||
    norm === '12s' ||
    norm === '12g' ||
    norm === '12 saatlik'
  ) {
    return 'SHIFT_12_COUNT';
  }

  if (
    norm.includes('8 saat') ||
    norm.includes('8s nobet') ||
    norm.includes('8s mesai') ||
    norm === '8s' ||
    norm === '8 saatlik'
  ) {
    return 'SHIFT_8_COUNT';
  }

  // 4. Mesai Karşılığı / Aylık Çalışması Gereken Süre (örn. 168, 136)
  if (
    norm.includes('mesai karsiligi') ||
    norm.includes('mesai karsilik') ||
    norm.includes('calismasi gereken') ||
    norm.includes('gereken saat') ||
    norm.includes('gereken mesai') ||
    norm.includes('hedef saat') ||
    norm.includes('hedef mesai') ||
    norm.includes('normal mesai') ||
    norm.includes('aylik mesai') ||
    norm.includes('mesai saati') ||
    norm === 'mesai'
  ) {
    return 'REQUIRED_HOURS';
  }

  // 5. Gerçekleşen / Fiilen Çalışılan Saat (if a separate column exists)
  if (
    norm.includes('gerceklesen saat') ||
    norm.includes('gerceklesen mesai') ||
    norm.includes('calistigi sure') ||
    norm.includes('calisilan sure') ||
    norm.includes('calisilan saat') ||
    norm.includes('toplam saat') ||
    norm.includes('toplam mesai') ||
    norm === 'calisma suresi' ||
    norm === 'calistigi saat'
  ) {
    return 'ACTUAL_HOURS';
  }

  // 6. Nöbet Sayısı (Çalıştığı Gün Sayısı)
  if (
    norm.includes('nobet sayisi') ||
    norm.includes('nobet adedi') ||
    norm.includes('toplam nobet') ||
    norm.includes('tutulan nobet') ||
    norm.includes('calistigi gun') ||
    norm.includes('calisilan gun') ||
    norm.includes('24 saat nobet') ||
    norm === 'nobet'
  ) {
    // Exclude legend item "24 - NÖBET" or "24 NÖBET"
    if (norm.startsWith('24 ') && !norm.includes('saat') && !norm.includes('sayisi')) {
      return null;
    }
    return 'SHIFT_COUNT';
  }

  // 7. İzin / Eğitim columns in summary tables (exclude legend items like "i yillik izin" / "e egitim")
  if (
    (norm === 'izin' || norm === 'izin gun' || norm === 'yillik izin') &&
    !rawText.trim().toLocaleLowerCase('tr-TR').startsWith('i -') &&
    !rawText.trim().toLocaleLowerCase('tr-TR').startsWith('i —')
  ) {
    return 'LEAVE_DAYS';
  }
  if (
    (norm === 'egitim' || norm === 'egitim gun') &&
    !rawText.trim().toLocaleLowerCase('tr-TR').startsWith('e -') &&
    !rawText.trim().toLocaleLowerCase('tr-TR').startsWith('e —')
  ) {
    return 'TRAINING_DAYS';
  }

  return null;
}

function getMetricValueForPerson(
  st: CalculatedPersonnelStatistics,
  metric: SummaryMetricType
): number | string {
  switch (metric) {
    case 'EVERY_OTHER':
      return st.everyOtherCount;
    case 'REQUIRED_HOURS':
      return st.requiredHours;
    case 'OVERTIME_HOURS':
      return st.overtimeHours;
    case 'SHIFT_COUNT':
      return formatPersonShiftSummaryForExcel(st);
    case 'ACTUAL_HOURS':
      return st.actualHours;
    case 'SHIFT_16_COUNT':
      return st.shift16Count;
    case 'SHIFT_12_COUNT':
      return st.day12Count + st.night12Count;
    case 'SHIFT_8_COUNT':
      return st.shift8Count;
    case 'LEAVE_DAYS':
      return st.leaveDayCount;
    case 'TRAINING_DAYS':
      return st.trainingDayCount;
  }
}

interface CellSpan {
  masterAddress: string;
  startRow: number;
  endRow: number;
  startCol: number;
  endCol: number;
}

/**
 * Returns the master cell for `(row, col)` if `(row, col)` is part of a merged range.
 */
function getMasterCell(sheet: ExcelJS.Worksheet, row: number, col: number): ExcelJS.Cell {
  const cell = sheet.getCell(row, col);
  if (cell.isMerged && cell.master) {
    return cell.master;
  }
  return cell;
}

/**
 * Builds a map from master cell address to its `(startRow, endRow, startCol, endCol)` span.
 */
function getCellSpanMap(sheet: ExcelJS.Worksheet, maxRow: number, maxCol: number): Map<string, CellSpan> {
  const map = new Map<string, CellSpan>();
  for (let r = 1; r <= maxRow; r++) {
    for (let c = 1; c <= maxCol; c++) {
      const cell = sheet.getCell(r, c);
      const master = cell.isMerged && cell.master ? cell.master : cell;
      const addr = master.address;
      const existing = map.get(addr);
      if (!existing) {
        map.set(addr, {
          masterAddress: addr,
          startRow: r,
          endRow: r,
          startCol: c,
          endCol: c,
        });
      } else {
        if (r < existing.startRow) existing.startRow = r;
        if (r > existing.endRow) existing.endRow = r;
        if (c < existing.startCol) existing.startCol = c;
        if (c > existing.endCol) existing.endCol = c;
      }
    }
  }
  return map;
}

function getSpanForCell(
  sheet: ExcelJS.Worksheet,
  spanMap: Map<string, CellSpan>,
  row: number,
  col: number
): CellSpan {
  const master = getMasterCell(sheet, row, col);
  return (
    spanMap.get(master.address) || {
      masterAddress: master.address,
      startRow: row,
      endRow: row,
      startCol: col,
      endCol: col,
    }
  );
}

function hasVisibleBoxBorder(cell: ExcelJS.Cell): boolean {
  const b = cell.style?.border;
  if (!b) return false;
  return Boolean(b.top?.style || b.bottom?.style || b.left?.style || b.right?.style);
}

/**
 * Checks whether a candidate cell is inside the main daily schedule grid,
 * which must NEVER be overwritten by summary box values.
 */
function isInsideMainDayGrid(
  row: number,
  col: number,
  lastDayCol = 32,
  mainGridLastRow = 19
): boolean {
  const effectiveLastRow = Math.max(19, mainGridLastRow);
  if (col >= 3 && col <= lastDayCol) {
    if (row >= 1 && row <= effectiveLastRow) {
      return true;
    }
  }
  if (col <= 2 && row >= 2 && row <= effectiveLastRow) {
    return true;
  }
  return false;
}

/**
 * Checks whether a target cell is safe to write a summary value into
 * (not inside the main day grid, and does not contain a person name, metric header, or legend label).
 */
function isSafeSummaryValueTarget(
  cell: ExcelJS.Cell,
  statsList: CalculatedPersonnelStatistics[],
  spanMap: Map<string, CellSpan>,
  lastDayCol = 32,
  mainGridLastRow = 19
): boolean {
  const master = cell.isMerged && cell.master ? cell.master : cell;
  const span = spanMap.get(master.address);
  const r = span ? span.startRow : Number(master.row);
  const c = span ? span.startCol : Number(master.col);

  if (isInsideMainDayGrid(r, c, lastDayCol, mainGridLastRow)) return false;

  const rawText = extractCellText(master).trim();
  if (!rawText) return true;

  // If the cell already holds a number, numeric string, or shift count string like "7n", "9n+12", "168 saat"
  const numericCleaned = rawText.replace(/\s*(saat|s|n|nöbet|nobet|gün|gun)\s*$/i, '').trim();
  if (
    /^-?\d+([.,]\d+)?$/.test(numericCleaned) ||
    /^\d+\s*n(\s*\+\s*\d+)?$/i.test(rawText)
  ) {
    return true;
  }

  // Never overwrite a metric header cell or a person name cell
  if (classifySummaryMetricHeader(rawText) !== null) return false;
  if (findMatchingPersonStat(rawText, statsList) !== null) return false;

  // Never overwrite known legend codes/labels
  const norm = normalizePersonnelNameTR(rawText);
  if (
    norm === 'i' ||
    norm === 'e' ||
    norm === 'x' ||
    norm === '12g' ||
    norm.includes('yillik izin') ||
    norm.includes('egitim') ||
    isKnownLegendLabelNormalized(norm, rawText)
  ) {
    return false;
  }

  return false;
}

/**
 * Checks whether a cell text is a summary/legend section boundary header below the main schedule.
 */
function isSummaryOrLegendBoundaryHeader(rawText: string): boolean {
  const norm = normalizePersonnelNameTR(rawText);
  if (!norm) return false;
  if (
    norm.includes('aylik nobet ve mesai') ||
    norm.includes('nobet ve mesai ozet') ||
    norm.includes('ay sonu nobet') ||
    norm.includes('ay sonu ozet') ||
    norm.includes('mesai ozet') ||
    norm.includes('personel ozet') ||
    norm.includes('aylik ozet') ||
    norm.includes('ozet tablo') ||
    norm.includes('aciklama') ||
    isKnownLegendLabelNormalized(norm, rawText)
  ) {
    return true;
  }
  return classifySummaryMetricHeader(rawText) !== null;
}

/**
 * Scans the target month worksheet for all summary sections/columns:
 * - **Günaşırı** (`everyOtherCount`)
 * - **Mesai Karşılığı** (`requiredHours` — aylık çalışması gereken süre, örn. 168, 136)
 * - **Fazla Mesai** (`overtimeHours`)
 * - **Nöbet Sayısı** (`totalShiftCount` — çalıştığı gün sayısı)
 * - **Çalışılan Saat** (`actualHours`), **16 Saat** (`shift16Count`), **12 Saat** (`day12Count + night12Count`), **8 Saat** (`shift8Count`), **İzin**, **Eğitim** (varsa)
 */
function populateSummarySectionsInSheet(
  sheet: ExcelJS.Worksheet,
  statsList: CalculatedPersonnelStatistics[],
  daysInMonth = 30,
  matchedMainRows?: Set<number>,
  mainGridLastRow = 19
): number {
  const lastDayCol = daysInMonth + 2;
  const effectiveMainLastRow = Math.max(19, mainGridLastRow);
  const maxRow = Math.min(Math.max(sheet.rowCount || 70, 70), 160);
  const maxCol = Math.min(Math.max(sheet.columnCount || 45, 45), 80);
  const spanMap = getCellSpanMap(sheet, maxRow, maxCol);

  interface MetricHeaderCellInfo {
    metric: SummaryMetricType;
    span: CellSpan;
    rawText: string;
  }

  interface PersonCellInfo {
    stat: CalculatedPersonnelStatistics;
    span: CellSpan;
    rawText: string;
    isMainScheduleRow: boolean;
  }

  const metricHeaders: MetricHeaderCellInfo[] = [];
  const personCells: PersonCellInfo[] = [];
  const visitedMasters = new Set<string>();

  for (let r = 1; r <= maxRow; r++) {
    for (let c = 1; c <= maxCol; c++) {
      const master = getMasterCell(sheet, r, c);
      if (visitedMasters.has(master.address)) continue;
      visitedMasters.add(master.address);

      const span = getSpanForCell(sheet, spanMap, r, c);
      // Skip day cells inside the main day grid
      if (
        span.startCol >= 3 &&
        span.endCol <= lastDayCol &&
        span.startRow >= 3 &&
        span.endRow <= effectiveMainLastRow
      ) {
        continue;
      }

      const rawText = extractCellText(master).trim();
      if (!rawText) continue;

      const metric = classifySummaryMetricHeader(rawText);
      if (metric) {
        metricHeaders.push({ metric, span, rawText });
        continue;
      }

      const matchedStat = findMatchingPersonStat(rawText, statsList);
      if (matchedStat) {
        const isMainScheduleRow = matchedMainRows
          ? span.startCol <= 2 && matchedMainRows.has(span.startRow)
          : span.startCol <= 2 && span.startRow >= 3 && span.startRow <= effectiveMainLastRow;
        personCells.push({
          stat: matchedStat,
          span,
          rawText,
          isMainScheduleRow,
        });
      }
    }
  }

  if (metricHeaders.length === 0) {
    return 0;
  }

  const writtenAddresses = new Set<string>();
  const handledPersonAddresses = new Set<string>();
  const handledMetricAddresses = new Set<string>();
  let filledCount = 0;

  const writeSummaryValue = (targetCell: ExcelJS.Cell, value: number | string): boolean => {
    const master = targetCell.isMerged && targetCell.master ? targetCell.master : targetCell;
    if (writtenAddresses.has(master.address)) {
      return false;
    }
    if (!isSafeSummaryValueTarget(master, statsList, spanMap, lastDayCol, effectiveMainLastRow)) {
      return false;
    }
    // Preserve 100% of existing cell style (borders, fill, font, alignment); only set value
    master.value = value;
    writtenAddresses.add(master.address);
    filledCount++;
    return true;
  };

  // Helper: check if another metric header lies strictly between two rows/cols
  const hasOtherMetricBetweenRows = (
    colStart: number,
    colEnd: number,
    r1: number,
    r2: number,
    currentHeader: MetricHeaderCellInfo
  ): boolean => {
    const minR = Math.min(r1, r2);
    const maxR = Math.max(r1, r2);
    return metricHeaders.some(
      (other) =>
        other !== currentHeader &&
        other.span.startRow > minR &&
        other.span.startRow < maxR &&
        other.span.startCol <= colEnd + 1 &&
        other.span.endCol >= colStart - 1
    );
  };

  // ============================================================================
  // CASE 1: Right-side summary columns on the main schedule rows (col >= lastDayCol + 1)
  // ============================================================================
  for (const mh of metricHeaders) {
    if (mh.span.startCol >= lastDayCol + 1 && mh.span.startRow <= effectiveMainLastRow) {
      let wroteAny = false;
      for (const pc of personCells) {
        if (!pc.isMainScheduleRow) continue;
        if (pc.span.startRow > mh.span.endRow) {
          const target = getMasterCell(sheet, pc.span.startRow, mh.span.startCol);
          if (writeSummaryValue(target, getMetricValueForPerson(pc.stat, mh.metric))) {
            wroteAny = true;
          }
        }
      }
      if (wroteAny) {
        handledMetricAddresses.add(mh.span.masterAddress);
      }
    }
  }

  const nonMainPersonCells = personCells.filter((p) => !p.isMainScheduleRow);

  // ============================================================================
  // CASE 2 (STANDARD MULTI-COLUMN TABLE FIRST):
  // Shared Summary Table below the schedule: Person names in a left column,
  // >= 2 distinct metric column headers across the same header row to the right,
  // with NO person names directly beneath those metric columns.
  // ============================================================================
  const multiColTableHandledMetrics = new Set<string>();
  const multiColTableHandledPersons = new Set<string>();

  for (const mh of metricHeaders) {
    if (handledMetricAddresses.has(mh.span.masterAddress)) continue;

    // Count sibling metric headers on the same row band that have NO person cells directly below them
    const siblingHeadersOnSameRow = metricHeaders.filter(
      (other) =>
        !handledMetricAddresses.has(other.span.masterAddress) &&
        Math.abs(other.span.startRow - mh.span.startRow) <= 1 &&
        !nonMainPersonCells.some(
          (pc) =>
            pc.span.startRow > other.span.endRow &&
            pc.span.startRow <= other.span.endRow + 25 &&
            pc.span.startCol <= other.span.endCol &&
            pc.span.endCol >= other.span.startCol
        )
    );
    if (siblingHeadersOnSameRow.length < 2) continue;

    const hasPersonInSameColBelow = nonMainPersonCells.some(
      (pc) =>
        pc.span.startRow > mh.span.endRow &&
        pc.span.startRow <= mh.span.endRow + 25 &&
        pc.span.startCol <= mh.span.endCol &&
        pc.span.endCol >= mh.span.startCol
    );
    if (hasPersonInSameColBelow) continue;

    let wroteInTable = false;
    for (const pc of nonMainPersonCells) {
      const rowDiff = pc.span.startRow - mh.span.endRow;
      if (rowDiff >= 1 && rowDiff <= 25 && pc.span.endCol < mh.span.startCol) {
        const hasCloserPersonInRow = nonMainPersonCells.some(
          (other) =>
            other !== pc &&
            other.span.startRow === pc.span.startRow &&
            other.span.startCol > pc.span.startCol &&
            other.span.endCol < mh.span.startCol
        );
        const isPersonUnderAnotherMetric = metricHeaders.some(
          (other) =>
            other !== mh &&
            pc.span.startRow > other.span.endRow &&
            pc.span.startRow <= other.span.endRow + 25 &&
            pc.span.startCol <= other.span.endCol &&
            pc.span.endCol >= other.span.startCol
        );
        if (!hasCloserPersonInRow && !isPersonUnderAnotherMetric) {
          const target = getMasterCell(sheet, pc.span.startRow, mh.span.startCol);
          if (writeSummaryValue(target, getMetricValueForPerson(pc.stat, mh.metric))) {
            wroteInTable = true;
            multiColTableHandledPersons.add(pc.span.masterAddress);
          }
        }
      }
    }
    if (wroteInTable) {
      multiColTableHandledMetrics.add(mh.span.masterAddress);
    }
  }

  for (const addr of multiColTableHandledMetrics) {
    handledMetricAddresses.add(addr);
  }
  for (const addr of multiColTableHandledPersons) {
    handledPersonAddresses.add(addr);
  }

  // ============================================================================
  // CASE 3: Separate Section Blocks per Metric (Personel personel ayrılmış kutucuklar)
  // Each metric header (Günaşırı, Mesai Karşılığı, Fazla Mesai, Nöbet Sayısı) has a list/grid
  // of personnel names underneath it, and each person has an adjacent value box (or single combined box).
  // ============================================================================
  for (const pc of nonMainPersonCells) {
    if (multiColTableHandledPersons.has(pc.span.masterAddress)) continue;

    const candidateSectionHeaders = metricHeaders.filter((mh) => {
      if (multiColTableHandledMetrics.has(mh.span.masterAddress)) return false;
      const rowDiff = pc.span.startRow - mh.span.endRow;
      if (rowDiff < 1 || rowDiff > 25) return false;

      // Person cell column should sit directly under this section header
      const colOverlap =
        pc.span.startCol >= mh.span.startCol && pc.span.startCol <= mh.span.endCol + 1;
      if (!colOverlap) return false;

      // Ensure no other metric header on the same header band is horizontally closer to `pc`
      const hasCloserHeaderOnSameBand = metricHeaders.some(
        (other) =>
          other !== mh &&
          Math.abs(other.span.startRow - mh.span.startRow) <= 2 &&
          other.span.startCol <= pc.span.endCol &&
          other.span.endCol >= pc.span.startCol &&
          Math.abs(pc.span.startCol - other.span.startCol) <
            Math.abs(pc.span.startCol - mh.span.startCol)
      );
      if (hasCloserHeaderOnSameBand) return false;

      if (
        hasOtherMetricBetweenRows(
          Math.min(mh.span.startCol, pc.span.startCol),
          Math.max(mh.span.endCol, pc.span.endCol),
          mh.span.endRow,
          pc.span.startRow,
          mh
        )
      ) {
        return false;
      }
      return true;
    });

    if (candidateSectionHeaders.length > 0) {
      candidateSectionHeaders.sort((a, b) => {
        const dColA = Math.abs(pc.span.startCol - a.span.startCol);
        const dColB = Math.abs(pc.span.startCol - b.span.startCol);
        if (dColA !== dColB) return dColA - dColB;
        return pc.span.startRow - a.span.endRow - (pc.span.startRow - b.span.endRow);
      });

      const ownerHeader = candidateSectionHeaders[0];
      const val = getMetricValueForPerson(pc.stat, ownerHeader.metric);

      const pcMaster = getMasterCell(sheet, pc.span.startRow, pc.span.startCol);
      const rightCol = pc.span.endCol + 1;
      const rightCellMaster = getMasterCell(sheet, pc.span.startRow, rightCol);
      const rightHasPerson = nonMainPersonCells.some(
        (other) => other.span.masterAddress === rightCellMaster.address
      );

      // Check whether `rightCellMaster` is a valid adjacent value box `[Personel | Kutucuk]`
      const rightIsDedicatedBox =
        !rightHasPerson &&
        isSafeSummaryValueTarget(rightCellMaster, statsList, spanMap, lastDayCol, effectiveMainLastRow) &&
        (pc.span.endCol < ownerHeader.span.endCol ||
          hasVisibleBoxBorder(rightCellMaster) ||
          hasCellFill(rightCellMaster) ||
          extractCellText(rightCellMaster).trim() !== '' ||
          !hasVisibleBoxBorder(pcMaster));

      let wrote = false;
      if (rightIsDedicatedBox) {
        let chosenRightTarget = rightCellMaster;
        if (!hasVisibleBoxBorder(rightCellMaster) && ownerHeader.span.endCol > rightCol) {
          for (let c = rightCol + 1; c <= ownerHeader.span.endCol + 1; c++) {
            const cand = getMasterCell(sheet, pc.span.startRow, c);
            if (
              hasVisibleBoxBorder(cand) &&
              isSafeSummaryValueTarget(cand, statsList, spanMap, lastDayCol, effectiveMainLastRow)
            ) {
              chosenRightTarget = cand;
              break;
            }
          }
        }
        wrote = writeSummaryValue(chosenRightTarget, val);
      } else {
        const belowCellMaster = getMasterCell(sheet, pc.span.endRow + 1, pc.span.startCol);
        const belowHasPerson = nonMainPersonCells.some(
          (other) => other.span.masterAddress === belowCellMaster.address
        );
        if (
          !belowHasPerson &&
          isSafeSummaryValueTarget(belowCellMaster, statsList, spanMap, lastDayCol, effectiveMainLastRow) &&
          (hasVisibleBoxBorder(belowCellMaster) ||
            hasCellFill(belowCellMaster) ||
            extractCellText(belowCellMaster).trim() !== '')
        ) {
          wrote = writeSummaryValue(belowCellMaster, val);
        } else if (!writtenAddresses.has(pcMaster.address)) {
          // Single-cell per person under the section header (e.g. "Muhammed Kaya 9")
          const baseNameMatch = pc.rawText.match(
            /^([a-zA-ZçğıöşüÇĞİÖŞÜ.\s]{3,}?)(?:\s*[-:=]?\s*\d+\s*(?:n(?:\s*\+\s*\d+)?|saat|s|gün|gun)?|\s*\([^)]*\))?\s*$/i
          );
          const cleanDisplayName = baseNameMatch
            ? baseNameMatch[1].trim()
            : pc.rawText.trim();
          pcMaster.value = `${cleanDisplayName} ${val}`;
          writtenAddresses.add(pcMaster.address);
          filledCount++;
          wrote = true;
        }
      }

      if (wrote) {
        handledPersonAddresses.add(pc.span.masterAddress);
        handledMetricAddresses.add(ownerHeader.span.masterAddress);
      }
    }
  }

  // ============================================================================
  // CASE 4: Remaining Single-Column Tables or Transposed Tables below the schedule
  // ============================================================================
  for (const mh of metricHeaders) {
    if (handledMetricAddresses.has(mh.span.masterAddress)) continue;

    // 4A. Single metric column to the right of person names
    const hasPersonInSameColBelow = nonMainPersonCells.some(
      (pc) =>
        pc.span.startRow > mh.span.endRow &&
        pc.span.startRow <= mh.span.endRow + 25 &&
        pc.span.startCol <= mh.span.endCol &&
        pc.span.endCol >= mh.span.startCol
    );

    if (!hasPersonInSameColBelow) {
      let wroteInTable = false;
      for (const pc of nonMainPersonCells) {
        if (handledPersonAddresses.has(pc.span.masterAddress)) continue;
        const rowDiff = pc.span.startRow - mh.span.endRow;
        if (rowDiff >= 1 && rowDiff <= 25 && pc.span.endCol < mh.span.startCol) {
          const hasCloserPersonInRow = nonMainPersonCells.some(
            (other) =>
              other !== pc &&
              other.span.startRow === pc.span.startRow &&
              other.span.startCol > pc.span.startCol &&
              other.span.endCol < mh.span.startCol
          );
          if (!hasCloserPersonInRow) {
            const target = getMasterCell(sheet, pc.span.startRow, mh.span.startCol);
            if (writeSummaryValue(target, getMetricValueForPerson(pc.stat, mh.metric))) {
              wroteInTable = true;
            }
          }
        }
      }
      if (wroteInTable) {
        handledMetricAddresses.add(mh.span.masterAddress);
        continue;
      }
    }

    // 4B. Transposed table: `mh` is a row header on the left, person names are column headers across the top
    const hasPersonInSameRowRight = nonMainPersonCells.some(
      (pc) =>
        pc.span.startCol > mh.span.endCol &&
        pc.span.startRow <= mh.span.endRow &&
        pc.span.endRow >= mh.span.startRow
    );

    if (!hasPersonInSameRowRight) {
      let wroteTransposed = false;
      for (const pc of nonMainPersonCells) {
        if (handledPersonAddresses.has(pc.span.masterAddress)) continue;
        const rowDiff = mh.span.startRow - pc.span.endRow;
        if (rowDiff >= 1 && rowDiff <= 12 && mh.span.endCol < pc.span.startCol) {
          const sameRowPersonCount = nonMainPersonCells.filter(
            (other) =>
              !handledPersonAddresses.has(other.span.masterAddress) &&
              other.span.startRow === pc.span.startRow
          ).length;
          if (sameRowPersonCount >= 2) {
            const target = getMasterCell(sheet, mh.span.startRow, pc.span.startCol);
            if (writeSummaryValue(target, getMetricValueForPerson(pc.stat, mh.metric))) {
              wroteTransposed = true;
            }
          }
        }
      }
      if (wroteTransposed) {
        handledMetricAddresses.add(mh.span.masterAddress);
      }
    }
  }

  // ============================================================================
  // CASE 5: Horizontal Section Header `[Bölüm Başlığı]` on the left, with `[Personel]`
  //         and `[Kutucuk]` arranged to its right on the same rows
  // ============================================================================
  for (const mh of metricHeaders) {
    if (handledMetricAddresses.has(mh.span.masterAddress)) continue;

    const rightSidePersons = nonMainPersonCells.filter(
      (pc) =>
        !handledPersonAddresses.has(pc.span.masterAddress) &&
        pc.span.startCol > mh.span.endCol &&
        pc.span.startCol <= mh.span.endCol + 16 &&
        pc.span.startRow >= mh.span.startRow &&
        pc.span.endRow <= mh.span.endRow + 4 &&
        !metricHeaders.some(
          (other) =>
            other !== mh &&
            other.span.startCol > mh.span.endCol &&
            other.span.startCol <= pc.span.startCol &&
            Math.abs(other.span.startRow - mh.span.startRow) <= 4
        )
    );

    if (rightSidePersons.length >= 2) {
      for (const pc of rightSidePersons) {
        const val = getMetricValueForPerson(pc.stat, mh.metric);
        const rightCell = getMasterCell(sheet, pc.span.startRow, pc.span.endCol + 1);
        const rightHasPerson = nonMainPersonCells.some(
          (other) => other.span.masterAddress === rightCell.address
        );
        if (
          !rightHasPerson &&
          isSafeSummaryValueTarget(rightCell, statsList, spanMap, lastDayCol, effectiveMainLastRow)
        ) {
          if (writeSummaryValue(rightCell, val)) {
            handledPersonAddresses.add(pc.span.masterAddress);
          }
        } else {
          const belowCell = getMasterCell(sheet, pc.span.endRow + 1, pc.span.startCol);
          if (
            isSafeSummaryValueTarget(belowCell, statsList, spanMap, lastDayCol, effectiveMainLastRow)
          ) {
            if (writeSummaryValue(belowCell, val)) {
              handledPersonAddresses.add(pc.span.masterAddress);
            }
          }
        }
      }
    }
  }

  // ============================================================================
  // CASE 6: Per-Person Mini-Card (Person Name is Card Header, 4 Metric Labels Inside Card)
  // ============================================================================
  for (const pc of nonMainPersonCells) {
    if (handledPersonAddresses.has(pc.span.masterAddress)) continue;
    const cardMetricsBelow = metricHeaders.filter(
      (mh) =>
        !handledMetricAddresses.has(mh.span.masterAddress) &&
        mh.span.startRow > pc.span.endRow &&
        mh.span.startRow <= pc.span.endRow + 6 &&
        mh.span.startCol >= pc.span.startCol - 1 &&
        mh.span.startCol <= pc.span.endCol + 1
    );
    const distinctMetrics = new Set(cardMetricsBelow.map((m) => m.metric));
    if (distinctMetrics.size >= 2) {
      for (const mh of cardMetricsBelow) {
        const target = getMasterCell(sheet, mh.span.startRow, mh.span.endCol + 1);
        writeSummaryValue(target, getMetricValueForPerson(pc.stat, mh.metric));
      }
    }
  }

  return filledCount;
}

/**
 * Ensures that if the prepared month has any 16-hour, 12-hour, or 8-hour shifts,
 * separate column(s) or summary block(s) showing how many of each (`16 Saat Mesai`,
 * `12 Saat Mesai`, `8 Saat Mesai`) each person worked are dynamically added to the
 * sheet's existing summary table/blocks whenever not already present.
 */
function ensureDynamicPartialShiftSummaryColumns(
  sheet: ExcelJS.Worksheet,
  statsList: CalculatedPersonnelStatistics[],
  daysInMonth = 30,
  matchedMainRows?: Set<number>,
  mainGridLastRow = 19
): number {
  const has16 = statsList.some((s) => s.shift16Count > 0);
  const has12 = statsList.some((s) => s.day12Count + s.night12Count > 0);
  const has8 = statsList.some((s) => s.shift8Count > 0);

  const requiredPartials: Array<{ metric: SummaryMetricType; label: string }> = [];
  if (has16) requiredPartials.push({ metric: 'SHIFT_16_COUNT', label: '16 Saat Mesai' });
  if (has12) requiredPartials.push({ metric: 'SHIFT_12_COUNT', label: '12 Saat Mesai' });
  if (has8) requiredPartials.push({ metric: 'SHIFT_8_COUNT', label: '8 Saat Mesai' });

  if (requiredPartials.length === 0) return 0;

  const lastDayCol = daysInMonth + 2;
  const effectiveMainLastRow = Math.max(19, mainGridLastRow);
  const maxRow = Math.min(Math.max(sheet.rowCount || 70, 70), 160);
  const maxCol = Math.min(Math.max(sheet.columnCount || 45, 45), 80);
  const spanMap = getCellSpanMap(sheet, maxRow, maxCol);

  interface MetricHeaderCellInfo {
    metric: SummaryMetricType;
    span: CellSpan;
    rawText: string;
  }

  interface PersonCellInfo {
    stat: CalculatedPersonnelStatistics;
    span: CellSpan;
    rawText: string;
    isMainScheduleRow: boolean;
  }

  const metricHeaders: MetricHeaderCellInfo[] = [];
  const personCells: PersonCellInfo[] = [];
  const visitedMasters = new Set<string>();

  for (let r = 1; r <= maxRow; r++) {
    for (let c = 1; c <= maxCol; c++) {
      const master = getMasterCell(sheet, r, c);
      if (visitedMasters.has(master.address)) continue;
      visitedMasters.add(master.address);

      const span = getSpanForCell(sheet, spanMap, r, c);
      if (
        span.startCol >= 3 &&
        span.endCol <= lastDayCol &&
        span.startRow >= 3 &&
        span.endRow <= effectiveMainLastRow
      ) {
        continue;
      }

      const rawText = extractCellText(master).trim();
      if (!rawText) continue;

      const metric = classifySummaryMetricHeader(rawText);
      if (metric) {
        metricHeaders.push({ metric, span, rawText });
        continue;
      }

      const matchedStat = findMatchingPersonStat(rawText, statsList);
      if (matchedStat) {
        const isMainScheduleRow = matchedMainRows
          ? span.startCol <= 2 && matchedMainRows.has(span.startRow)
          : span.startCol <= 2 && span.startRow >= 3 && span.startRow <= effectiveMainLastRow;
        personCells.push({
          stat: matchedStat,
          span,
          rawText,
          isMainScheduleRow,
        });
      }
    }
  }

  const existingMetrics = new Set<SummaryMetricType>(metricHeaders.map((m) => m.metric));
  const missingPartials = requiredPartials.filter((p) => !existingMetrics.has(p.metric));
  if (missingPartials.length === 0 || metricHeaders.length === 0) return 0;

  let addedCells = 0;
  const nonMainPersonCells = personCells.filter((p) => !p.isMainScheduleRow);

  // Check if the sheet uses CASE 1 (Right-side summary columns on the main schedule rows)
  const rightSideMainHeaders = metricHeaders.filter(
    (mh) => mh.span.startCol >= lastDayCol + 1 && mh.span.startRow <= effectiveMainLastRow
  );
  if (rightSideMainHeaders.length > 0 && nonMainPersonCells.length === 0) {
    const rightmostHeader = rightSideMainHeaders.reduce((a, b) =>
      b.span.endCol > a.span.endCol ? b : a
    );
    const colWidth = Math.max(1, rightmostHeader.span.endCol - rightmostHeader.span.startCol + 1);
    const mainPersons = personCells.filter((p) => p.isMainScheduleRow);
    let nextStartCol = rightmostHeader.span.endCol + 1;

    for (const part of missingPartials) {
      const startCol = nextStartCol;
      const endCol = startCol + colWidth - 1;
      nextStartCol = endCol + 1;

      const refHeaderMaster = getMasterCell(
        sheet,
        rightmostHeader.span.startRow,
        rightmostHeader.span.startCol
      );
      if (endCol > startCol || rightmostHeader.span.endRow > rightmostHeader.span.startRow) {
        try {
          sheet.mergeCells(
            rightmostHeader.span.startRow,
            startCol,
            rightmostHeader.span.endRow,
            endCol
          );
        } catch {
          // ignore
        }
      }
      for (let rr = rightmostHeader.span.startRow; rr <= rightmostHeader.span.endRow; rr++) {
        for (let cc = startCol; cc <= endCol; cc++) {
          if (refHeaderMaster.style) {
            sheet.getCell(rr, cc).style = JSON.parse(JSON.stringify(refHeaderMaster.style));
          }
        }
      }
      const newHCell = sheet.getCell(rightmostHeader.span.startRow, startCol);
      newHCell.value = part.label;

      for (const pc of mainPersons) {
        const refValCell = getMasterCell(sheet, pc.span.startRow, rightmostHeader.span.startCol);
        if (endCol > startCol) {
          try {
            sheet.mergeCells(pc.span.startRow, startCol, pc.span.startRow, endCol);
          } catch {
            // ignore
          }
        }
        for (let cc = startCol; cc <= endCol; cc++) {
          if (refValCell.style) {
            sheet.getCell(pc.span.startRow, cc).style = JSON.parse(
              JSON.stringify(refValCell.style)
            );
          }
        }
        const newVCell = sheet.getCell(pc.span.startRow, startCol);
        newVCell.value = getMetricValueForPerson(pc.stat, part.metric);
        addedCells++;
      }
    }
    return addedCells;
  }

  // Check if the sheet uses CASE 2 (Multi-column shared summary table below the main schedule)
  for (const mh of metricHeaders) {
    const siblingHeaders = metricHeaders.filter(
      (other) =>
        Math.abs(other.span.startRow - mh.span.startRow) <= 1 &&
        !nonMainPersonCells.some(
          (pc) =>
            pc.span.startRow > other.span.endRow &&
            pc.span.startRow <= other.span.endRow + 25 &&
            pc.span.startCol <= other.span.endCol &&
            pc.span.endCol >= other.span.startCol
        )
    );
    if (siblingHeaders.length < 2) continue;

    const hasPersonInSameColBelow = nonMainPersonCells.some(
      (pc) =>
        pc.span.startRow > mh.span.endRow &&
        pc.span.startRow <= mh.span.endRow + 25 &&
        pc.span.startCol <= mh.span.endCol &&
        pc.span.endCol >= mh.span.startCol
    );
    if (hasPersonInSameColBelow) continue;

    const tablePersons = nonMainPersonCells.filter((pc) => {
      const rowDiff = pc.span.startRow - mh.span.endRow;
      if (rowDiff < 1 || rowDiff > 25 || pc.span.endCol >= mh.span.startCol) return false;
      const isUnderAnotherMetric = metricHeaders.some(
        (other) =>
          other !== mh &&
          pc.span.startRow > other.span.endRow &&
          pc.span.startRow <= other.span.endRow + 25 &&
          pc.span.startCol <= other.span.endCol &&
          pc.span.endCol >= other.span.startCol
      );
      return !isUnderAnotherMetric;
    });
    if (tablePersons.length === 0) continue;

    const rightmostHeader = siblingHeaders.reduce((a, b) =>
      b.span.endCol > a.span.endCol ? b : a
    );
    const refHeader =
      siblingHeaders.find((h) => h.metric === 'SHIFT_COUNT') || rightmostHeader;
    const colSpanWidth = Math.max(
      1,
      refHeader.span.endCol - refHeader.span.startCol + 1
    );
    let nextStartCol = rightmostHeader.span.endCol + 1;

    for (const part of missingPartials) {
      const startCol = nextStartCol;
      const endCol = startCol + colSpanWidth - 1;
      nextStartCol = endCol + 1;

      const refHeaderCell = getMasterCell(
        sheet,
        refHeader.span.startRow,
        refHeader.span.startCol
      );
      if (endCol > startCol || refHeader.span.endRow > refHeader.span.startRow) {
        try {
          sheet.mergeCells(
            refHeader.span.startRow,
            startCol,
            refHeader.span.endRow,
            endCol
          );
        } catch {
          // ignore
        }
      }
      for (let rr = refHeader.span.startRow; rr <= refHeader.span.endRow; rr++) {
        for (let cc = startCol; cc <= endCol; cc++) {
          if (refHeaderCell.style) {
            sheet.getCell(rr, cc).style = JSON.parse(JSON.stringify(refHeaderCell.style));
          }
        }
      }
      sheet.getCell(refHeader.span.startRow, startCol).value = part.label;

      for (const pc of tablePersons) {
        const refValCell = getMasterCell(sheet, pc.span.startRow, refHeader.span.startCol);
        if (endCol > startCol || pc.span.endRow > pc.span.startRow) {
          try {
            sheet.mergeCells(pc.span.startRow, startCol, pc.span.endRow, endCol);
          } catch {
            // ignore
          }
        }
        for (let rr = pc.span.startRow; rr <= pc.span.endRow; rr++) {
          for (let cc = startCol; cc <= endCol; cc++) {
            if (refValCell.style) {
              sheet.getCell(rr, cc).style = JSON.parse(JSON.stringify(refValCell.style));
            }
          }
        }
        sheet.getCell(pc.span.startRow, startCol).value = getMetricValueForPerson(
          pc.stat,
          part.metric
        );
        addedCells++;
      }
    }
    return addedCells;
  }

  // CASE 3: Separate Section Blocks per Metric (Personel personel ayrılmış kutucuklar, e.g. [Nöbet Sayısı] block)
  const refBlockHeader =
    metricHeaders.find((m) => m.metric === 'SHIFT_COUNT') ||
    metricHeaders[metricHeaders.length - 1];
  const blockPersons = nonMainPersonCells
    .filter((pc) => {
      const rowDiff = pc.span.startRow - refBlockHeader.span.endRow;
      return (
        rowDiff >= 1 &&
        rowDiff <= 25 &&
        pc.span.startCol >= refBlockHeader.span.startCol &&
        pc.span.startCol <= refBlockHeader.span.endCol + 1
      );
    })
    .sort((a, b) => a.span.startRow - b.span.startRow);

  if (blockPersons.length > 0) {
    // Determine the bounding columns of the reference block (header + person cells + adjacent value cells)
    let refMinCol = refBlockHeader.span.startCol;
    let refMaxCol = refBlockHeader.span.endCol;
    for (const pc of blockPersons) {
      refMinCol = Math.min(refMinCol, pc.span.startCol);
      const rightSpan = getSpanForCell(sheet, spanMap, pc.span.startRow, pc.span.endCol + 1);
      refMaxCol = Math.max(refMaxCol, rightSpan.endCol);
    }
    const blockColWidth = Math.max(2, refMaxCol - refMinCol + 1);

    // Find all summary blocks' max column and max row so we place new blocks without colliding with existing summary or legends
    let allBlocksMaxCol = refMaxCol;
    let allBlocksMaxRow = Math.max(
      refBlockHeader.span.endRow,
      ...blockPersons.map((p) => p.span.endRow)
    );
    for (const mh of metricHeaders) {
      allBlocksMaxCol = Math.max(allBlocksMaxCol, mh.span.endCol + 1);
      allBlocksMaxRow = Math.max(allBlocksMaxRow, mh.span.endRow);
    }
    for (const pc of nonMainPersonCells) {
      const rSpan = getSpanForCell(sheet, spanMap, pc.span.startRow, pc.span.endCol + 1);
      allBlocksMaxCol = Math.max(allBlocksMaxCol, rSpan.endCol);
      allBlocksMaxRow = Math.max(allBlocksMaxRow, pc.span.endRow);
    }

    // Place below existing summary blocks starting at `refMinCol` so it never collides with right-side legend icons
    const targetBaseRow = allBlocksMaxRow + 2;
    let nextBlockStartCol = refMinCol;

    for (const part of missingPartials) {
      const colOffset = nextBlockStartCol - refMinCol;
      const rowOffset = targetBaseRow - refBlockHeader.span.startRow;
      nextBlockStartCol += blockColWidth + 1;

      // 1. Copy block header
      const dstHeaderStartRow = refBlockHeader.span.startRow + rowOffset;
      const dstHeaderEndRow = refBlockHeader.span.endRow + rowOffset;
      const dstHeaderStartCol = refBlockHeader.span.startCol + colOffset;
      const dstHeaderEndCol = Math.max(
        refBlockHeader.span.endCol + colOffset,
        dstHeaderStartCol + blockColWidth - 1
      );

      const refHeaderMaster = getMasterCell(
        sheet,
        refBlockHeader.span.startRow,
        refBlockHeader.span.startCol
      );
      if (dstHeaderEndCol > dstHeaderStartCol || dstHeaderEndRow > dstHeaderStartRow) {
        try {
          sheet.mergeCells(
            dstHeaderStartRow,
            dstHeaderStartCol,
            dstHeaderEndRow,
            dstHeaderEndCol
          );
        } catch {
          // ignore
        }
      }
      for (let rr = dstHeaderStartRow; rr <= dstHeaderEndRow; rr++) {
        for (let cc = dstHeaderStartCol; cc <= dstHeaderEndCol; cc++) {
          if (refHeaderMaster.style) {
            sheet.getCell(rr, cc).style = JSON.parse(JSON.stringify(refHeaderMaster.style));
          }
        }
      }
      sheet.getCell(dstHeaderStartRow, dstHeaderStartCol).value = part.label;

      // 2. Copy each person row + adjacent value box
      for (const pc of blockPersons) {
        const dstPRowStart = pc.span.startRow + rowOffset;
        const dstPRowEnd = pc.span.endRow + rowOffset;
        const dstPColStart = pc.span.startCol + colOffset;
        const dstPColEnd = pc.span.endCol + colOffset;

        const refPMaster = getMasterCell(sheet, pc.span.startRow, pc.span.startCol);
        if (dstPColEnd > dstPColStart || dstPRowEnd > dstPRowStart) {
          try {
            sheet.mergeCells(dstPRowStart, dstPColStart, dstPRowEnd, dstPColEnd);
          } catch {
            // ignore
          }
        }
        for (let rr = dstPRowStart; rr <= dstPRowEnd; rr++) {
          for (let cc = dstPColStart; cc <= dstPColEnd; cc++) {
            if (refPMaster.style) {
              sheet.getCell(rr, cc).style = JSON.parse(JSON.stringify(refPMaster.style));
            }
          }
        }
        sheet.getCell(dstPRowStart, dstPColStart).value = pc.stat.person.name;

        const refValSpan = getSpanForCell(sheet, spanMap, pc.span.startRow, pc.span.endCol + 1);
        const refValMaster = getMasterCell(sheet, refValSpan.startRow, refValSpan.startCol);
        const dstVColStart = dstPColEnd + 1;
        const dstVColEnd = Math.max(
          dstVColStart,
          dstVColStart + (refValSpan.endCol - refValSpan.startCol)
        );
        if (dstVColEnd > dstVColStart || dstPRowEnd > dstPRowStart) {
          try {
            sheet.mergeCells(dstPRowStart, dstVColStart, dstPRowEnd, dstVColEnd);
          } catch {
            // ignore
          }
        }
        for (let rr = dstPRowStart; rr <= dstPRowEnd; rr++) {
          for (let cc = dstVColStart; cc <= dstVColEnd; cc++) {
            if (refValMaster.style) {
              sheet.getCell(rr, cc).style = JSON.parse(JSON.stringify(refValMaster.style));
            }
          }
        }
        sheet.getCell(dstPRowStart, dstVColStart).value = getMetricValueForPerson(
          pc.stat,
          part.metric
        );
        addedCells++;
      }
    }
  }

  return addedCells;
}

/**
 * Checks whether an Excel cell has an explicit fill style defined (used to locate legend cells).
 */
function hasCellFill(cell: ExcelJS.Cell): boolean {
  const fill = cell.style?.fill;
  if (!fill) return false;
  if (fill.type === 'pattern' && fill.pattern === 'none') return false;
  return true;
}

/**
 * Checks whether an Excel cell has a visible non-white colored fill (used to distinguish
 * colored legend swatches from plain white label cells).
 */
function hasColoredCellFill(cell: ExcelJS.Cell): boolean {
  if (!hasCellFill(cell)) return false;
  const fill = cell.style?.fill;
  if (!fill) return false;
  if (fill.type === 'pattern') {
    const argb = (fill.fgColor?.argb || '').toUpperCase();
    if (argb === 'FFFFFFFF' || argb === '00FFFFFF') {
      // Only treat as white background if no theme color override
      if (fill.fgColor?.theme === undefined) return false;
    }
  }
  return true;
}

/**
 * Resolves a legend swatch cell by checking candidate coordinates across 28/29/30/31-day
 * sheet layouts (e.g. `AF22`, `AE22`, `AD22`, `AC22`, `Y14`), optionally falling back to
 * another reference worksheet in the workbook if the target sheet omits legend swatches.
 */
function resolveLegendCell(
  sheet: ExcelJS.Worksheet,
  candidateAddresses: string[],
  fallbackSheet?: ExcelJS.Worksheet
): ExcelJS.Cell {
  const sheetsToCheck =
    fallbackSheet && fallbackSheet !== sheet ? [sheet, fallbackSheet] : [sheet];

  // Pass 1: Prefer a filled swatch cell (empty or short legend code like İ, E, X, 24, 12G)
  for (const s of sheetsToCheck) {
    for (const addr of candidateAddresses) {
      const cell = s.getCell(addr);
      if (hasCellFill(cell) && extractCellText(cell).trim().length <= 4) {
        return cell;
      }
    }
  }

  // Pass 2: Any filled cell at the candidate coordinates
  for (const s of sheetsToCheck) {
    for (const addr of candidateAddresses) {
      const cell = s.getCell(addr);
      if (hasCellFill(cell)) {
        return cell;
      }
    }
  }

  return sheet.getCell(candidateAddresses[0]);
}

/**
 * Finds the colored swatch cell associated with a legend label cell `(r, span, master)`.
 * Checks cells immediately to the left (`startCol - 1`, `startCol - 2`), to the right (`endCol + 1`),
 * or the label cell itself if the label is written directly inside the colored box.
 */
function findSwatchForLegendLabel(
  s: ExcelJS.Worksheet,
  r: number,
  span: CellSpan,
  master: ExcelJS.Cell
): ExcelJS.Cell | null {
  const candidateCols = [span.startCol - 1, span.startCol - 2, span.endCol + 1];
  for (const col of candidateCols) {
    if (col < 1) continue;
    const cand = getMasterCell(s, r, col);
    const candText = extractCellText(cand).trim();
    if (hasColoredCellFill(cand) && candText.length <= 8) {
      return cand;
    }
  }
  if (hasColoredCellFill(master)) {
    return master;
  }
  for (const col of candidateCols) {
    if (col < 1) continue;
    const cand = getMasterCell(s, r, col);
    if (hasCellFill(cand) && extractCellText(cand).trim().length <= 8) {
      return cand;
    }
  }
  return null;
}

/**
 * Resolves a legend swatch cell by scanning for its Turkish label text across `sheet`,
 * `KASIM`, and any other worksheet in `workbook` (outside the main personnel day grid),
 * falling back to `fallbackCandidates` coordinates if no matching label is found.
 */
function resolveLegendCellByKeywords(
  sheet: ExcelJS.Worksheet,
  workbook: ExcelJS.Workbook,
  matchedMainRows: Set<number>,
  lastDayCol: number,
  matchLabelFn: (norm: string, rawText: string) => boolean,
  fallbackCandidates: string[],
  fallbackStyleSheet?: ExcelJS.Worksheet
): ExcelJS.Cell {
  const kasimSheet =
    workbook.getWorksheet('KASIM') ||
    workbook.worksheets.find((ws) => normalizePersonnelNameTR(ws.name) === 'kasim');
  const sheetsToCheck: ExcelJS.Worksheet[] = [sheet];
  if (kasimSheet && !sheetsToCheck.includes(kasimSheet)) sheetsToCheck.push(kasimSheet);
  if (fallbackStyleSheet && !sheetsToCheck.includes(fallbackStyleSheet)) {
    sheetsToCheck.push(fallbackStyleSheet);
  }
  for (const ws of workbook.worksheets) {
    if (!sheetsToCheck.includes(ws)) sheetsToCheck.push(ws);
  }

  for (const s of sheetsToCheck) {
    const maxRow = Math.min(Math.max(s.rowCount || 55, 55), 90);
    const maxCol = Math.min(Math.max(s.columnCount || 45, 45), 60);
    const spanMap = getCellSpanMap(s, maxRow, maxCol);
    const visited = new Set<string>();

    for (let r = 1; r <= maxRow; r++) {
      for (let c = 1; c <= maxCol; c++) {
        const master = getMasterCell(s, r, c);
        if (visited.has(master.address)) continue;
        visited.add(master.address);

        if (s === sheet && matchedMainRows.has(r) && c <= lastDayCol) continue;
        if (r <= 2 && c <= lastDayCol) continue;

        const rawText = extractCellText(master).trim();
        if (!rawText || rawText.length > 50) continue;

        const norm = normalizePersonnelNameTR(rawText);
        if (!norm) continue;

        if (matchLabelFn(norm, rawText)) {
          const span = getSpanForCell(s, spanMap, r, c);
          const swatch = findSwatchForLegendLabel(s, r, span, master);
          if (swatch) return swatch;
        }
      }
    }
  }

  return resolveLegendCell(sheet, fallbackCandidates, fallbackStyleSheet);
}

/**
 * Resolves the user's custom "SRC NÖBETİ" legend swatch cell across the target worksheet
 * (and, if not present on the target worksheet, across KASIM and all other worksheets in the workbook).
 * Supports labels such as "SRC NÖBETİ", "SRC Nöbeti", "SÜRÜCÜ NÖBETİ", "ŞOFÖR NÖBETİ", or "SRC"
 * with the colored swatch cell either to the left, right, or on the label cell itself.
 */
function resolveSrcShiftLegendCell(
  sheet: ExcelJS.Worksheet,
  workbook: ExcelJS.Workbook,
  matchedMainRows: Set<number>,
  lastDayCol: number
): ExcelJS.Cell | null {
  const kasimSheet =
    workbook.getWorksheet('KASIM') ||
    workbook.worksheets.find((ws) => normalizePersonnelNameTR(ws.name) === 'kasim');
  const sheetsToCheck: ExcelJS.Worksheet[] = [sheet];
  if (kasimSheet && kasimSheet !== sheet) sheetsToCheck.push(kasimSheet);
  for (const ws of workbook.worksheets) {
    if (!sheetsToCheck.includes(ws)) sheetsToCheck.push(ws);
  }

  let secondaryCandidate: ExcelJS.Cell | null = null;

  for (const s of sheetsToCheck) {
    const maxRow = Math.min(Math.max(s.rowCount || 55, 55), 90);
    const maxCol = Math.min(Math.max(s.columnCount || 45, 45), 60);
    const spanMap = getCellSpanMap(s, maxRow, maxCol);
    const visited = new Set<string>();

    for (let r = 1; r <= maxRow; r++) {
      for (let c = 1; c <= maxCol; c++) {
        const master = getMasterCell(s, r, c);
        if (visited.has(master.address)) continue;
        visited.add(master.address);

        // Skip matched personnel rows inside the main day grid on the target sheet
        if (s === sheet && matchedMainRows.has(r) && c <= lastDayCol) {
          continue;
        }
        // Skip header rows 1..2 inside day columns
        if (r <= 2 && c <= lastDayCol) continue;

        const rawText = extractCellText(master).trim();
        if (!rawText || rawText.length > 45) continue;

        const norm = normalizePersonnelNameTR(rawText);
        if (!norm) continue;

        // Exclude driver section divider headers & summary metrics
        if (
          norm === 'surucu' ||
          norm === 'suruculer' ||
          norm === 'sofor' ||
          norm === 'soforler' ||
          norm.includes('src havuz') ||
          norm.includes('src destek') ||
          norm.includes('src sayisi') ||
          norm.includes('surucu sayisi')
        ) {
          continue;
        }

        const span = getSpanForCell(s, spanMap, r, c);

        const isExplicitSrcLegend =
          norm.includes('src nobet') ||
          norm.includes('surucu nobet') ||
          norm.includes('sofor nobet') ||
          norm === 'src 24' ||
          norm === 'src 16' ||
          norm === '24 src' ||
          norm === '16 src';

        if (isExplicitSrcLegend) {
          const swatch = findSwatchForLegendLabel(s, r, span, master);
          if (swatch) return swatch;
        }

        // Secondary: bare "SRC" label (e.g. a colored swatch cell with "SRC" text or adjacent label "SRC")
        const isBareSrcToken =
          norm === 'src' ||
          (/\bsrc\b/.test(norm) && !norm.includes('listesi') && norm.split(' ').length <= 3);

        if (isBareSrcToken && !secondaryCandidate) {
          const swatch = findSwatchForLegendLabel(s, r, span, master);
          if (swatch) {
            secondaryCandidate = swatch;
          }
        }
      }
    }
  }

  return secondaryCandidate;
}

/**
 * Resolves the "YAZILAMAZ" / "Nöbet Yazılamaz" legend cell from the target worksheet (or fallback sheets)
 * by scanning for the `"YAZILAMAZ"` label first, then checking standard coordinates across 28/29/30/31-day layouts.
 */
function resolveUnassignableBlackLegendCell(
  sheet: ExcelJS.Worksheet,
  fallbackSheet?: ExcelJS.Worksheet,
  workbook?: ExcelJS.Workbook,
  matchedMainRows?: Set<number>,
  lastDayCol = 32
): ExcelJS.Cell | null {
  const sheetsToCheck: ExcelJS.Worksheet[] = [sheet];
  if (fallbackSheet && !sheetsToCheck.includes(fallbackSheet)) {
    sheetsToCheck.push(fallbackSheet);
  }
  if (workbook) {
    for (const ws of workbook.worksheets) {
      if (!sheetsToCheck.includes(ws)) sheetsToCheck.push(ws);
    }
  }

  for (const s of sheetsToCheck) {
    const maxRow = Math.min(Math.max(s.rowCount || 55, 55), 90);
    const maxCol = Math.min(Math.max(s.columnCount || 45, 45), 60);
    const spanMap = getCellSpanMap(s, maxRow, maxCol);
    const visited = new Set<string>();

    // 1. Scan all non-main-grid cells for a label containing "YAZILAMAZ"
    for (let r = 1; r <= maxRow; r++) {
      for (let c = 1; c <= maxCol; c++) {
        const master = getMasterCell(s, r, c);
        if (visited.has(master.address)) continue;
        visited.add(master.address);

        if (s === sheet && matchedMainRows?.has(r) && c <= lastDayCol) continue;
        if (r <= 2 && c <= lastDayCol) continue;

        const rawText = extractCellText(master).trim();
        if (!rawText || rawText.length > 45) continue;
        const norm = normalizePersonnelNameTR(rawText);
        if (norm.includes('yazilamaz')) {
          const span = getSpanForCell(s, spanMap, r, c);
          const swatch = findSwatchForLegendLabel(s, r, span, master);
          if (swatch) return swatch;
        }
      }
    }

    // 2. Check standard black legend coordinates across 28/29/30/31-day sheets if they have a dark/black fill
    for (const addr of [
      'AE27',
      'AE28',
      'AF27',
      'AF28',
      'AD27',
      'AD28',
      'AC27',
      'AC28',
      'Y19',
      'Y20',
    ]) {
      const candidate = s.getCell(addr);
      if (!hasCellFill(candidate)) continue;
      const fill = candidate.style?.fill;
      if (fill && fill.type === 'pattern') {
        const argb = (fill.fgColor?.argb || '').toUpperCase();
        if (
          argb.endsWith('000000') ||
          argb.endsWith('0F172A') ||
          argb.endsWith('1E293B') ||
          argb.endsWith('262626') ||
          fill.fgColor?.theme === 1
        ) {
          return candidate;
        }
      }
    }
  }

  return null;
}

/**
 * Applies the solid black box style ("Nöbet Yazılamaz — İçi Siyah Boyalı Kutu") to a day cell,
 * using the template's black legend cell if available or solid black fill (`FF000000`) while
 * preserving the cell's existing borders.
 */
function applyUnassignableBlackStyleToDayCell(
  targetCell: ExcelJS.Cell,
  legendBlackCell: ExcelJS.Cell | null
): void {
  if (legendBlackCell && hasCellFill(legendBlackCell)) {
    copyLegendStyleToDayCell(targetCell, legendBlackCell);
    return;
  }

  const existingBorder = targetCell.style?.border
    ? JSON.parse(JSON.stringify(targetCell.style.border))
    : undefined;
  const existingAlignment = targetCell.style?.alignment
    ? JSON.parse(JSON.stringify(targetCell.style.alignment))
    : undefined;

  const baseStyle: Partial<ExcelJS.Style> = JSON.parse(
    JSON.stringify(targetCell.style || {})
  );

  baseStyle.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF000000' },
  };

  if (existingBorder) {
    baseStyle.border = existingBorder;
  }

  baseStyle.alignment = {
    ...(existingAlignment || {}),
    horizontal: 'center',
    vertical: 'middle',
  };

  targetCell.style = baseStyle as ExcelJS.Style;
}

/**
 * Copies ONLY the fill background from a legend cell (e.g. `BAYRAM` or `HAFTA SONU`)
 * onto a target cell (day header or empty day cell), preserving the target cell's
 * existing borders, font, and alignment.
 */
function copyLegendFillToCellPreservingStyle(
  targetCell: ExcelJS.Cell,
  legendCell: ExcelJS.Cell
): void {
  if (!legendCell.style?.fill) return;
  const baseStyle: Partial<ExcelJS.Style> = JSON.parse(
    JSON.stringify(targetCell.style || {})
  );
  baseStyle.fill = JSON.parse(JSON.stringify(legendCell.style.fill));
  targetCell.style = baseStyle as ExcelJS.Style;
}

/**
 * Copies the exact style (`fill`, `font`, `border`, `numFmt`, `alignment`) from a legend cell
 * to a target day cell without inventing new styles. Optionally inherits font size/bold from
 * `fallbackFontLegendCell` if the chosen legend cell (e.g. a user-painted SRC color swatch)
 * did not define font attributes.
 */
function copyLegendStyleToDayCell(
  targetCell: ExcelJS.Cell,
  legendCell: ExcelJS.Cell,
  fallbackFontLegendCell?: ExcelJS.Cell
): void {
  const existingBorder = targetCell.style?.border
    ? JSON.parse(JSON.stringify(targetCell.style.border))
    : undefined;
  const existingAlignment = targetCell.style?.alignment
    ? JSON.parse(JSON.stringify(targetCell.style.alignment))
    : undefined;

  const clonedStyle: Partial<ExcelJS.Style> = JSON.parse(
    JSON.stringify(legendCell.style || {})
  );

  // Preserve the day cell's existing border if the legend cell did not define one
  if (existingBorder && !clonedStyle.border) {
    clonedStyle.border = existingBorder;
  }

  // If the legend swatch has no explicit font styling, inherit bold/size from normal shift legend
  if (fallbackFontLegendCell?.style?.font) {
    const fbFont = JSON.parse(JSON.stringify(fallbackFontLegendCell.style.font));
    if (!clonedStyle.font) {
      clonedStyle.font = fbFont;
    } else {
      clonedStyle.font = {
        ...fbFont,
        ...clonedStyle.font,
        bold: clonedStyle.font.bold ?? fbFont.bold ?? true,
        size: clonedStyle.font.size ?? fbFont.size,
      };
    }
  }

  clonedStyle.alignment = {
    ...(existingAlignment || {}),
    ...(clonedStyle.alignment || {}),
    horizontal: 'center',
    vertical: 'middle',
  };

  targetCell.style = clonedStyle as ExcelJS.Style;
}

/**
 * Generates a clean, formatted "AY SONU NÖBET ÖZETİ" table directly below the main
 * schedule on `targetSheet` (Columns B..V so it stays well clear of right-side legends in Y..AG)
 * whenever the target sheet has no pre-drawn summary section to fill.
 * Includes ONLY the matched/overlapping personnel present on the target worksheet,
 * without adding extra shift-count badges next to names or separate driver tables,
 * and dynamically opens columns for 16-hour, 12-hour, and 8-hour shifts if present in the month.
 */
function appendMonthlySummaryBlockToTemplateSheet(
  sheet: ExcelJS.Worksheet,
  statsList: CalculatedPersonnelStatistics[],
  data: StationWorkspaceData,
  mainGridLastRow: number
): number {
  const { year, month } = data.settings;
  const monthNameUpper = (TURKISH_MONTHS[month - 1] || 'AY').toLocaleUpperCase('tr-TR');
  let startRow = Math.max(21, mainGridLastRow + 3);

  // Avoid colliding with any existing content in Columns B..V below mainGridLastRow
  const scanLimitRow = Math.min(Math.max(sheet.rowCount || 35, 35), mainGridLastRow + 18);
  let lastOccupiedLeftSideRow = mainGridLastRow;
  for (let r = mainGridLastRow + 1; r <= scanLimitRow; r++) {
    for (let c = 2; c <= 22; c++) {
      const txt = extractCellText(getMasterCell(sheet, r, c)).trim();
      if (txt) {
        lastOccupiedLeftSideRow = r;
        break;
      }
    }
  }
  if (lastOccupiedLeftSideRow > mainGridLastRow) {
    startRow = Math.max(startRow, lastOccupiedLeftSideRow + 2);
  }

  const has16 = statsList.some((s) => s.shift16Count > 0);
  const has12 = statsList.some((s) => s.day12Count + s.night12Count > 0);
  const has8 = statsList.some((s) => s.shift8Count > 0);

  const colDefs: Array<{
    header: string;
    spanWidth: number;
    align: 'left' | 'center';
    getValue: (st: CalculatedPersonnelStatistics) => string | number;
    kind: string;
  }> = [
    { header: 'Personel', spanWidth: 1, align: 'left', getValue: (st) => st.person.name, kind: 'NAME' },
    { header: 'Mesai Karşılığı', spanWidth: 2, align: 'center', getValue: (st) => st.requiredHours, kind: 'REQ' },
    { header: 'Çalışılan Saat', spanWidth: 2, align: 'center', getValue: (st) => st.actualHours, kind: 'ACT' },
    { header: 'Fazla Mesai', spanWidth: 2, align: 'center', getValue: (st) => st.overtimeHours, kind: 'OT' },
    { header: 'Nöbet Sayısı', spanWidth: 2, align: 'center', getValue: (st) => st.totalShiftCount, kind: 'SHIFT_COUNT' },
  ];

  if (has16) {
    colDefs.push({
      header: '16 Saat Mesai',
      spanWidth: 2,
      align: 'center',
      getValue: (st) => st.shift16Count,
      kind: 'PARTIAL',
    });
  }
  if (has12) {
    colDefs.push({
      header: '12 Saat Mesai',
      spanWidth: 2,
      align: 'center',
      getValue: (st) => st.day12Count + st.night12Count,
      kind: 'PARTIAL',
    });
  }
  if (has8) {
    colDefs.push({
      header: '8 Saat Mesai',
      spanWidth: 2,
      align: 'center',
      getValue: (st) => st.shift8Count,
      kind: 'PARTIAL',
    });
  }

  colDefs.push(
    { header: 'Günaşırı', spanWidth: 2, align: 'center', getValue: (st) => st.everyOtherCount, kind: 'EO' },
    { header: 'İzin', spanWidth: 2, align: 'center', getValue: (st) => st.leaveDayCount, kind: 'LEAVE' },
    { header: 'Eğitim', spanWidth: 2, align: 'center', getValue: (st) => st.trainingDayCount, kind: 'TRAIN' }
  );

  let nextCol = 2;
  const columns = colDefs.map((def) => {
    const startCol = nextCol;
    const endCol = nextCol + def.spanWidth - 1;
    nextCol = endCol + 1;
    return { ...def, startCol, endCol };
  });

  const firstCol = columns[0].startCol;
  const lastCol = columns[columns.length - 1].endCol;

  // Title banner
  let r = startRow;
  try {
    sheet.mergeCells(r, firstCol, r, lastCol);
  } catch {
    // ignore
  }
  const titleCell = sheet.getCell(r, firstCol);
  titleCell.value = `${monthNameUpper} ${year} — AY SONU NÖBET ÖZETİ`;
  applyCellStyles(titleCell, 'TABLE_HEADER_DARK', {
    fillArgb: 'FF1E293B',
    fontArgb: 'FFFFFFFF',
    bold: true,
    fontSize: 11,
    horizontal: 'center',
  });
  for (let c = firstCol; c <= lastCol; c++) {
    sheet.getCell(r, c).border = THIN_BORDER;
  }
  sheet.getRow(r).height = 24;
  r++;

  // Header row
  sheet.getRow(r).height = 26;
  for (const col of columns) {
    if (col.endCol > col.startCol) {
      try {
        sheet.mergeCells(r, col.startCol, r, col.endCol);
      } catch {
        // ignore
      }
    }
    for (let c = col.startCol; c <= col.endCol; c++) {
      sheet.getCell(r, c).border = THIN_BORDER;
    }
    const hCell = sheet.getCell(r, col.startCol);
    hCell.value = col.header;
    applyCellStyles(hCell, 'TABLE_HEADER_DARK', {
      fillArgb: 'FF334155',
      fontArgb: 'FFFFFFFF',
      bold: true,
      fontSize: 9.5,
      horizontal: 'center',
    });
  }
  r++;

  // Personnel rows
  let filledCells = 0;
  statsList.forEach((st, idx) => {
    const rowIdx = r + idx;
    sheet.getRow(rowIdx).height = 20;
    const zebraBg = idx % 2 === 0 ? 'FFFFFFFF' : 'FFF8FAFC';

    columns.forEach((col, ci) => {
      if (col.endCol > col.startCol) {
        try {
          sheet.mergeCells(rowIdx, col.startCol, rowIdx, col.endCol);
        } catch {
          // ignore
        }
      }
      for (let c = col.startCol; c <= col.endCol; c++) {
        sheet.getCell(rowIdx, c).border = THIN_BORDER;
      }
      const cell = sheet.getCell(rowIdx, col.startCol);
      const val = col.getValue(st);
      cell.value = val;

      let bg = zebraBg;
      let fg = 'FF0F172A';
      if (col.kind === 'OT' && st.overtimeHours > 0) {
        bg = 'FFFEF9C3';
        fg = 'FF854D0E';
      } else if (col.kind === 'PARTIAL' && Number(val) > 0) {
        bg = 'FFE0F2FE';
        fg = 'FF075985';
      } else if (col.kind === 'LEAVE' && st.leaveDayCount > 0) {
        bg = 'FFFEE2E2';
        fg = 'FF7F1D1D';
      } else if (col.kind === 'TRAIN' && st.trainingDayCount > 0) {
        bg = 'FFDCFCE7';
        fg = 'FF14532D';
      }

      applyCellStyles(cell, 'EMPTY', {
        fillArgb: bg,
        fontArgb: fg,
        bold: col.kind === 'NAME' || col.kind === 'OT' || col.kind === 'SHIFT_COUNT',
        fontSize: 9.5,
        horizontal: col.align,
      });

      if (ci > 0) filledCells++;
    });
  });

  return filledCells;
}

/**
 * Populates ONLY the worksheet matching the prepared schedule month (`data.settings.month`)
 * in the user's uploaded Excel workbook:
 * - Preserves all other month worksheets and table designs untouched.
 * - Day columns: Col 3 (`C` = Ayın 1'i) .. Col `daysInMonth + 2` (`AD`/`AE`/`AF`/`AG`), `colIndex = gun + 2`.
 * - Dynamically fills ONLY personnel rows on the sheet whose names match the active schedule (no extra driver table, no missing names like Yunus Subaşı added).
 * - Leaves Column B personnel names intact (does NOT append `(7N)` shift count next to names).
 * - Resolves and applies styles from ALL 9 legend icons placed in the Excel file:
 *   `YILLIK İZİN`, `EĞİTİM`, `SAĞLIKÇI NÖBETİ`, `NÖBET İSTEĞİ`, `BAYRAM`, `HAFTA SONU`,
 *   `ÖZEL İSTEĞİ (NÖBET İSTEMİYOR)`, `YAZILAMAZ`, `SRC NÖBETİ`.
 * - Populates existing per-person summary boxes or creates a clean "AY SONU NÖBET ÖZETİ" table directly below
 *   for the matched personnel on that sheet.
 */
export async function fillUserTemplateKasimWorkbook(
  uploadedFileBuffer: ArrayBuffer,
  assignments: DailyAssignment[],
  summaries: PersonMonthlySummary[],
  data: StationWorkspaceData
): Promise<{ workbook: ExcelJS.Workbook; result: UserTemplateExportResult }> {
  const ExcelJSLib = getExcelJSRuntime();
  const workbook = new ExcelJSLib.Workbook();
  await workbook.xlsx.load(uploadedFileBuffer);

  const targetMonthTR = TURKISH_MONTHS[data.settings.month - 1] || 'KASIM';
  const targetMonthUpper = targetMonthTR.toLocaleUpperCase('tr-TR');

  // 1. Select the worksheet matching the active schedule month (`data.settings.month`),
  // prioritizing explicit year tabs (including glued forms like OCAK2027 / ŞUBAT2027)
  let sheet = findMatchingMonthWorksheet(
    workbook,
    data.settings.year,
    data.settings.month,
    false
  );

  // If the workbook only has a single worksheet, allow falling back to it
  if (!sheet && workbook.worksheets.length === 1) {
    sheet = workbook.worksheets[0];
  }

  if (!sheet) {
    throw new Error(
      `Yüklenen Excel dosyasında '${targetMonthUpper}' çalışma sayfası bulunamadı.`
    );
  }

  const daysInMonth = getDaysInMonth(data.settings.year, data.settings.month);
  const lastDayCol = daysInMonth + 2;
  const legendColsOrder =
    daysInMonth === 31
      ? ['AF', 'AE', 'AD', 'AC']
      : daysInMonth === 30
      ? ['AE', 'AF', 'AD', 'AC']
      : daysInMonth === 29
      ? ['AD', 'AE', 'AC', 'AF']
      : ['AC', 'AD', 'AE', 'AF'];
  const buildLegendCandidates = (row: number, fallbackYRow: number): string[] => [
    ...legendColsOrder.map((col) => `${col}${row}`),
    `Y${fallbackYRow}`,
  ];
  const fallbackStyleSheet =
    workbook.getWorksheet('KASIM') ||
    workbook.worksheets.find((ws) => normalizePersonnelNameTR(ws.name) === 'kasim') ||
    workbook.worksheets[0];

  const statsList = calculatePersonnelStatistics(assignments, summaries, data);
  const usedPersonIds = new Set<string>();
  const matchedNames: string[] = [];
  const unmatchedRows: Array<{ row: number; rawName: string }> = [];
  const matchedMainRows = new Set<number>();

  // 2. Dynamically discover ALL personnel rows in the main schedule grid (never skip rows 13, 14, 20+)
  let dayHeaderRow = 2;
  for (let r = 1; r <= 5; r++) {
    const c3 = extractCellText(getMasterCell(sheet, r, 3)).trim();
    const c4 = extractCellText(getMasterCell(sheet, r, 4)).trim();
    const c5 = extractCellText(getMasterCell(sheet, r, 5)).trim();
    if (c3 === '1' && c4 === '2' && c5 === '3') {
      dayHeaderRow = r;
      break;
    }
  }

  // Find where any below-grid summary/legend section starts so we don't treat summary rows as main day-grid rows
  const maxScanRow = Math.min(Math.max(sheet.rowCount || 35, 35), 45);
  let summaryBoundaryRow = maxScanRow + 1;
  for (let r = dayHeaderRow + 6; r <= maxScanRow; r++) {
    let hitBoundary = false;
    for (let c = 1; c <= 10; c++) {
      const txt = extractCellText(getMasterCell(sheet, r, c)).trim();
      if (txt && isSummaryOrLegendBoundaryHeader(txt)) {
        hitBoundary = true;
        break;
      }
    }
    if (hitBoundary) {
      summaryBoundaryRow = r;
      break;
    }
  }

  const candidateRows: number[] = [];
  for (let r = dayHeaderRow + 1; r < summaryBoundaryRow; r++) {
    candidateRows.push(r);
  }

  const maxDayInSheet = Math.min(daysInMonth, assignments.length);

  // First pass: identify all matched main-grid rows so legend scanners & mainGridLastRow are exact
  const matchedRowEntries: Array<{
    rowNumber: number;
    nameCell: ExcelJS.Cell;
    rawCellText: string;
    matchedStat: CalculatedPersonnelStatistics;
  }> = [];

  for (const rowNumber of candidateRows) {
    let nameCell = getMasterCell(sheet, rowNumber, 2); // Column B (dereferencing merged A:B if any)
    let rawCellText = extractCellText(nameCell).trim();

    // If Column B is empty on this row, check Column A only if it directly matches a known person
    if (!rawCellText) {
      const colACell = getMasterCell(sheet, rowNumber, 1);
      const colAText = extractCellText(colACell).trim();
      if (colAText && findMatchingPersonStat(colAText, statsList, usedPersonIds)) {
        nameCell = colACell;
        rawCellText = colAText;
      } else {
        continue;
      }
    }

    // Skip section divider headers (e.g. "SÜRÜCÜLER", "SAĞLIKÇILAR", "PERSONEL")
    const normCheck = normalizePersonnelNameTR(rawCellText);
    if (
      !normCheck ||
      normCheck === 'personel' ||
      normCheck === 'personeller' ||
      normCheck === 'surucu' ||
      normCheck === 'suruculer' ||
      normCheck === 'sofor' ||
      normCheck === 'soforler' ||
      normCheck === 'saglikci' ||
      normCheck === 'saglikcilar' ||
      normCheck === 'saglik personeli' ||
      normCheck === 'isim soyisim' ||
      normCheck === 'ad soyad' ||
      normCheck === 'adi soyadi' ||
      normCheck === 'nobet listesi' ||
      normCheck.includes('acil saglik') ||
      normCheck.includes('istasyonu') ||
      isSummaryOrLegendBoundaryHeader(rawCellText)
    ) {
      continue;
    }

    const matchedStat = findMatchingPersonStat(rawCellText, statsList, usedPersonIds);
    if (!matchedStat) {
      // Only record genuinely unmatched name-like rows (ignore pure numbers / 1-2 char codes)
      if (/[a-zA-ZçğıöşüÇĞİÖŞÜ]{3,}/.test(rawCellText)) {
        unmatchedRows.push({ row: rowNumber, rawName: rawCellText });
      }
      continue;
    }

    usedPersonIds.add(matchedStat.person.id);
    matchedNames.push(matchedStat.person.name);
    matchedMainRows.add(rowNumber);
    matchedRowEntries.push({ rowNumber, nameCell, rawCellText, matchedStat });
  }

  const mainGridLastRow =
    matchedMainRows.size > 0 ? Math.max(19, ...Array.from(matchedMainRows)) : 19;

  // 3. Dynamically resolve ALL 9 legend icons placed in the Excel workbook (by label first, coordinate fallback second):
  // (1) YILLIK İZİN
  const legendLeaveCell = resolveLegendCellByKeywords(
    sheet,
    workbook,
    matchedMainRows,
    lastDayCol,
    (norm, raw) =>
      (norm.includes('yillik izin') ||
        norm === 'i yillik izin' ||
        (norm === 'izin' && raw.toLocaleUpperCase('tr-TR').includes('İ'))) &&
      !norm.includes('gun') &&
      !norm.includes('sayisi'),
    buildLegendCandidates(20, 12),
    fallbackStyleSheet
  );
  // (2) EĞİTİM
  const legendTrainingCell = resolveLegendCellByKeywords(
    sheet,
    workbook,
    matchedMainRows,
    lastDayCol,
    (norm) =>
      (norm.includes('egitim') || norm === 'e egitim') &&
      !norm.includes('gun') &&
      !norm.includes('sayisi'),
    buildLegendCandidates(21, 13),
    fallbackStyleSheet
  );
  // (3) SAĞLIKÇI NÖBETİ (Normal E.S./YSP Nöbeti)
  const legendNormalShiftCell = resolveLegendCellByKeywords(
    sheet,
    workbook,
    matchedMainRows,
    lastDayCol,
    (norm) =>
      (norm.includes('saglikci nobet') ||
        norm.includes('saglik nobet') ||
        norm.includes('normal nobet') ||
        norm === 'nobet' ||
        norm === '24 nobet' ||
        norm === '24 - nobet') &&
      !norm.includes('iste') &&
      !norm.includes('istemiyor') &&
      !norm.includes('src') &&
      !norm.includes('surucu') &&
      !norm.includes('sofor') &&
      !norm.includes('listesi') &&
      !norm.includes('ozet') &&
      !norm.includes('sayisi'),
    buildLegendCandidates(22, 14),
    fallbackStyleSheet
  );
  // (4) NÖBET İSTEĞİ
  const legendRequestedShiftCell = resolveLegendCellByKeywords(
    sheet,
    workbook,
    matchedMainRows,
    lastDayCol,
    (norm) =>
      (norm.includes('nobet istegi') || norm.includes('nobet istek')) &&
      !norm.includes('istemiyor') &&
      !norm.includes('ozel'),
    buildLegendCandidates(23, 15),
    fallbackStyleSheet
  );
  // (5) BAYRAM
  const legendHolidayCandidate = resolveLegendCellByKeywords(
    sheet,
    workbook,
    matchedMainRows,
    lastDayCol,
    (norm) =>
      (norm.includes('bayram') || norm.includes('resmi tatil')) &&
      !norm.includes('listesi'),
    buildLegendCandidates(24, 16),
    fallbackStyleSheet
  );
  const legendHolidayCell = hasColoredCellFill(legendHolidayCandidate)
    ? legendHolidayCandidate
    : null;
  // (6) HAFTA SONU
  const legendWeekendCandidate = resolveLegendCellByKeywords(
    sheet,
    workbook,
    matchedMainRows,
    lastDayCol,
    (norm) =>
      (norm.includes('hafta sonu') ||
        norm.includes('haftasonu') ||
        norm.includes('h sonu') ||
        norm === 'hsonu') &&
      !norm.includes('listesi'),
    buildLegendCandidates(25, 17),
    fallbackStyleSheet
  );
  const legendWeekendCell = hasColoredCellFill(legendWeekendCandidate)
    ? legendWeekendCandidate
    : null;
  // (7) ÖZEL İSTEĞİ (NÖBET İSTEMİYOR)
  const legendDontWantXCell = resolveLegendCellByKeywords(
    sheet,
    workbook,
    matchedMainRows,
    lastDayCol,
    (norm) =>
      norm.includes('ozel iste') ||
      norm.includes('nobet istemiyor') ||
      norm.includes('calismama iste') ||
      norm.includes('calismama'),
    buildLegendCandidates(26, 18),
    fallbackStyleSheet
  );
  // (8) YAZILAMAZ
  const legendBlackCell = resolveUnassignableBlackLegendCell(
    sheet,
    fallbackStyleSheet,
    workbook,
    matchedMainRows,
    lastDayCol
  );
  // (9) SRC NÖBETİ
  const legendSrcShiftCell = resolveSrcShiftLegendCell(
    sheet,
    workbook,
    matchedMainRows,
    lastDayCol
  );

  // Precompute holiday and weekend status for each day in the active month, and apply BAYRAM / HAFTA SONU legend fill to day headers
  const hasSubHeaderRow =
    dayHeaderRow + 1 < summaryBoundaryRow && !matchedMainRows.has(dayHeaderRow + 1);
  const dayIsHoliday = new Map<number, boolean>();
  const dayIsWeekend = new Map<number, boolean>();

  for (let gun = 1; gun <= daysInMonth; gun++) {
    const colIndex = gun + 2;
    const dateStr = makeDateStr(data.settings.year, data.settings.month, gun);
    const isHoliday = isTurkishOfficialHoliday(dateStr);
    const dow = new Date(
      data.settings.year,
      data.settings.month - 1,
      gun,
      12,
      0,
      0
    ).getDay();
    const isWeekend = dow === 0 || dow === 6;

    dayIsHoliday.set(gun, isHoliday);
    dayIsWeekend.set(gun, isWeekend);

    if (isHoliday && legendHolidayCell) {
      copyLegendFillToCellPreservingStyle(sheet.getCell(dayHeaderRow, colIndex), legendHolidayCell);
      if (hasSubHeaderRow) {
        copyLegendFillToCellPreservingStyle(
          sheet.getCell(dayHeaderRow + 1, colIndex),
          legendHolidayCell
        );
      }
    } else if (isWeekend && legendWeekendCell) {
      copyLegendFillToCellPreservingStyle(sheet.getCell(dayHeaderRow, colIndex), legendWeekendCell);
      if (hasSubHeaderRow) {
        copyLegendFillToCellPreservingStyle(
          sheet.getCell(dayHeaderRow + 1, colIndex),
          legendWeekendCell
        );
      }
    }
  }

  // 4. Fill day columns for every matched personnel row (leave Column B names untouched — do NOT append "(7N)")
  for (const { rowNumber, matchedStat } of matchedRowEntries) {
    const isWorkerRow = isWorkerDriverId(matchedStat.person.id);

    // Fill day columns: gun = 1..daysInMonth -> colIndex = gun + 2 (C = 3 .. AD/AE/AF/AG)
    for (let gun = 1; gun <= daysInMonth; gun++) {
      const colIndex = gun + 2;
      const targetCell = sheet.getCell(rowNumber, colIndex);
      const cellData = gun <= maxDayInSheet ? matchedStat.dayCells.get(gun) : undefined;
      const isHoliday = dayIsHoliday.get(gun) || false;
      const isWeekend = dayIsWeekend.get(gun) || false;

      if (!cellData) {
        targetCell.value = null;
        if (isHoliday && legendHolidayCell) {
          copyLegendFillToCellPreservingStyle(targetCell, legendHolidayCell);
        } else if (isWeekend && legendWeekendCell) {
          copyLegendFillToCellPreservingStyle(targetCell, legendWeekendCell);
        }
        continue;
      }

      const useSrcLegendColor = Boolean(
        legendSrcShiftCell && cellData.hasSrcDuty && !isWorkerRow
      );

      switch (cellData.status) {
        case 'SHIFT_24_NORMAL':
        case 'SHIFT_16_NIGHT':
        case 'SHIFT_12_DAY':
        case 'SHIFT_8_DAY': {
          // If this person is the day's SRC (24h, 16h, 12h, etc.) and user added an SRC NÖBETİ legend icon, apply SRC color; otherwise apply SAĞLIKÇI NÖBETİ color
          if (useSrcLegendColor && legendSrcShiftCell) {
            copyLegendStyleToDayCell(targetCell, legendSrcShiftCell, legendNormalShiftCell);
          } else {
            copyLegendStyleToDayCell(targetCell, legendNormalShiftCell);
          }
          targetCell.value = cellData.hours ?? 24;
          break;
        }
        case 'SHIFT_12_NIGHT': {
          if (useSrcLegendColor && legendSrcShiftCell) {
            copyLegendStyleToDayCell(targetCell, legendSrcShiftCell, legendNormalShiftCell);
          } else {
            copyLegendStyleToDayCell(targetCell, legendNormalShiftCell);
          }
          targetCell.value = '12G';
          break;
        }
        case 'SHIFT_24_REQUEST': {
          // If this person is the day's SRC and user added an SRC NÖBETİ legend icon, highlight with SRC color; otherwise NÖBET İSTEĞİ color
          if (useSrcLegendColor && legendSrcShiftCell) {
            copyLegendStyleToDayCell(targetCell, legendSrcShiftCell, legendNormalShiftCell);
          } else {
            copyLegendStyleToDayCell(targetCell, legendRequestedShiftCell);
          }
          targetCell.value = cellData.hours ?? 24;
          break;
        }
        case 'DONT_WANT_X': {
          // ÖZEL İSTEĞİ (NÖBET İSTEMİYOR) (X)
          copyLegendStyleToDayCell(targetCell, legendDontWantXCell);
          targetCell.value = 'X';
          break;
        }
        case 'ANNUAL_LEAVE_I': {
          // YILLIK İZİN (İ)
          copyLegendStyleToDayCell(targetCell, legendLeaveCell);
          targetCell.value = 'İ';
          break;
        }
        case 'TRAINING_E': {
          // EĞİTİM (E)
          copyLegendStyleToDayCell(targetCell, legendTrainingCell);
          targetCell.value = 'E';
          break;
        }
        case 'UNASSIGNABLE_BLACK': {
          // YAZILAMAZ (İçi siyah boyalı kutu)
          applyUnassignableBlackStyleToDayCell(targetCell, legendBlackCell);
          targetCell.value = null;
          break;
        }
        case 'EMPTY':
        default: {
          // Boş kalan günlerde BAYRAM veya HAFTA SONU ikonu varsa ilgili rengi uygula (kenarlıkları koruyarak)
          targetCell.value = null;
          if (isHoliday && legendHolidayCell) {
            copyLegendFillToCellPreservingStyle(targetCell, legendHolidayCell);
          } else if (isWeekend && legendWeekendCell) {
            copyLegendFillToCellPreservingStyle(targetCell, legendWeekendCell);
          }
          break;
        }
      }
    }
  }

  // 5. Build summary stats strictly for personnel matched/overlapping on THIS target worksheet
  // (never add a separate driver table or personnel not present on this month's sheet, e.g. Yunus Subaşı in December)
  const seenSummaryIds = new Set<string>();
  const targetSheetStatsList: CalculatedPersonnelStatistics[] = [];
  for (const entry of matchedRowEntries) {
    if (!seenSummaryIds.has(entry.matchedStat.person.id)) {
      seenSummaryIds.add(entry.matchedStat.person.id);
      targetSheetStatsList.push(entry.matchedStat);
    }
  }
  const summaryStatsToUse =
    targetSheetStatsList.length > 0
      ? targetSheetStatsList
      : statsList.filter((s) => !isWorkerDriverId(s.person.id));

  const tableVisualLastRow = Math.max(
    mainGridLastRow,
    ...unmatchedRows.map((u) => u.row)
  );

  let summaryCellsFilledCount = populateSummarySectionsInSheet(
    sheet,
    summaryStatsToUse,
    daysInMonth,
    matchedMainRows,
    tableVisualLastRow
  );
  let summaryCreatedOrCloned = false;

  if (summaryCellsFilledCount > 0) {
    // Ensure separate columns/blocks are dynamically opened for 16h, 12h, or 8h shifts if present in this month
    summaryCellsFilledCount += ensureDynamicPartialShiftSummaryColumns(
      sheet,
      summaryStatsToUse,
      daysInMonth,
      matchedMainRows,
      tableVisualLastRow
    );
  } else {
    // Generate a clean "AY SONU NÖBET ÖZETİ" table directly below for the overlapping personnel on this sheet
    summaryCellsFilledCount = appendMonthlySummaryBlockToTemplateSheet(
      sheet,
      summaryStatsToUse,
      data,
      tableVisualLastRow
    );
    summaryCreatedOrCloned = true;
  }

  const outputFileName = `${data.settings.year} Sağlıkçı Nöbet Listeleri.xlsx`;
  return {
    workbook,
    result: {
      sheetName: sheet.name,
      matchedCount: matchedNames.length,
      matchedNames,
      unmatchedRows,
      outputFileName,
      summaryCellsFilledCount,
      srcLegendDetected: Boolean(legendSrcShiftCell),
      summaryCreatedOrCloned,
    },
  };
}

/**
 * Reads the user's uploaded `.xlsx` file, populates only the worksheet matching the
 * prepared schedule month using its internal legend styles, and downloads
 * `${year} Sağlıkçı Nöbet Listeleri.xlsx`.
 */
export async function exportToUserTemplateExcel(
  uploadedFile: File | ArrayBuffer,
  assignments: DailyAssignment[],
  summaries: PersonMonthlySummary[],
  data: StationWorkspaceData
): Promise<UserTemplateExportResult> {
  const fileBuffer =
    uploadedFile instanceof ArrayBuffer ? uploadedFile : await uploadedFile.arrayBuffer();

  const { workbook, result } = await fillUserTemplateKasimWorkbook(
    fileBuffer,
    assignments,
    summaries,
    data
  );

  const outBuffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([outBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = result.outputFileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);

  return result;
}

// ============================================================================
// CALENDAR EXCEL TEMPLATE EXPORT (e.g. NÖBETLER TABLO.xlsx: B..H, rows 4/6/8/10/12/14)
// ============================================================================

export interface CalendarTemplateExportResult {
  sheetName: string;
  filledDaysCount: number;
  clearedOverflowCount: number;
  outputFileName: string;
}

const TURKISH_MONTHS_ASCII_UPPER = [
  'OCAK',
  'SUBAT',
  'MART',
  'NISAN',
  'MAYIS',
  'HAZIRAN',
  'TEMMUZ',
  'AGUSTOS',
  'EYLUL',
  'EKIM',
  'KASIM',
  'ARALIK',
];

function normalizeMonthTokenAscii(raw: string): string {
  return raw
    .replace(/İ/g, 'i')
    .replace(/I/g, 'i')
    .replace(/ı/g, 'i')
    .toLocaleLowerCase('tr-TR')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function collapseDuplicateChars(s: string): string {
  return s.replace(/(.)\1+/g, '$1');
}

function extractSheetYears(normFull: string): number[] {
  const years: number[] = [];
  const regex = /(?:^|[^\d])(20\d{2})(?=[^\d]|$)/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(normFull)) !== null) {
    years.push(Number(m[1]));
  }
  return years;
}

function stripSheetYears(normFull: string): string {
  return normFull.replace(/(^|[^\d])20\d{2}(?=[^\d]|$)/g, '$1 ');
}

function stripSheetMonthBoilerplate(normFull: string): string {
  return stripSheetYears(normFull)
    .replace(/\b(nobet|nobetler|listesi|tablo|tablosu|ayi|ay|takvim|programi)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * When January (month 1) or February (month 2) is selected and the workbook contains an
 * explicit 2027 tab (`OCAK2027`, `ŞUBAT2027`, `OCAK 2027`, `ŞUBAT 2027`), targets 2027 even
 * if the workspace year selector is still on 2026.
 */
function resolveEffectiveTargetYearForMonth(
  workbook: ExcelJS.Workbook,
  targetYear: number,
  targetMonth: number
): number {
  if ((targetMonth === 1 || targetMonth === 2) && targetYear <= 2027) {
    const monthNamesNorm = TURKISH_MONTHS.map((m) => normalizeMonthTokenAscii(m));
    const targetMonthNorm = monthNamesNorm[targetMonth - 1];
    if (targetMonthNorm) {
      const targetCollapsed = collapseDuplicateChars(targetMonthNorm);
      const hasExplicit2027Sheet = workbook.worksheets.some((ws) => {
        const normFull = normalizeMonthTokenAscii(ws.name.trim());
        if (!normFull) return false;
        const years = extractSheetYears(normFull);
        if (!years.includes(2027)) return false;
        const stripped = stripSheetMonthBoilerplate(normFull);
        if (!stripped) return false;
        const tokens = stripped.split(' ').filter(Boolean);
        return (
          stripped === targetMonthNorm ||
          tokens.includes(targetMonthNorm) ||
          collapseDuplicateChars(stripped) === targetCollapsed ||
          tokens.some((t) => collapseDuplicateChars(t) === targetCollapsed)
        );
      });
      if (hasExplicit2027Sheet) return 2027;
    }
  }
  return targetYear;
}

/**
 * Matches the target month worksheet inside an uploaded workbook:
 * - Case & Turkish character insensitive (`ŞUBAT2027`, `SUBAT2027`, `OCAK2027`, `OCAK 2027`)
 * - Extracts 4-digit years even when glued to the month name (`OCAK2027`, `ŞUBAT2027`)
 * - For January/February, prioritizes `OCAK2027` / `ŞUBAT2027` when present
 * - Optionally handles slight spelling variations (e.g. "ARALIK" -> "ARALIKK")
 * - Prioritizes sheets matching the effective target year over yearless sheets and past-year sheets
 */
function findMatchingMonthWorksheet(
  workbook: ExcelJS.Workbook,
  targetYear: number,
  targetMonth: number,
  allowFuzzySpelling: boolean
): ExcelJS.Worksheet | null {
  const monthNamesNorm = TURKISH_MONTHS.map((m) => normalizeMonthTokenAscii(m));
  const targetMonthNorm = monthNamesNorm[targetMonth - 1];
  if (!targetMonthNorm) return null;
  const targetCollapsed = collapseDuplicateChars(targetMonthNorm);
  const effectiveYear = resolveEffectiveTargetYearForMonth(workbook, targetYear, targetMonth);

  let bestSheet: ExcelJS.Worksheet | null = null;
  let bestScore = -Infinity;

  for (const ws of workbook.worksheets) {
    const rawName = ws.name.trim();
    const normFull = normalizeMonthTokenAscii(rawName);
    if (!normFull) continue;

    // Extract 4-digit years even when glued directly after month name (e.g. "OCAK2027", "ŞUBAT2027")
    const years = extractSheetYears(normFull);
    const hasTargetYear = years.includes(effectiveYear);
    const hasOtherYear = years.some((y) => y !== effectiveYear);

    const stripped = stripSheetMonthBoilerplate(normFull);
    if (!stripped) continue;

    const tokens = stripped.split(' ').filter(Boolean);

    // Check if sheet explicitly names a DIFFERENT Turkish month
    const explicitlyAnotherMonth = tokens.some((tok) => {
      const tokCol = collapseDuplicateChars(tok);
      return monthNamesNorm.some(
        (mNorm, idx) =>
          idx !== targetMonth - 1 &&
          (tok === mNorm || tokCol === collapseDuplicateChars(mNorm))
      );
    });
    if (explicitlyAnotherMonth) continue;

    let monthMatchScore = 0;

    if (stripped === targetMonthNorm) {
      // Exact month-only name ("ARALIK") or exact month + year ("OCAK2027", "ŞUBAT2027", "ARALIK 2026")
      monthMatchScore = 1000;
    } else if (tokens.includes(targetMonthNorm)) {
      monthMatchScore = 900;
    } else if (
      allowFuzzySpelling &&
      (collapseDuplicateChars(stripped) === targetCollapsed ||
        tokens.some((t) => collapseDuplicateChars(t) === targetCollapsed))
    ) {
      // Extra repeated character typo like "ARALIKK"
      monthMatchScore = 800;
    } else if (allowFuzzySpelling && normFull.includes(targetMonthNorm)) {
      monthMatchScore = 700;
    } else if (allowFuzzySpelling) {
      // Fuzzy Levenshtein check (<= 2 edits) against tokens
      let bestDist = Infinity;
      for (const tok of [stripped, ...tokens]) {
        if (tok.length < 3) continue;
        const d = levenshteinDistance(tok, targetMonthNorm);
        if (d <= 2 && d < bestDist) {
          bestDist = d;
        }
      }
      if (bestDist <= 2) {
        monthMatchScore = 600 - bestDist * 50;
      }
    }

    if (monthMatchScore === 0) continue;

    // Year prioritization:
    // Priority: exact effective year > yearless sheet (e.g. "OCAK") > other year (e.g. "ARALIK 2025")
    let yearBonus = 0;
    if (hasTargetYear) {
      yearBonus = 200;
      if (normFull.replace(/\s+/g, '') === `${targetMonthNorm}${effectiveYear}`) {
        yearBonus += 10;
      }
    } else if (!hasOtherYear) {
      yearBonus = 150;
    } else {
      yearBonus = -2000;
    }

    const totalScore = monthMatchScore + yearBonus;
    if (totalScore > bestScore) {
      bestScore = totalScore;
      bestSheet = ws;
    }
  }

  return bestSheet;
}

/**
 * Matches the target month worksheet inside a calendar template workbook:
 * - Case & Turkish character insensitive
 * - Handles glued year names (`OCAK2027`, `ŞUBAT2027`) and slight spelling variations (`ARALIKK`)
 * - Prioritizes sheets matching the selected/effective year over yearless or past-year sheets
 */
function findMatchingCalendarSheet(
  workbook: ExcelJS.Workbook,
  targetYear: number,
  targetMonth: number
): ExcelJS.Worksheet | null {
  return findMatchingMonthWorksheet(workbook, targetYear, targetMonth, true);
}

interface ParsedCalendarYMD {
  year: number;
  month: number;
  day: number;
}

function excelSerialToYMD(serial: number): ParsedCalendarYMD | null {
  if (!Number.isFinite(serial) || serial < 20000 || serial > 95000) return null;
  const utcMs = Date.UTC(1899, 11, 30) + Math.round(serial) * 86400000;
  const d = new Date(utcMs + 12 * 3600 * 1000);
  if (isNaN(d.getTime())) return null;
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
  };
}

function ymdToExcelSerial(ymd: ParsedCalendarYMD): number {
  const utcMs = Date.UTC(ymd.year, ymd.month - 1, ymd.day);
  return Math.round((utcMs - Date.UTC(1899, 11, 30)) / 86400000);
}

function parseRawValueToYMD(val: unknown): ParsedCalendarYMD | null {
  if (val === null || val === undefined) return null;

  if (val instanceof Date) {
    if (isNaN(val.getTime())) return null;
    // Shift +12h before reading UTC fields to avoid timezone midnight/leap rounding drift
    const shifted = new Date(val.getTime() + 12 * 3600 * 1000);
    return {
      year: shifted.getUTCFullYear(),
      month: shifted.getUTCMonth() + 1,
      day: shifted.getUTCDate(),
    };
  }

  if (typeof val === 'number') {
    return excelSerialToYMD(val);
  }

  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return null;

    // ISO YYYY-MM-DD (optionally with timestamp)
    const isoMatch = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/);
    if (isoMatch) {
      const y = Number(isoMatch[1]);
      const m = Number(isoMatch[2]);
      const d = Number(isoMatch[3]);
      if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
        return { year: y, month: m, day: d };
      }
    }

    // DD.MM.YYYY or DD/MM/YYYY or DD-MM-YYYY
    const dmyMatch = trimmed.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})(?:\s.*)?$/);
    if (dmyMatch) {
      const d = Number(dmyMatch[1]);
      const m = Number(dmyMatch[2]);
      const y = Number(dmyMatch[3]);
      if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
        return { year: y, month: m, day: d };
      }
    }

    // Numeric serial string
    if (/^\d{5}(\.\d+)?$/.test(trimmed)) {
      return excelSerialToYMD(Number(trimmed));
    }

    return null;
  }

  if (typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    if ('result' in obj && obj.result !== undefined && obj.result !== null) {
      return parseRawValueToYMD(obj.result);
    }
    if ('richText' in obj && Array.isArray(obj.richText)) {
      const txt = obj.richText.map((p: { text?: string }) => p.text || '').join('');
      return parseRawValueToYMD(txt);
    }
    if ('text' in obj && typeof obj.text === 'string') {
      return parseRawValueToYMD(obj.text);
    }
  }

  return null;
}

function colLettersToIndex(letters: string): number {
  let num = 0;
  const upper = letters.toUpperCase();
  for (let i = 0; i < upper.length; i++) {
    num = num * 26 + (upper.charCodeAt(i) - 64);
  }
  return num;
}

/**
 * Fallback resolver when a calendar formula cell (e.g. `=B4+1` or `=DATE(2026,12,1)`) has no cached `result`.
 */
function resolveCalendarCellDateYMD(
  sheet: ExcelJS.Worksheet,
  row: number,
  col: number,
  visited = new Set<string>()
): ParsedCalendarYMD | null {
  const master = getMasterCell(sheet, row, col);
  if (visited.has(master.address)) return null;
  visited.add(master.address);

  const val = master.value;
  if (val === null || val === undefined) return null;

  const direct = parseRawValueToYMD(val);
  if (direct) return direct;

  if (typeof val === 'object' && 'formula' in val && typeof val.formula === 'string') {
    const f = val.formula.trim().replace(/^=/, '');

    // Match DATE(y, m, d) or TARİH(y, m, d)
    const dateFn = f.match(/^(?:DATE|TAR[İI]H)\s*\(\s*(\d{4})\s*[,;]\s*(\d{1,2})\s*[,;]\s*(\d{1,2})\s*\)$/i);
    if (dateFn) {
      return {
        year: Number(dateFn[1]),
        month: Number(dateFn[2]),
        day: Number(dateFn[3]),
      };
    }

    // Match simple relative offset e.g. B4+1, $B$4+1, H4-1
    const refOffset = f.match(/^\$?([A-Z]{1,3})\$?(\d+)\s*([+-])\s*(\d+)$/i);
    if (refOffset) {
      const refCol = colLettersToIndex(refOffset[1]);
      const refRow = Number(refOffset[2]);
      const sign = refOffset[3] === '-' ? -1 : 1;
      const offset = Number(refOffset[4]);
      const baseYMD = resolveCalendarCellDateYMD(sheet, refRow, refCol, visited);
      if (baseYMD) {
        return excelSerialToYMD(ymdToExcelSerial(baseYMD) + sign * offset);
      }
    }

    // Direct cell reference e.g. =B4
    const directRef = f.match(/^\$?([A-Z]{1,3})\$?(\d+)$/i);
    if (directRef) {
      const refCol = colLettersToIndex(directRef[1]);
      const refRow = Number(directRef[2]);
      return resolveCalendarCellDateYMD(sheet, refRow, refCol, visited);
    }
  }

  return null;
}

function getShiftSortMinutesSince0900(startTime: string): number {
  const [hStr, mStr] = (startTime || '09:00').split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (!Number.isFinite(h)) return 0;
  const adjH = h < 9 ? h + 24 : h;
  return (adjH - 9) * 60 + (Number.isFinite(m) ? m : 0);
}

/**
 * Extracts only the first given name (strips surnames and secondary given names)
 * in Turkish uppercase (e.g. "Muhammed Kaya" -> "MUHAMMED", "Burak Samed Çakır" -> "BURAK").
 */
function extractFirstNameUpperTR(rawFullName: string): string {
  const cleaned = rawFullName.replace(/^\s*\d+\s*[-.)]\s*/, '').trim();
  const firstToken = cleaned.split(/\s+/)[0] || cleaned;
  return firstToken.toLocaleUpperCase('tr-TR');
}

/**
 * Formats a single role's segments (`day.es`, `day.ysp`, or `day.src`) for the calendar cell:
 * - Excludes synthetic Worker Driver (`İŞÇİ SÜRÜCÜ`, even if given a custom display name like "Hasan Yetim")
 *   so e.g. `hasan yetim(8)/Burak(16)` becomes just `BURAK(16)`.
 * - First name only in Turkish UPPERCASE (`MUHAMMED`, `BURAK`, `AYNUR`, `EMİN`)
 * - Full 24h single assignment -> `AYNUR` (no hour suffix)
 * - Split 8-16 / 12-12 (or <24h) -> `MUHAMMED(8)/AYNUR(16)` or `BURAK(16)`
 */
function formatCalendarRoleLine(
  segs: AssignmentSegment[],
  personMap: Map<string, Person>
): string {
  const realSegs = (segs || []).filter((s) => !isWorkerDriverId(s.personId));
  if (realSegs.length === 0) return '';

  const getFirstUpperName = (seg: AssignmentSegment): string => {
    const rawName = personMap.get(seg.personId)?.name || seg.personId;
    return extractFirstNameUpperTR(rawName);
  };

  const sorted = [...realSegs].sort(
    (a, b) =>
      getShiftSortMinutesSince0900(a.startTime) - getShiftSortMinutesSince0900(b.startTime)
  );

  if (sorted.length === 1 && sorted[0].hours === 24) {
    return getFirstUpperName(sorted[0]);
  }

  return sorted.map((s) => `${getFirstUpperName(s)}(${s.hours})`).join('/');
}

/**
 * Estimates the rendered pixel width of a single uppercase line at `fontSizePt`
 * including Excel's GDI character spacing cushion so trailing tokens like `(16)` never wrap.
 */
function estimateCalendarLineWidthPx(
  text: string,
  fontSizePt: number,
  fontName: string,
  isBold: boolean
): number {
  if (!text) return 0;
  let units = 0;
  for (const ch of text) {
    if (ch === ' ') {
      units += 0.28;
    } else if (ch === '(' || ch === ')' || ch === '/' || ch === '.' || ch === ',' || ch === '-') {
      units += 0.45;
    } else if (ch === 'I' || ch === 'İ' || ch === 'J') {
      units += 0.46;
    } else if (ch >= '0' && ch <= '9') {
      units += 0.58;
    } else if ('CEFLPSTZÇŞ'.includes(ch)) {
      units += 0.68;
    } else if ('GMQW'.includes(ch)) {
      units += 0.94;
    } else {
      units += 0.78;
    }
  }
  const fontScale = normalizeMonthTokenAscii(fontName).includes('calibri light') ? 1.0 : 1.05;
  const boldScale = isBold ? 1.08 : 1.0;
  const gdiWrapBuffer = 1.12;
  return units * fontSizePt * fontScale * boldScale * gdiWrapBuffer;
}

/**
 * Formats a line for the calendar cell:
 * - If it has a `/` (split shift such as `MUHAMMED(8)/AYNUR(16)`) and does NOT fit on a single
 *   line at `baseFontSize`, breaks right BEFORE `/` so the second part starts with `/` on the
 *   next line (`MUHAMMED(8)\n/AYNUR(16)`).
 * - Otherwise returns the line unchanged.
 */
function wrapSplitLineBeforeSlashIfNeeded(
  lineText: string,
  usableWidthPx: number,
  baseFontSize: number,
  fontName: string,
  isBold: boolean
): string[] {
  if (!lineText) return [''];
  const estPx = estimateCalendarLineWidthPx(lineText, baseFontSize, fontName, isBold);
  if (estPx <= usableWidthPx || !lineText.includes('/')) {
    return [lineText];
  }
  const slashIdx = lineText.lastIndexOf('/');
  const before = lineText.slice(0, slashIdx).trimEnd();
  const fromSlash = lineText.slice(slashIdx).trimStart();
  if (!before || !fromSlash) return [lineText];
  return [before, fromSlash];
}

/**
 * Computes the usable inner horizontal pixel width of a calendar cell (including horizontal merges).
 */
function getCalendarCellUsableWidthPx(
  sheet: ExcelJS.Worksheet,
  span: CellSpan
): number {
  const defaultWidth = sheet.properties?.defaultColWidth || 16;
  let totalExcelWidth = 0;
  for (let c = span.startCol; c <= span.endCol; c++) {
    const colObj = sheet.getColumn(c);
    totalExcelWidth +=
      typeof colObj.width === 'number' && colObj.width > 0 ? colObj.width : defaultWidth;
  }
  const approxPx = Math.floor(totalExcelWidth * 7 + 5);
  return Math.max(40, approxPx - 12);
}

/**
 * Populates a monthly calendar-grid Excel workbook (e.g. `NÖBETLER TABLO.xlsx`) without
 * altering existing formulas (`=takvim`, `=INDEX(...)`), merged cells, borders, colors, or layout.
 * - Matches target month worksheet (case/typo tolerant, prioritizing exact/current year).
 * - Scans Columns B..H (`col = 2..8`) across date rows `[4, 6, 8, 10, 12, 14]`.
 * - Writes 3-role shift team (`E.S.\nYSP\nSRC`) with first names only at uniform normal font size;
 *   if a split line like `MUHAMMED(8)/AYNUR(16)` does not fit on 1 line, splits before `/` so
 *   `/AYNUR(16)` continues cleanly on the next line.
 * - Clears cells below dates belonging to previous/next months.
 */
export async function fillCalendarTemplateWorkbook(
  uploadedFileBuffer: ArrayBuffer,
  assignments: DailyAssignment[],
  data: StationWorkspaceData
): Promise<{ workbook: ExcelJS.Workbook; result: CalendarTemplateExportResult }> {
  const ExcelJSLib = getExcelJSRuntime();
  const workbook = new ExcelJSLib.Workbook();
  await workbook.xlsx.load(uploadedFileBuffer);

  const { year, month } = data.settings;
  const targetMonthTR = TURKISH_MONTHS[month - 1] || 'Ay';
  const targetMonthUpper = targetMonthTR.toLocaleUpperCase('tr-TR');
  const monthSlug =
    TURKISH_MONTHS_ASCII_UPPER[month - 1] || toSafeFileSlug(targetMonthTR).toUpperCase();

  const sheet = findMatchingCalendarSheet(workbook, year, month);
  if (!sheet) {
    throw new Error(
      `Yüklenen Excel dosyasında '${targetMonthUpper}' ayına ait takvim sekmesi bulunamadı.`
    );
  }

  const effectiveYear = resolveEffectiveTargetYearForMonth(workbook, year, month);
  const matchedSheetYears = extractSheetYears(normalizeMonthTokenAscii(sheet.name.trim()));
  const calendarExpectedYear =
    matchedSheetYears.length === 1 ? matchedSheetYears[0] : effectiveYear;
  const daysInMonth = getDaysInMonth(calendarExpectedYear, month);
  const personMap = new Map<string, Person>(data.personnel.map((p) => [p.id, p]));
  const dayAssignmentMap = new Map<number, DailyAssignment>(
    assignments.map((a) => [a.dayOfMonth, a])
  );

  const spanMap = getCellSpanMap(sheet, 18, 12);
  const dateRows = [4, 6, 8, 10, 12, 14];
  let filledDaysCount = 0;
  let clearedOverflowCount = 0;

  for (const dateRow of dateRows) {
    // Skip row 14 if the template doesn't use a 6th calendar week at all
    if (dateRow === 14) {
      let row14HasAnyContent = false;
      for (let col = 2; col <= 8; col++) {
        const val = getMasterCell(sheet, dateRow, col).value;
        if (val !== null && val !== undefined && String(val).trim() !== '') {
          row14HasAnyContent = true;
          break;
        }
      }
      if (!row14HasAnyContent) continue;
    }

    const shiftRow = dateRow + 1;

    for (let col = 2; col <= 8; col++) {
      const ymd = resolveCalendarCellDateYMD(sheet, dateRow, col);
      const shiftCell = getMasterCell(sheet, shiftRow, col);

      const isTargetMonthDate =
        ymd !== null &&
        ymd.year === calendarExpectedYear &&
        ymd.month === month &&
        ymd.day >= 1 &&
        ymd.day <= daysInMonth;

      if (!isTargetMonthDate) {
        // Out-of-month (overflow from previous/next month or empty calendar slot): leave/clear empty
        if (shiftCell.value !== null && shiftCell.value !== undefined) {
          shiftCell.value = null;
          clearedOverflowCount++;
        } else {
          shiftCell.value = null;
        }
        continue;
      }

      const dayAssign = dayAssignmentMap.get(ymd.day);
      if (!dayAssign) {
        shiftCell.value = null;
        continue;
      }

      // Format shift cell while preserving existing borders, fills, font color, and bold flags
      const existingStyle: Partial<ExcelJS.Style> = shiftCell.style
        ? JSON.parse(JSON.stringify(shiftCell.style))
        : {};
      const existingFont = existingStyle.font ? { ...existingStyle.font } : {};
      const baseFontName = existingFont.name || 'Calibri Light';
      const existingFontSize = existingFont.size;
      const baseFontSize =
        existingFontSize === 11 || existingFontSize === 12 ? existingFontSize : 11;
      const isBold = Boolean(existingFont.bold);

      const esLine = formatCalendarRoleLine(dayAssign.es, personMap);
      const yspLine = formatCalendarRoleLine(dayAssign.ysp, personMap);
      const srcLine = formatCalendarRoleLine(dayAssign.src, personMap);

      const shiftSpan = getSpanForCell(sheet, spanMap, shiftRow, col);
      const usableWidthPx = getCalendarCellUsableWidthPx(sheet, shiftSpan);

      const finalLines: string[] = [
        ...wrapSplitLineBeforeSlashIfNeeded(esLine, usableWidthPx, baseFontSize, baseFontName, isBold),
        ...wrapSplitLineBeforeSlashIfNeeded(yspLine, usableWidthPx, baseFontSize, baseFontName, isBold),
        ...wrapSplitLineBeforeSlashIfNeeded(srcLine, usableWidthPx, baseFontSize, baseFontName, isBold),
      ];

      shiftCell.value = finalLines.join('\n');

      shiftCell.style = {
        ...existingStyle,
        alignment: {
          ...(existingStyle.alignment || {}),
          horizontal: 'center',
          vertical: 'middle',
          wrapText: true,
        },
        font: {
          ...existingFont,
          name: baseFontName,
          size: baseFontSize,
        },
      } as ExcelJS.Style;

      // Ensure unset row height accommodates wrapped lines cleanly without altering sized template rows
      const rowObj = sheet.getRow(shiftRow);
      if (!rowObj.height) {
        rowObj.height = Math.max(48, finalLines.length * 16);
      }

      filledDaysCount++;
    }
  }

  const outputFileName = `NOBET_LISTESI_${monthSlug}_${calendarExpectedYear}.xlsx`;
  return {
    workbook,
    result: {
      sheetName: sheet.name,
      filledDaysCount,
      clearedOverflowCount,
      outputFileName,
    },
  };
}

/**
 * Reads the user's uploaded calendar `.xlsx` workbook, fills the selected month's daily cells
 * (`B..H`, rows `5, 7, 9, 11, 13, 15`) while preserving all formulas/formatting/other sheets,
 * and downloads `NOBET_LISTESI_[AY]_[YIL].xlsx`.
 */
export async function exportToCalendarTemplateExcel(
  uploadedFile: File | ArrayBuffer,
  assignments: DailyAssignment[],
  data: StationWorkspaceData
): Promise<CalendarTemplateExportResult> {
  const fileBuffer =
    uploadedFile instanceof ArrayBuffer ? uploadedFile : await uploadedFile.arrayBuffer();
  const { workbook, result } = await fillCalendarTemplateWorkbook(
    fileBuffer,
    assignments,
    data
  );
  const outBuffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([outBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = result.outputFileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return result;
}


