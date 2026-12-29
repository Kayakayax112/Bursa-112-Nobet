import { jsPDF } from 'jspdf';
import {
  AssignmentSegment,
  DailyAssignment,
  getDaysInMonth,
  getWorkerDriverDisplayNameById,
  isTurkishOfficialHoliday,
  isWorkerDriverId,
  makeDateStr,
  Person,
  StationWorkspaceData,
  TURKISH_MONTHS,
} from '../types/models';

export interface PdfExportOptions {
  layoutMode?: 'AUTO_READABLE' | 'SINGLE_PAGE';
  orientation?: 'portrait' | 'landscape';
}

export interface PdfCalendarCell {
  dateStr: string | null;
  dayOfMonth: number | null;
  weekdayIndex: number; // 0 = Pazartesi ... 6 = Pazar
  isWeekend: boolean; // Cumartesi (5) veya Pazar (6)
  isOfficialHoliday: boolean; // Resmi tatil (sadece o günün kutucuğu gri)
  isGrayCell: boolean; // isWeekend || isOfficialHoliday
  assignment: DailyAssignment | null;
}

export interface PdfCalendarWeek {
  weekIndex: number;
  cells: PdfCalendarCell[]; // always length 7 (Pzt..Paz)
}

export interface PdfLayoutSpecification {
  orientation: 'landscape' | 'portrait';
  pageWidthMM: number;
  pageHeightMM: number;
  pageWidthPt: number;
  pageHeightPt: number;
  marginXMM: number;
  marginTopMM: number;
  marginBottomMM: number;
  marginXPt: number;
  marginTopPt: number;
  marginBottomPt: number;
  headerBannerHeightMM: number;
  tableHeaderHeightMM: number;
  dayNumberRowHeightMM: number;
  dutyRowHeightMM: number;
  headerBannerHeightPt: number;
  tableHeaderHeightPt: number;
  dayNumberRowHeightPt: number;
  dutyRowHeightPt: number;
  rowHeightMM: number;
  rowHeightPt: number;
  colWidthMM: number;
  colWidthsPt: number[];
  weekCount: number;
  bottomY: number;
  fitsSinglePage: boolean;
  daysCount: number;
}

export interface PersonBadgeStyle {
  bgHex: string;
  textHex: '#FFFFFF' | '#000000';
}

export const CALENDAR_WEEKDAYS_TR = [
  'PAZARTESİ',
  'SALI',
  'ÇARŞAMBA',
  'PERŞEMBE',
  'CUMA',
  'CUMARTESİ',
  'PAZAR',
] as const;

const PT_TO_MM = 25.4 / 72; // 1pt = 0.35277778 mm
const MM_TO_PT = 72 / 25.4; // 1mm = 2.83464567 pt

function canonicalizePersonKey(rawName: string): string {
  return rawName
    .trim()
    .toLocaleUpperCase('tr-TR')
    .replace(/Ğ/g, 'G')
    .replace(/Ü/g, 'U')
    .replace(/Ş/g, 'S')
    .replace(/İ/g, 'I')
    .replace(/İ/g, 'I')
    .replace(/Ö/g, 'O')
    .replace(/Ç/g, 'C')
    .replace(/\s+/g, ' ');
}

const EXACT_PERSON_BADGE_MAP: Record<string, PersonBadgeStyle> = {
  'MUSTAFA AKIN': { bgHex: '#000000', textHex: '#FFFFFF' },
  'BURAK SAMED CAKIR': { bgHex: '#FF0090', textHex: '#FFFFFF' },
  'BURAK SAMET CAKIR': { bgHex: '#FF0090', textHex: '#FFFFFF' },
  'EMIN EMEL': { bgHex: '#FFF000', textHex: '#000000' },
  'MUHAMMED KAYA': { bgHex: '#0055FF', textHex: '#FFFFFF' },
  'AYSEN TUNA': { bgHex: '#9D00FF', textHex: '#FFFFFF' },
  'CANSU TOSUN': { bgHex: '#00E640', textHex: '#000000' },
  'BUSRA NUR KULAZ': { bgHex: '#00E5FF', textHex: '#000000' },
  'ABDULLAH ISCEN': { bgHex: '#FF5E00', textHex: '#FFFFFF' },
  'HUSEYIN ONDUC': { bgHex: '#FF0000', textHex: '#FFFFFF' },
  'MEHMET CELIK': { bgHex: '#80FF00', textHex: '#000000' },
  'UBEYDULLAH ATICI': { bgHex: '#2A00B8', textHex: '#FFFFFF' },
  'AYNUR UYGUR': { bgHex: '#FFA800', textHex: '#000000' },
  'ZEYNEP DEMIR': { bgHex: '#D500F9', textHex: '#FFFFFF' },
  'BURAK YILMAZ': { bgHex: '#FF0090', textHex: '#FFFFFF' },
  'ELIF CELIK': { bgHex: '#00E640', textHex: '#000000' },
  'EMRE SAHIN': { bgHex: '#FFF000', textHex: '#000000' },
  'SELIN ARSLAN': { bgHex: '#00E5FF', textHex: '#000000' },
  'AHMET KOC': { bgHex: '#FF0000', textHex: '#FFFFFF' },
  'SERKAN AYDIN': { bgHex: '#FF5E00', textHex: '#FFFFFF' },
  'GOKHAN OZKAN': { bgHex: '#80FF00', textHex: '#000000' },
  'HAKAN POLAT': { bgHex: '#2A00B8', textHex: '#FFFFFF' },
};

const FALLBACK_BADGE_PALETTE: PersonBadgeStyle[] = [
  { bgHex: '#0055FF', textHex: '#FFFFFF' },
  { bgHex: '#FF0000', textHex: '#FFFFFF' },
  { bgHex: '#00E640', textHex: '#000000' },
  { bgHex: '#FF0090', textHex: '#FFFFFF' },
  { bgHex: '#FFF000', textHex: '#000000' },
  { bgHex: '#9D00FF', textHex: '#FFFFFF' },
  { bgHex: '#00E5FF', textHex: '#000000' },
  { bgHex: '#FF5E00', textHex: '#FFFFFF' },
  { bgHex: '#80FF00', textHex: '#000000' },
  { bgHex: '#D500F9', textHex: '#FFFFFF' },
  { bgHex: '#FFA800', textHex: '#000000' },
  { bgHex: '#2A00B8', textHex: '#FFFFFF' },
  { bgHex: '#00BFA5', textHex: '#000000' },
  { bgHex: '#AA00FF', textHex: '#FFFFFF' },
];

export function getPersonBadgeStyle(
  personName: string,
  personIndexFallback = 0
): PersonBadgeStyle {
  const key = canonicalizePersonKey(personName);
  if (EXACT_PERSON_BADGE_MAP[key]) {
    return EXACT_PERSON_BADGE_MAP[key];
  }
  if (personIndexFallback >= 0) {
    return FALLBACK_BADGE_PALETTE[personIndexFallback % FALLBACK_BADGE_PALETTE.length];
  }
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return FALLBACK_BADGE_PALETTE[hash % FALLBACK_BADGE_PALETTE.length];
}

export function formatPersonBadgeName(rawName: string): string {
  return rawName
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map(
      (part) =>
        part.charAt(0).toLocaleUpperCase('tr-TR') +
        part.slice(1).toLocaleLowerCase('tr-TR')
    )
    .join(' ');
}

/**
 * Formats a personnel name in Turkish UPPERCASE using ONLY the first name
 * (no surname; for double/compound first names, uses only the first word).
 * Preserves generic default worker driver labels ("İŞÇİ SÜRÜCÜ 1" / "İŞÇİ SÜRÜCÜ 2")
 * so dual worker drivers remain distinguishable.
 */
export function formatCalendarPersonNameUpper(rawName: string): string {
  const normalized = rawName.trim().replace(/\s+/g, ' ');
  if (!normalized) return '';
  const upper = normalized.toLocaleUpperCase('tr-TR');
  if (/^İŞÇİ(\s+SÜRÜCÜ)?(\s+\d+)?$/.test(upper)) {
    return upper;
  }
  return normalized.split(' ')[0].toLocaleUpperCase('tr-TR');
}

function getShiftStartSortOrder(startTime: AssignmentSegment['startTime']): number {
  if (startTime === '09:00') return 0;
  if (startTime === '17:00') return 1;
  if (startTime === '21:00') return 2;
  return 99;
}

/**
 * Formats one role's segments (E.S., YSP, or SRC) into uppercase stacked lines:
 * - Single 24h person: ["MUHAMMED"]
 * - 12+12 split: ["MUHAMMED", "/MEHMET"] (no hour numbers, no space after '/')
 * - Non-12+12 split (e.g. 8+16, 16+8, 8+8+8): ["MUHAMMED(8)", "/MEHMET(16)"]
 *   (no space before '(' and no space after '/')
 * Always sorted chronologically so the morning worker is first and evening/night worker follows.
 */
export function formatRoleDutyLines(
  segs: AssignmentSegment[],
  resolveRawName: (personId: string) => string
): string[] {
  if (!segs || segs.length === 0) return [];

  const sorted = [...segs].sort(
    (a, b) => getShiftStartSortOrder(a.startTime) - getShiftStartSortOrder(b.startTime)
  );

  if (sorted.length === 1) {
    return [formatCalendarPersonNameUpper(resolveRawName(sorted[0].personId))];
  }

  const isExact12_12 =
    sorted.length === 2 && sorted[0].hours === 12 && sorted[1].hours === 12;

  return sorted.map((seg, idx) => {
    const upperName = formatCalendarPersonNameUpper(resolveRawName(seg.personId));
    const prefix = idx === 0 ? '' : '/';
    const hourSuffix = isExact12_12 ? '' : `(${seg.hours})`;
    return `${prefix}${upperName}${hourSuffix}`;
  });
}

/**
 * Builds the 7-column (Pazartesi..Pazar) calendar grid for the selected year/month.
 */
export function buildCalendarPdfWeeks(
  year: number,
  month: number,
  assignments: DailyAssignment[]
): PdfCalendarWeek[] {
  const daysInMonth = getDaysInMonth(year, month);
  const assignmentByDate = new Map<string, DailyAssignment>();
  for (const a of assignments) {
    assignmentByDate.set(a.date, a);
  }

  // Convert JS getDay() (0=Sun..6=Sat) to Monday-first index (0=Mon..6=Sun)
  const firstDowJs = new Date(year, month - 1, 1, 12, 0, 0).getDay();
  const startOffset = (firstDowJs + 6) % 7;
  const totalSlots = Math.ceil((startOffset + daysInMonth) / 7) * 7;
  const weekCount = totalSlots / 7;

  const weeks: PdfCalendarWeek[] = [];
  for (let w = 0; w < weekCount; w++) {
    const cells: PdfCalendarCell[] = [];
    for (let dow = 0; dow < 7; dow++) {
      const slotIndex = w * 7 + dow;
      const dayNum = slotIndex - startOffset + 1;
      const isWeekend = dow === 5 || dow === 6; // Cumartesi veya Pazar

      if (dayNum >= 1 && dayNum <= daysInMonth) {
        const dateStr = makeDateStr(year, month, dayNum);
        const isOfficialHoliday = isTurkishOfficialHoliday(dateStr);
        cells.push({
          dateStr,
          dayOfMonth: dayNum,
          weekdayIndex: dow,
          isWeekend,
          isOfficialHoliday,
          isGrayCell: isWeekend || isOfficialHoliday,
          assignment: assignmentByDate.get(dateStr) || null,
        });
      } else {
        cells.push({
          dateStr: null,
          dayOfMonth: null,
          weekdayIndex: dow,
          isWeekend,
          isOfficialHoliday: false,
          isGrayCell: isWeekend,
          assignment: null,
        });
      }
    }
    weeks.push({ weekIndex: w, cells });
  }

  return weeks;
}

/**
 * Returns the requested monthly export title in Turkish UPPERCASE, e.g. "EKİM NÖBET LİSTESİ".
 */
export function getCalendarPdfTitle(year: number, month: number): string {
  const monthNameTR = TURKISH_MONTHS[month - 1] || '';
  const monthUpper = monthNameTR.toLocaleUpperCase('tr-TR');
  return `${monthUpper} NÖBET LİSTESİ`.trim() || `${year} NÖBET LİSTESİ`;
}

/**
 * Returns the requested export filename based on month name, e.g. "Ekim Nöbet.pdf".
 */
export function getPdfExportFilename(month: number): string {
  const monthNameTR = TURKISH_MONTHS[month - 1] || 'Ay';
  return `${monthNameTR} Nöbet.pdf`;
}

/**
 * Computes full-page A4 Landscape (default) calendar geometry so the table fills the entire A4 sheet
 * cleanly without looking small across 4-, 5-, or 6-week months.
 */
export function getPdfLayoutSpecification(
  assignments: DailyAssignment[],
  data: StationWorkspaceData,
  options: PdfExportOptions = { layoutMode: 'SINGLE_PAGE', orientation: 'landscape' }
): PdfLayoutSpecification {
  const orientation = options.orientation || 'landscape';
  const pageWidthMM = orientation === 'portrait' ? 210 : 297;
  const pageHeightMM = orientation === 'portrait' ? 297 : 210;
  const pageWidthPt = pageWidthMM * MM_TO_PT;
  const pageHeightPt = pageHeightMM * MM_TO_PT;

  const { year, month } = data.settings;
  const weeks = buildCalendarPdfWeeks(year, month, assignments);
  const weekCount = Math.max(1, weeks.length);

  // Tight balanced margins so the calendar table spans almost the entire A4 page
  const marginXMM = 6;
  const marginTopMM = 5.5;
  const marginBottomMM = 5.5;

  const headerBannerHeightMM = orientation === 'landscape' ? 11.5 : 13;
  const tableHeaderHeightMM = orientation === 'landscape' ? 9 : 10;

  const availableWeeksHeightMM =
    pageHeightMM - marginTopMM - marginBottomMM - headerBannerHeightMM - tableHeaderHeightMM;
  const weekBlockHeightMM = availableWeeksHeightMM / weekCount;

  // Compact crisp day number bar + spacious duty box underneath
  const dayNumberRowHeightMM =
    weekCount >= 6
      ? orientation === 'landscape'
        ? 5.8
        : 7.5
      : weekCount === 5
      ? orientation === 'landscape'
        ? 6.6
        : 8.5
      : orientation === 'landscape'
      ? 7.5
      : 9.5;
  const dutyRowHeightMM = Math.max(10, weekBlockHeightMM - dayNumberRowHeightMM);

  const contentWidthMM = pageWidthMM - marginXMM * 2;
  const colWidthMM = contentWidthMM / 7;
  const colWidthsPt = Array.from({ length: 7 }, () => colWidthMM * MM_TO_PT);

  const bottomY =
    marginTopMM +
    headerBannerHeightMM +
    tableHeaderHeightMM +
    (dayNumberRowHeightMM + dutyRowHeightMM) * weekCount;

  return {
    orientation,
    pageWidthMM,
    pageHeightMM,
    pageWidthPt,
    pageHeightPt,
    marginXMM,
    marginTopMM,
    marginBottomMM,
    marginXPt: marginXMM * MM_TO_PT,
    marginTopPt: marginTopMM * MM_TO_PT,
    marginBottomPt: marginBottomMM * MM_TO_PT,
    headerBannerHeightMM,
    tableHeaderHeightMM,
    dayNumberRowHeightMM,
    dutyRowHeightMM,
    headerBannerHeightPt: headerBannerHeightMM * MM_TO_PT,
    tableHeaderHeightPt: tableHeaderHeightMM * MM_TO_PT,
    dayNumberRowHeightPt: dayNumberRowHeightMM * MM_TO_PT,
    dutyRowHeightPt: dutyRowHeightMM * MM_TO_PT,
    rowHeightMM: weekBlockHeightMM,
    rowHeightPt: weekBlockHeightMM * MM_TO_PT,
    colWidthMM,
    colWidthsPt,
    weekCount,
    bottomY,
    fitsSinglePage: bottomY <= pageHeightMM - marginBottomMM + 0.05,
    daysCount: Math.max(1, assignments.length),
  };
}

function toAsciiFallbackIfNeeded(text: string, hasUnicodeFont: boolean): string {
  if (hasUnicodeFont) return text;
  return text
    .replace(/Ğ/g, 'G')
    .replace(/ğ/g, 'g')
    .replace(/Ü/g, 'U')
    .replace(/ü/g, 'u')
    .replace(/Ş/g, 'S')
    .replace(/ş/g, 's')
    .replace(/İ/g, 'I')
    .replace(/ı/g, 'i')
    .replace(/Ö/g, 'O')
    .replace(/ö/g, 'o')
    .replace(/Ç/g, 'C')
    .replace(/ç/g, 'c')
    .replace(/—/g, '-')
    .replace(/–/g, '-');
}

interface RoleBlockLines {
  es: string[];
  ysp: string[];
  src: string[];
}

function collectCellRoleLines(
  assignment: DailyAssignment | null,
  resolveRawName: (personId: string) => string
): RoleBlockLines {
  if (!assignment) return { es: [], ysp: [], src: [] };
  return {
    es: formatRoleDutyLines(assignment.es, resolveRawName),
    ysp: formatRoleDutyLines(assignment.ysp, resolveRawName),
    src: formatRoleDutyLines(assignment.src, resolveRawName),
  };
}

/**
 * Generates a crisp, monochrome (black/white/gray) single-page A4 Landscape calendar PDF:
 * - Full-page width & height table with tight balanced margins
 * - Title: "{AY} NÖBET LİSTESİ" (all uppercase, bold, centered)
 * - Weekday header: PAZARTESİ | SALI | ÇARŞAMBA | PERŞEMBE | CUMA | CUMARTESİ | PAZAR
 * - Weekend columns (Cumartesi & Pazar) shaded gray top-to-bottom
 * - Official holiday days shaded gray ONLY for that specific day's cells (number + duty box)
 * - Day numbers under weekday headers, stacked centered uppercase names underneath:
 *   E.S. -> YSP -> SRC (splits formatted without spaces after '/' or before '(')
 */
export function generateSchedulePdfDocument(
  assignments: DailyAssignment[],
  data: StationWorkspaceData,
  options: PdfExportOptions = { layoutMode: 'SINGLE_PAGE', orientation: 'landscape' }
): jsPDF {
  const effectiveOptions: PdfExportOptions = {
    layoutMode: options.layoutMode || 'SINGLE_PAGE',
    orientation: options.orientation || 'landscape',
  };

  const spec = getPdfLayoutSpecification(assignments, data, effectiveOptions);
  const { year, month } = data.settings;
  const weeks = buildCalendarPdfWeeks(year, month, assignments);
  const titleText = getCalendarPdfTitle(year, month);
  const personMap = new Map<string, Person>(data.personnel.map((p) => [p.id, p]));

  const resolveRawName = (personId: string): string => {
    if (isWorkerDriverId(personId)) {
      return getWorkerDriverDisplayNameById(personId, data.settings);
    }
    return personMap.get(personId)?.name || personId;
  };

  const pdf = new jsPDF({
    orientation: spec.orientation,
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const GRAY_HEADER_BG = '#D1D5DB'; // Weekend weekday header gray
  const GRAY_CELL_BG = '#E2E4E8'; // Weekend column & official holiday cell gray
  const WHITE_BG = '#FFFFFF';
  const BORDER_DARK = '#111827';
  const BORDER_MID = '#374151';
  const TEXT_BLACK = '#000000';

  const hasBrowserCanvas =
    typeof document !== 'undefined' && typeof document.createElement === 'function';

  if (hasBrowserCanvas) {
    // High-DPI canvas (4 px per pt -> ~3368 x 2381 px for A4 Landscape)
    const SCALE = 4;
    const canvasW = Math.round(spec.pageWidthPt * SCALE);
    const canvasH = Math.round(spec.pageHeightPt * SCALE);

    const canvas = document.createElement('canvas');
    canvas.width = canvasW;
    canvas.height = canvasH;
    const ctx = canvas.getContext('2d')!;

    // 1. Pure white page background
    ctx.fillStyle = WHITE_BG;
    ctx.fillRect(0, 0, canvasW, canvasH);

    const marginX = spec.marginXPt * SCALE;
    const marginTop = spec.marginTopPt * SCALE;
    const contentW = canvasW - marginX * 2;
    const colW = contentW / 7;

    // 2. Centered Uppercase Title: "EKİM NÖBET LİSTESİ"
    ctx.fillStyle = TEXT_BLACK;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const titleFontPx = (spec.orientation === 'landscape' ? 18 : 17) * SCALE;
    ctx.font = `800 ${titleFontPx}px "Plus Jakarta Sans", Arial, sans-serif`;
    ctx.fillText(
      titleText,
      canvasW / 2,
      marginTop + (spec.headerBannerHeightPt * 0.48) * SCALE
    );

    const tableTop = (spec.marginTopPt + spec.headerBannerHeightPt) * SCALE;
    const headerH = spec.tableHeaderHeightPt * SCALE;
    const dayNumH = spec.dayNumberRowHeightPt * SCALE;
    const dutyH = spec.dutyRowHeightPt * SCALE;

    // 3. Weekday Header Row (PAZARTESİ .. PAZAR)
    const weekdayFontPx =
      (spec.orientation === 'landscape' ? 10.5 : 8.5) * SCALE;
    ctx.font = `800 ${weekdayFontPx}px "Plus Jakarta Sans", Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (let c = 0; c < 7; c++) {
      const x = marginX + c * colW;
      const isWeekendCol = c === 5 || c === 6;

      ctx.fillStyle = isWeekendCol ? GRAY_HEADER_BG : '#F3F4F6';
      ctx.fillRect(x, tableTop, colW, headerH);

      ctx.strokeStyle = BORDER_DARK;
      ctx.lineWidth = 1.0 * SCALE;
      ctx.strokeRect(x, tableTop, colW, headerH);

      ctx.fillStyle = TEXT_BLACK;
      ctx.fillText(
        CALENDAR_WEEKDAYS_TR[c],
        x + colW / 2,
        tableTop + headerH / 2 + 0.5 * SCALE,
        colW - 4 * SCALE
      );
    }

    // 4. Weekly Rows: Day Number Row + Duty Box Row
    let currentY = tableTop + headerH;

    for (const week of weeks) {
      // 4a. Day Number Row
      const dayNumFontPx =
        (weeks.length >= 6 ? 10.5 : weeks.length === 5 ? 11.5 : 12.5) * SCALE;
      ctx.font = `800 ${dayNumFontPx}px "Plus Jakarta Sans", Arial, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      for (let c = 0; c < 7; c++) {
        const cell = week.cells[c];
        const x = marginX + c * colW;

        ctx.fillStyle = cell.isGrayCell ? GRAY_CELL_BG : WHITE_BG;
        ctx.fillRect(x, currentY, colW, dayNumH);

        ctx.strokeStyle = BORDER_MID;
        ctx.lineWidth = 0.8 * SCALE;
        ctx.strokeRect(x, currentY, colW, dayNumH);

        if (cell.dayOfMonth !== null) {
          ctx.fillStyle = TEXT_BLACK;
          ctx.fillText(
            String(cell.dayOfMonth),
            x + colW / 2,
            currentY + dayNumH / 2 + 0.3 * SCALE
          );
        }
      }
      currentY += dayNumH;

      // 4b. Duty Box Row (centered stacked uppercase names: E.S. / YSP / SRC)
      for (let c = 0; c < 7; c++) {
        const cell = week.cells[c];
        const x = marginX + c * colW;

        ctx.fillStyle = cell.isGrayCell ? GRAY_CELL_BG : WHITE_BG;
        ctx.fillRect(x, currentY, colW, dutyH);

        ctx.strokeStyle = BORDER_MID;
        ctx.lineWidth = 0.8 * SCALE;
        ctx.strokeRect(x, currentY, colW, dutyH);

        if (cell.assignment) {
          const blocks = collectCellRoleLines(cell.assignment, resolveRawName);
          const groups = [blocks.es, blocks.ysp, blocks.src].filter((g) => g.length > 0);
          const allLines = groups.flat();
          const lineCount = allLines.length;

          if (lineCount > 0) {
            const padX = 2.6 * SCALE;
            const padY = 2.2 * SCALE;
            const maxTextW = colW - padX * 2;
            const usableH = dutyH - padY * 2;

            // Choose bold, large font size that fits cleanly inside the box height
            const roleGapCount = Math.max(0, groups.length - 1);
            let fontPt: number;
            if (lineCount <= 3) {
              fontPt = weeks.length >= 6 ? 8.8 : weeks.length === 5 ? 9.8 : 11.2;
            } else if (lineCount === 4) {
              fontPt = weeks.length >= 6 ? 8.0 : weeks.length === 5 ? 9.0 : 10.2;
            } else if (lineCount === 5) {
              fontPt = weeks.length >= 6 ? 7.3 : weeks.length === 5 ? 8.2 : 9.4;
            } else {
              fontPt = weeks.length >= 6 ? 6.7 : weeks.length === 5 ? 7.6 : 8.6;
            }
            if (spec.orientation === 'portrait') {
              fontPt *= 0.82;
            }

            // Also ensure vertical height comfortably fits lineCount + subtle gaps between roles
            const roleGapRatio = lineCount <= 3 ? 0.55 : lineCount === 4 ? 0.38 : 0.25;
            const lineHeightRatio = 1.18;
            const maxFontPxByHeight =
              usableH / (lineCount * lineHeightRatio + roleGapCount * roleGapRatio);
            let fontPx = Math.min(fontPt * SCALE, maxFontPxByHeight);

            // Shrink uniformly inside this cell only if the longest line exceeds cell width
            ctx.font = `700 ${fontPx}px "Plus Jakarta Sans", Arial, sans-serif`;
            let maxMeasuredW = 0;
            for (const line of allLines) {
              const w = ctx.measureText(line).width;
              if (w > maxMeasuredW) maxMeasuredW = w;
            }
            if (maxMeasuredW > maxTextW && maxMeasuredW > 0) {
              fontPx = fontPx * (maxTextW / maxMeasuredW);
            }

            // Recompute final metrics
            ctx.font = `700 ${fontPx}px "Plus Jakarta Sans", Arial, sans-serif`;
            const lineH = fontPx * lineHeightRatio;
            const roleGap = fontPx * roleGapRatio;
            const totalBlockH =
              lineCount * lineH + roleGapCount * roleGap;

            let yCursor = currentY + (dutyH - totalBlockH) / 2 + lineH / 2;

            ctx.fillStyle = TEXT_BLACK;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';

            for (let gIdx = 0; gIdx < groups.length; gIdx++) {
              const group = groups[gIdx];
              for (const line of group) {
                ctx.fillText(line, x + colW / 2, yCursor, maxTextW);
                yCursor += lineH;
              }
              if (gIdx < groups.length - 1) {
                yCursor += roleGap;
              }
            }
          }
        }
      }

      // Slightly bolder horizontal separator line at the bottom of each week block
      ctx.strokeStyle = BORDER_DARK;
      ctx.lineWidth = 1.15 * SCALE;
      ctx.beginPath();
      ctx.moveTo(marginX, currentY + dutyH);
      ctx.lineTo(marginX + contentW, currentY + dutyH);
      ctx.stroke();

      currentY += dutyH;
    }

    // 5. Crisp outer table frame
    ctx.strokeStyle = BORDER_DARK;
    ctx.lineWidth = 1.5 * SCALE;
    ctx.strokeRect(marginX, tableTop, contentW, currentY - tableTop);

    const imgData = canvas.toDataURL('image/png');
    pdf.addImage(
      imgData,
      'PNG',
      0,
      0,
      spec.pageWidthMM,
      spec.pageHeightMM,
      undefined,
      'FAST'
    );
    return pdf;
  }

  // Headless Node vector fallback (same monochrome A4 landscape calendar geometry)
  const marginX = spec.marginXMM;
  const marginTop = spec.marginTopMM;
  const contentW = spec.pageWidthMM - marginX * 2;
  const colW = contentW / 7;
  const tableTop = marginTop + spec.headerBannerHeightMM;
  const headerH = spec.tableHeaderHeightMM;
  const dayNumH = spec.dayNumberRowHeightMM;
  const dutyH = spec.dutyRowHeightMM;

  pdf.setTextColor(0, 0, 0);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(spec.orientation === 'landscape' ? 18 : 17);
  pdf.text(
    toAsciiFallbackIfNeeded(titleText, false),
    spec.pageWidthMM / 2,
    marginTop + spec.headerBannerHeightMM * 0.56,
    { align: 'center' }
  );

  // Weekday header row
  pdf.setFontSize(spec.orientation === 'landscape' ? 10 : 8.5);
  for (let c = 0; c < 7; c++) {
    const x = marginX + c * colW;
    const isWeekendCol = c === 5 || c === 6;
    if (isWeekendCol) pdf.setFillColor(209, 213, 219);
    else pdf.setFillColor(243, 244, 246);
    pdf.setDrawColor(17, 24, 39);
    pdf.setLineWidth(0.35);
    pdf.rect(x, tableTop, colW, headerH, 'FD');

    pdf.setTextColor(0, 0, 0);
    pdf.text(
      toAsciiFallbackIfNeeded(CALENDAR_WEEKDAYS_TR[c], false),
      x + colW / 2,
      tableTop + headerH / 2 + 1.1,
      { align: 'center' }
    );
  }

  let currentY = tableTop + headerH;
  for (const week of weeks) {
    // Day number row
    pdf.setFontSize(weeks.length >= 6 ? 10 : 11);
    for (let c = 0; c < 7; c++) {
      const cell = week.cells[c];
      const x = marginX + c * colW;
      if (cell.isGrayCell) pdf.setFillColor(226, 228, 232);
      else pdf.setFillColor(255, 255, 255);
      pdf.setDrawColor(55, 65, 81);
      pdf.setLineWidth(0.25);
      pdf.rect(x, currentY, colW, dayNumH, 'FD');

      if (cell.dayOfMonth !== null) {
        pdf.setTextColor(0, 0, 0);
        pdf.text(String(cell.dayOfMonth), x + colW / 2, currentY + dayNumH / 2 + 1.1, {
          align: 'center',
        });
      }
    }
    currentY += dayNumH;

    // Duty box row
    for (let c = 0; c < 7; c++) {
      const cell = week.cells[c];
      const x = marginX + c * colW;
      if (cell.isGrayCell) pdf.setFillColor(226, 228, 232);
      else pdf.setFillColor(255, 255, 255);
      pdf.setDrawColor(55, 65, 81);
      pdf.setLineWidth(0.25);
      pdf.rect(x, currentY, colW, dutyH, 'FD');

      if (cell.assignment) {
        const blocks = collectCellRoleLines(cell.assignment, resolveRawName);
        const groups = [blocks.es, blocks.ysp, blocks.src].filter((g) => g.length > 0);
        const allLines = groups.flat();
        if (allLines.length > 0) {
          const lineCount = allLines.length;
          const fontSize = lineCount <= 3 ? 8.5 : lineCount === 4 ? 7.8 : 6.8;
          const lineH = fontSize * PT_TO_MM * 1.22;
          const roleGap = fontSize * PT_TO_MM * (lineCount <= 3 ? 0.5 : 0.3);
          const roleGapCount = Math.max(0, groups.length - 1);
          const totalH = lineCount * lineH + roleGapCount * roleGap;
          let yCursor = currentY + (dutyH - totalH) / 2 + fontSize * PT_TO_MM * 0.72;

          pdf.setTextColor(0, 0, 0);
          pdf.setFontSize(fontSize);
          for (let gIdx = 0; gIdx < groups.length; gIdx++) {
            for (const line of groups[gIdx]) {
              pdf.text(toAsciiFallbackIfNeeded(line, false), x + colW / 2, yCursor, {
                align: 'center',
              });
              yCursor += lineH;
            }
            if (gIdx < groups.length - 1) yCursor += roleGap;
          }
        }
      }
    }
    pdf.setDrawColor(17, 24, 39);
    pdf.setLineWidth(0.4);
    pdf.line(marginX, currentY + dutyH, marginX + contentW, currentY + dutyH);
    currentY += dutyH;
  }

  pdf.setDrawColor(17, 24, 39);
  pdf.setLineWidth(0.5);
  pdf.rect(marginX, tableTop, contentW, currentY - tableTop);

  return pdf;
}

export const buildSchedulePdfDocument = generateSchedulePdfDocument;

export function generateSchedulePdfArrayBuffer(
  assignments: DailyAssignment[],
  data: StationWorkspaceData,
  options: PdfExportOptions = { layoutMode: 'SINGLE_PAGE', orientation: 'landscape' }
): ArrayBuffer {
  const doc = generateSchedulePdfDocument(assignments, data, options);
  return doc.output('arraybuffer');
}

export async function exportScheduleToPdf(
  assignments: DailyAssignment[],
  data: StationWorkspaceData,
  options: PdfExportOptions = { layoutMode: 'SINGLE_PAGE', orientation: 'landscape' }
): Promise<void> {
  const { month } = data.settings;
  const pdf = generateSchedulePdfDocument(assignments, data, options);
  const filename = getPdfExportFilename(month);
  pdf.save(filename);
}
