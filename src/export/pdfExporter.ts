import { jsPDF } from 'jspdf';
import {
  AssignmentSegment,
  DailyAssignment,
  formatMonthYearTR,
  getDayOfWeekTR,
  getWorkerDriverDisplayNameById,
  isWorkerDriverId,
  Person,
  StationWorkspaceData,
  TURKISH_MONTHS,
} from '../types/models';

export interface PdfExportOptions {
  layoutMode?: 'AUTO_READABLE' | 'SINGLE_PAGE';
  orientation?: 'portrait' | 'landscape';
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
  rowHeightMM: number;
  headerBannerHeightPt: number;
  tableHeaderHeightPt: number;
  rowHeightPt: number;
  colWidthsPt: [number, number, number, number];
  bottomY: number;
  fitsSinglePage: boolean;
  daysCount: number;
}

export interface PersonBadgeStyle {
  bgHex: string;
  textHex: '#FFFFFF' | '#000000';
}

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

/**
 * Vivid ("Cırtlak"), high-contrast, maximally distinguishable personnel badge color mapping:
 * Preserves explicit user color assignments:
 * - Mustafa Akın: #000000 (Siyah) -> Beyaz (#FFFFFF)
 * - Burak Samed Çakır: #FF0090 (Cırtlak Neon Pembe) -> Beyaz (#FFFFFF)
 * - Emin Emel: #FFF000 (Cırtlak Sarı) -> Siyah (#000000)
 * And assigns a unique, ultra-vivid hue to every other station personnel member.
 */
const EXACT_PERSON_BADGE_MAP: Record<string, PersonBadgeStyle> = {
  'MUSTAFA AKIN': { bgHex: '#000000', textHex: '#FFFFFF' }, // Tam Siyah
  'BURAK SAMED CAKIR': { bgHex: '#FF0090', textHex: '#FFFFFF' }, // Cırtlak Neon Pembe
  'BURAK SAMET CAKIR': { bgHex: '#FF0090', textHex: '#FFFFFF' }, // Cırtlak Neon Pembe
  'EMIN EMEL': { bgHex: '#FFF000', textHex: '#000000' }, // Cırtlak Fosforlu Sarı
  'MUHAMMED KAYA': { bgHex: '#0055FF', textHex: '#FFFFFF' }, // Cırtlak Elektrik Mavisi
  'AYSEN TUNA': { bgHex: '#9D00FF', textHex: '#FFFFFF' }, // Cırtlak Elektrik Moru
  'CANSU TOSUN': { bgHex: '#00E640', textHex: '#000000' }, // Cırtlak Fosforlu Yeşil
  'BUSRA NUR KULAZ': { bgHex: '#00E5FF', textHex: '#000000' }, // Cırtlak Neon Turkuaz / Camgöbeği
  'ABDULLAH ISCEN': { bgHex: '#FF5E00', textHex: '#FFFFFF' }, // Cırtlak Neon Turuncu
  'HUSEYIN ONDUC': { bgHex: '#FF0000', textHex: '#FFFFFF' }, // Cırtlak Bayrak Kırmızısı
  'MEHMET CELIK': { bgHex: '#80FF00', textHex: '#000000' }, // Cırtlak Fosforlu Fıstık Yeşili (Lime)
  'UBEYDULLAH ATICI': { bgHex: '#2A00B8', textHex: '#FFFFFF' }, // Canlı Koyu İndigo / Ultramarin
  'AYNUR UYGUR': { bgHex: '#FFA800', textHex: '#000000' }, // Cırtlak Altın Kehribar
  'ZEYNEP DEMIR': { bgHex: '#D500F9', textHex: '#FFFFFF' }, // Cırtlak Fuşya Mor
  'BURAK YILMAZ': { bgHex: '#FF0090', textHex: '#FFFFFF' }, // Cırtlak Neon Pembe
  'ELIF CELIK': { bgHex: '#00E640', textHex: '#000000' }, // Cırtlak Fosforlu Yeşil
  'EMRE SAHIN': { bgHex: '#FFF000', textHex: '#000000' }, // Cırtlak Fosforlu Sarı
  'SELIN ARSLAN': { bgHex: '#00E5FF', textHex: '#000000' }, // Cırtlak Neon Turkuaz
  'AHMET KOC': { bgHex: '#FF0000', textHex: '#FFFFFF' }, // Cırtlak Kırmızı
  'SERKAN AYDIN': { bgHex: '#FF5E00', textHex: '#FFFFFF' }, // Cırtlak Neon Turuncu
  'GOKHAN OZKAN': { bgHex: '#80FF00', textHex: '#000000' }, // Cırtlak Lime Yeşili
  'HAKAN POLAT': { bgHex: '#2A00B8', textHex: '#FFFFFF' }, // Canlı Ultramarin
};

const FALLBACK_BADGE_PALETTE: PersonBadgeStyle[] = [
  { bgHex: '#0055FF', textHex: '#FFFFFF' }, // Cırtlak Elektrik Mavisi
  { bgHex: '#FF0000', textHex: '#FFFFFF' }, // Cırtlak Kırmızı
  { bgHex: '#00E640', textHex: '#000000' }, // Cırtlak Fosforlu Yeşil
  { bgHex: '#FF0090', textHex: '#FFFFFF' }, // Cırtlak Neon Pembe
  { bgHex: '#FFF000', textHex: '#000000' }, // Cırtlak Fosforlu Sarı
  { bgHex: '#9D00FF', textHex: '#FFFFFF' }, // Cırtlak Elektrik Moru
  { bgHex: '#00E5FF', textHex: '#000000' }, // Cırtlak Neon Turkuaz
  { bgHex: '#FF5E00', textHex: '#FFFFFF' }, // Cırtlak Neon Turuncu
  { bgHex: '#80FF00', textHex: '#000000' }, // Cırtlak Lime Yeşili
  { bgHex: '#D500F9', textHex: '#FFFFFF' }, // Cırtlak Fuşya
  { bgHex: '#FFA800', textHex: '#000000' }, // Cırtlak Altın Sarısı
  { bgHex: '#2A00B8', textHex: '#FFFFFF' }, // Canlı Ultramarin
  { bgHex: '#00BFA5', textHex: '#000000' }, // Parlak Zümrüt Turkuaz
  { bgHex: '#AA00FF', textHex: '#FFFFFF' }, // Parlak Mor
];

export function getPersonBadgeStyle(
  personName: string,
  personIndexFallback = 0
): PersonBadgeStyle {
  const key = canonicalizePersonKey(personName);
  if (EXACT_PERSON_BADGE_MAP[key]) {
    return EXACT_PERSON_BADGE_MAP[key];
  }
  // Use index fallback first so different personnel in the list get distinct vivid colors
  if (personIndexFallback >= 0) {
    return FALLBACK_BADGE_PALETTE[personIndexFallback % FALLBACK_BADGE_PALETTE.length];
  }
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return FALLBACK_BADGE_PALETTE[hash % FALLBACK_BADGE_PALETTE.length];
}

/**
 * Formats personnel name in clean Turkish Title Case (e.g., "Muhammed Kaya", "Burak Samed Çakır")
 * without any shift hours or time annotations.
 */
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

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const num = parseInt(clean, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function drawRoundedRectCanvas(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

/**
 * Computes exact A4 Single-Page geometry (Portrait default) with maximized row & box sizes:
 * - Tight 10pt margins so all 28-31 days use the full A4 vertical & horizontal space
 * - Row height up to ~24.5pt (filling the full A4 height cleanly on 1 page)
 * - Wider E.S., YSP, SRC columns for larger, bolder personnel boxes
 */
export function getPdfLayoutSpecification(
  assignments: DailyAssignment[],
  _data: StationWorkspaceData,
  options: PdfExportOptions = { layoutMode: 'SINGLE_PAGE', orientation: 'portrait' }
): PdfLayoutSpecification {
  const orientation = options.orientation || 'portrait';
  const pageWidthMM = orientation === 'landscape' ? 297 : 210;
  const pageHeightMM = orientation === 'landscape' ? 210 : 297;
  const pageWidthPt = pageWidthMM * MM_TO_PT;
  const pageHeightPt = pageHeightMM * MM_TO_PT;

  // Compact 10pt outer margins to maximize table & badge size on A4
  const marginXPt = 10;
  const marginTopPt = 10;
  const marginBottomPt = 10;

  const headerBannerHeightPt = orientation === 'portrait' ? 22 : 18;
  const tableHeaderHeightPt = orientation === 'portrait' ? 22 : 17;

  const daysCount = Math.max(1, assignments.length);
  const availableRowsHeightPt =
    pageHeightPt -
    marginTopPt -
    marginBottomPt -
    headerBannerHeightPt -
    tableHeaderHeightPt;

  // Maximize row height so all 30-31 days fill the A4 page (~24.2pt - 24.8pt per row in portrait)
  const maxCompactRowPt = orientation === 'portrait' ? 24.8 : 17.5;
  const rowHeightPt = Math.min(maxCompactRowPt, availableRowsHeightPt / daysCount);

  const contentWidthPt = pageWidthPt - marginXPt * 2;
  // Column ratios: TARİH (82) | E.S. (142.6) | YSP (142.6) | SRC (142.6) -> wider role columns for bigger boxes
  const col0Pt = Math.round(contentWidthPt * (82 / 510));
  const col1Pt = Math.round(contentWidthPt * (142.6 / 510));
  const col2Pt = Math.round(contentWidthPt * (142.6 / 510));
  const col3Pt = contentWidthPt - col0Pt - col1Pt - col2Pt;

  const marginXMM = marginXPt * PT_TO_MM;
  const marginTopMM = marginTopPt * PT_TO_MM;
  const marginBottomMM = marginBottomPt * PT_TO_MM;
  const headerBannerHeightMM = headerBannerHeightPt * PT_TO_MM;
  const tableHeaderHeightMM = tableHeaderHeightPt * PT_TO_MM;
  const rowHeightMM = rowHeightPt * PT_TO_MM;

  const bottomY =
    marginTopMM + headerBannerHeightMM + tableHeaderHeightMM + rowHeightMM * daysCount;

  return {
    orientation,
    pageWidthMM,
    pageHeightMM,
    pageWidthPt,
    pageHeightPt,
    marginXMM,
    marginTopMM,
    marginBottomMM,
    marginXPt,
    marginTopPt,
    marginBottomPt,
    headerBannerHeightMM,
    tableHeaderHeightMM,
    rowHeightMM,
    headerBannerHeightPt,
    tableHeaderHeightPt,
    rowHeightPt,
    colWidthsPt: [col0Pt, col1Pt, col2Pt, col3Pt],
    bottomY,
    fitsSinglePage: bottomY <= pageHeightMM - marginBottomMM + 0.05,
    daysCount,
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

/**
 * Generates the single-page A4 PDF with large, full-cell vivid badges:
 * 1. A4 Portrait, 10pt margins, Title: "EKİM 2026 - ULUS NÖBET LİSTESİ (MERKEZ 42 NOLU ASHİ)" (Bold, 13pt, Centered).
 * 2. Large row height (~24.2pt) filling the A4 page.
 * 3. Badges fill 96% of cell width and ~88% of row height with 10.4pt bold centered text and vivid high-contrast colors.
 */
export function generateSchedulePdfDocument(
  assignments: DailyAssignment[],
  data: StationWorkspaceData,
  options: PdfExportOptions = { layoutMode: 'SINGLE_PAGE', orientation: 'portrait' }
): jsPDF {
  const effectiveOptions: PdfExportOptions = {
    layoutMode: options.layoutMode || 'SINGLE_PAGE',
    orientation: options.orientation || 'portrait',
  };

  const spec = getPdfLayoutSpecification(assignments, data, effectiveOptions);
  const { year, month } = data.settings;
  const monthYearUpper = formatMonthYearTR(year, month, true);
  const monthNameTR = TURKISH_MONTHS[month - 1];
  const personMap = new Map<string, Person>(data.personnel.map((p) => [p.id, p]));
  const personIndexMap = new Map<string, number>(
    data.personnel.map((p, idx) => [p.id, idx])
  );
  const resolvePdfPerson = (personId: string, fallbackIdx: number) => {
    if (isWorkerDriverId(personId)) {
      const rawName = getWorkerDriverDisplayNameById(personId, data.settings);
      return {
        rawName,
        displayName: formatPersonBadgeName(rawName),
        style: { bgHex: '#334155', textHex: '#FFFFFF' as const },
      };
    }
    const rawName = personMap.get(personId)?.name || personId;
    return {
      rawName,
      displayName: formatPersonBadgeName(rawName),
      style: getPersonBadgeStyle(rawName, personIndexMap.get(personId) ?? fallbackIdx),
    };
  };

  const titleText = `${monthYearUpper} - ULUS NÖBET LİSTESİ (MERKEZ 42 NOLU ASHİ)`;

  const pdf = new jsPDF({
    orientation: spec.orientation,
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const hasBrowserCanvas =
    typeof document !== 'undefined' && typeof document.createElement === 'function';

  if (hasBrowserCanvas) {
    // High-DPI Canvas in exact typographic points (4 px per pt -> 2381 x 3368 px for A4 Portrait)
    const SCALE = 4;
    const canvasW = Math.round(spec.pageWidthPt * SCALE);
    const canvasH = Math.round(spec.pageHeightPt * SCALE);

    const canvas = document.createElement('canvas');
    canvas.width = canvasW;
    canvas.height = canvasH;
    const ctx = canvas.getContext('2d')!;

    // 1. Pure White Page Background
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvasW, canvasH);

    const marginX = spec.marginXPt * SCALE;
    const marginTop = spec.marginTopPt * SCALE;
    const contentW = (spec.pageWidthPt - spec.marginXPt * 2) * SCALE;

    // 2. Centered Header Title (Extra Bold, 13pt, Dark Slate #0F172A, Centered)
    ctx.fillStyle = '#0F172A';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.font = `800 ${13 * SCALE}px "Plus Jakarta Sans", Arial, sans-serif`;
    ctx.fillText(
      titleText,
      canvasW / 2,
      marginTop + (spec.headerBannerHeightPt * 0.45) * SCALE
    );

    const tableTop = (spec.marginTopPt + spec.headerBannerHeightPt) * SCALE;
    const headerH = spec.tableHeaderHeightPt * SCALE;
    const rowH = spec.rowHeightPt * SCALE;

    const colWidths = spec.colWidthsPt.map((w) => w * SCALE);
    const colX = [
      marginX,
      marginX + colWidths[0],
      marginX + colWidths[0] + colWidths[1],
      marginX + colWidths[0] + colWidths[1] + colWidths[2],
    ];

    // 3. Table Header Row: TARİH | E.S. | YSP | SRC
    ctx.fillStyle = '#E2E8F0';
    ctx.fillRect(marginX, tableTop, contentW, headerH);

    ctx.strokeStyle = '#64748B';
    ctx.lineWidth = 1.1 * SCALE;
    ctx.strokeRect(marginX, tableTop, contentW, headerH);

    const headers = ['TARİH', 'E.S.', 'YSP', 'SRC'];
    ctx.fillStyle = '#0F172A';
    ctx.font = `800 ${10.5 * SCALE}px "Plus Jakarta Sans", Arial, sans-serif`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';

    for (let c = 0; c < 4; c++) {
      if (c > 0) {
        ctx.beginPath();
        ctx.moveTo(colX[c], tableTop);
        ctx.lineTo(colX[c], tableTop + headerH);
        ctx.stroke();
      }
      ctx.fillText(headers[c], colX[c] + colWidths[c] / 2, tableTop + headerH / 2);
    }

    // 4. Daily Rows with Large, Full-Cell Vivid Badges
    let currentY = tableTop + headerH;
    const badgeFontPt = 10.4; // Larger, bolder text inside the bigger box
    const badgePadHPt = 6;
    const badgeRadiusPt = 5.2;
    const badgeHeightPx = Math.max(
      16 * SCALE,
      rowH - 2.4 * SCALE // Fills ~90% of row height!
    );
    const dateFontPx = 9.4 * SCALE;

    for (let rIdx = 0; rIdx < assignments.length; rIdx++) {
      const row = assignments[rIdx];
      const dayShort = getDayOfWeekTR(row.date, false);
      const isWeekend = dayShort === 'Cmt' || dayShort === 'Paz';

      // Subtle row background for weekend legibility
      ctx.fillStyle = isWeekend ? '#F1F5F9' : '#FFFFFF';
      ctx.fillRect(marginX, currentY, contentW, rowH);

      // Cell grid lines
      ctx.lineWidth = 0.75 * SCALE;
      ctx.strokeStyle = '#94A3B8';
      ctx.strokeRect(marginX, currentY, contentW, rowH);

      for (let c = 1; c < 4; c++) {
        ctx.beginPath();
        ctx.moveTo(colX[c], currentY);
        ctx.lineTo(colX[c], currentY + rowH);
        ctx.stroke();
      }

      // Column 0: TARİH ("1 Ekim Per")
      const dateText = `${row.dayOfMonth} ${monthNameTR} ${dayShort}`;
      ctx.fillStyle = '#0F172A';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `800 ${dateFontPx}px "Plus Jakarta Sans", Arial, sans-serif`;
      ctx.fillText(
        dateText,
        colX[0] + colWidths[0] / 2,
        currentY + rowH / 2,
        colWidths[0] - 4 * SCALE
      );

      // Columns 1, 2, 3: E.S. | YSP | SRC with Large Vivid Rounded Rectangle Badges
      const roleCells: AssignmentSegment[][] = [row.es, row.ysp, row.src];
      for (let c = 0; c < 3; c++) {
        const segs = roleCells[c];
        const cellX = colX[c + 1];
        const cellW = colWidths[c + 1];

        if (segs.length === 1) {
          const seg = segs[0];
          const { displayName, style } = resolvePdfPerson(seg.personId, 0);

          ctx.font = `800 ${badgeFontPt * SCALE}px "Plus Jakarta Sans", Arial, sans-serif`;
          // Large box filling 96% of cell width
          const badgeW = cellW * 0.96;
          const badgeX = cellX + (cellW - badgeW) / 2;
          const badgeY = currentY + (rowH - badgeHeightPx) / 2;

          ctx.fillStyle = style.bgHex;
          drawRoundedRectCanvas(
            ctx,
            badgeX,
            badgeY,
            badgeW,
            badgeHeightPx,
            badgeRadiusPt * SCALE
          );
          ctx.fill();

          // Subtle crisp border around each vivid badge so bright colors pop sharply against white
          ctx.lineWidth = 0.6 * SCALE;
          ctx.strokeStyle = 'rgba(15, 23, 42, 0.22)';
          ctx.stroke();

          ctx.fillStyle = style.textHex;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(
            displayName,
            cellX + cellW / 2,
            currentY + rowH / 2,
            badgeW - badgePadHPt * 1.2 * SCALE
          );
        } else if (segs.length >= 2) {
          // Split shift (12+12 or 8+16): large side-by-side rounded badges without time labels
          const slotW = cellW / segs.length;
          const splitFontPt = 8.9;
          ctx.font = `800 ${splitFontPt * SCALE}px "Plus Jakarta Sans", Arial, sans-serif`;

          for (let sIdx = 0; sIdx < segs.length; sIdx++) {
            const seg = segs[sIdx];
            const { displayName, style } = resolvePdfPerson(seg.personId, sIdx);

            const subX = cellX + sIdx * slotW;
            const badgeW = slotW * 0.96;
            const badgeX = subX + (slotW - badgeW) / 2;
            const badgeY = currentY + (rowH - badgeHeightPx) / 2;

            ctx.fillStyle = style.bgHex;
            drawRoundedRectCanvas(
              ctx,
              badgeX,
              badgeY,
              badgeW,
              badgeHeightPx,
              4.5 * SCALE
            );
            ctx.fill();

            ctx.lineWidth = 0.6 * SCALE;
            ctx.strokeStyle = 'rgba(15, 23, 42, 0.22)';
            ctx.stroke();

            ctx.fillStyle = style.textHex;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(
              displayName,
              subX + slotW / 2,
              currentY + rowH / 2,
              badgeW - 4 * SCALE
            );
          }
        }
      }

      currentY += rowH;
    }

    // Outer table frame
    ctx.lineWidth = 1.25 * SCALE;
    ctx.strokeStyle = '#475569';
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

  // Headless Node vector fallback (uses jsPDF roundedRect & exact vivid colors)
  const marginX = spec.marginXMM;
  const marginTop = spec.marginTopMM;
  const contentW = spec.pageWidthMM - marginX * 2;
  const tableTop = marginTop + spec.headerBannerHeightMM;
  const headerH = spec.tableHeaderHeightMM;
  const rowH = spec.rowHeightMM;

  pdf.setTextColor(15, 23, 42);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(13);
  pdf.text(
    toAsciiFallbackIfNeeded(titleText, false),
    spec.pageWidthMM / 2,
    marginTop + spec.headerBannerHeightMM * 0.55,
    { align: 'center' }
  );

  const colWidths = spec.colWidthsPt.map((w) => w * PT_TO_MM);
  const colX = [
    marginX,
    marginX + colWidths[0],
    marginX + colWidths[0] + colWidths[1],
    marginX + colWidths[0] + colWidths[1] + colWidths[2],
  ];

  pdf.setFillColor(226, 232, 240);
  pdf.setDrawColor(100, 116, 139);
  pdf.setLineWidth(0.35);
  pdf.rect(marginX, tableTop, contentW, headerH, 'FD');

  const headers = ['TARIH', 'E.S.', 'YSP', 'SRC'];
  pdf.setTextColor(15, 23, 42);
  pdf.setFontSize(10.5);
  for (let c = 0; c < 4; c++) {
    if (c > 0) {
      pdf.line(colX[c], tableTop, colX[c], tableTop + headerH);
    }
    pdf.text(headers[c], colX[c] + colWidths[c] / 2, tableTop + headerH / 2 + 1.2, {
      align: 'center',
    });
  }

  let currentY = tableTop + headerH;
  const badgeHeightMM = Math.max(5.5, rowH - 0.85);
  const badgeRadiusMM = 5.2 * PT_TO_MM;

  for (let rIdx = 0; rIdx < assignments.length; rIdx++) {
    const row = assignments[rIdx];
    pdf.setDrawColor(148, 163, 184);
    pdf.setLineWidth(0.25);
    pdf.rect(marginX, currentY, contentW, rowH);
    for (let c = 1; c < 4; c++) {
      pdf.line(colX[c], currentY, colX[c], currentY + rowH);
    }

    const dayShort = getDayOfWeekTR(row.date, false);
    const dateText = toAsciiFallbackIfNeeded(
      `${row.dayOfMonth} ${monthNameTR} ${dayShort}`,
      false
    );
    pdf.setTextColor(15, 23, 42);
    pdf.setFontSize(9.4);
    pdf.text(dateText, colX[0] + colWidths[0] / 2, currentY + rowH / 2 + 1.1, {
      align: 'center',
    });

    const roleCells = [row.es, row.ysp, row.src];
    for (let c = 0; c < 3; c++) {
      const segs = roleCells[c];
      const cellX = colX[c + 1];
      const cellW = colWidths[c + 1];
      if (segs.length === 1) {
        const seg = segs[0];
        const resolved = resolvePdfPerson(seg.personId, 0);
        const displayName = toAsciiFallbackIfNeeded(resolved.displayName, false);
        const style = resolved.style;
        const [r, g, b] = hexToRgb(style.bgHex);
        const [tr, tg, tb] = hexToRgb(style.textHex);

        const badgeW = cellW * 0.96;
        const badgeX = cellX + (cellW - badgeW) / 2;
        const badgeY = currentY + (rowH - badgeHeightMM) / 2;

        pdf.setFillColor(r, g, b);
        pdf.roundedRect(
          badgeX,
          badgeY,
          badgeW,
          badgeHeightMM,
          badgeRadiusMM,
          badgeRadiusMM,
          'F'
        );

        pdf.setTextColor(tr, tg, tb);
        pdf.setFontSize(10.4);
        pdf.text(displayName, cellX + cellW / 2, currentY + rowH / 2 + 1.2, {
          align: 'center',
        });
      } else if (segs.length >= 2) {
        const subW = cellW / segs.length;
        for (let sIdx = 0; sIdx < segs.length; sIdx++) {
          const seg = segs[sIdx];
          const resolved = resolvePdfPerson(seg.personId, sIdx);
          const displayName = toAsciiFallbackIfNeeded(resolved.displayName, false);
          const style = resolved.style;
          const [r, g, b] = hexToRgb(style.bgHex);
          const [tr, tg, tb] = hexToRgb(style.textHex);

          const subX = cellX + sIdx * subW;
          const badgeW = subW * 0.96;
          const badgeX = subX + (subW - badgeW) / 2;
          const badgeY = currentY + (rowH - badgeHeightMM) / 2;

          pdf.setFillColor(r, g, b);
          pdf.roundedRect(
            badgeX,
            badgeY,
            badgeW,
            badgeHeightMM,
            badgeRadiusMM,
            badgeRadiusMM,
            'F'
          );

          pdf.setTextColor(tr, tg, tb);
          pdf.setFontSize(8.9);
          pdf.text(displayName, subX + subW / 2, currentY + rowH / 2 + 1.0, {
            align: 'center',
          });
        }
      }
    }
    currentY += rowH;
  }

  return pdf;
}

export const buildSchedulePdfDocument = generateSchedulePdfDocument;

export function generateSchedulePdfArrayBuffer(
  assignments: DailyAssignment[],
  data: StationWorkspaceData,
  options: PdfExportOptions = { layoutMode: 'SINGLE_PAGE', orientation: 'portrait' }
): ArrayBuffer {
  const doc = generateSchedulePdfDocument(assignments, data, options);
  return doc.output('arraybuffer');
}

export async function exportScheduleToPdf(
  assignments: DailyAssignment[],
  data: StationWorkspaceData,
  options: PdfExportOptions = { layoutMode: 'SINGLE_PAGE', orientation: 'portrait' }
): Promise<void> {
  const { year, month } = data.settings;
  const monthNameTR = TURKISH_MONTHS[month - 1];
  const pdf = generateSchedulePdfDocument(assignments, data, options);
  const filename = `Ulus_Nobet_Listesi_${monthNameTR}_${year}.pdf`;
  pdf.save(filename);
}
