import React, { useRef, useState } from 'react';
import {
  AssignmentSegment,
  canTitleBeES,
  DailyAssignment,
  formatMonthYearTR,
  formatPersonTitleLabel,
  formatRequiredHoursBreakdown,
  getDayOfWeekTR,
  getWorkerDriverDisplayNameById,
  isDualWorkerDriverMode,
  isWorkerDriverId,
  OvertimeBalanceResult,
  OvertimeBalanceScope,
  OvertimeSplitCap,
  Person,
  RoleType,
  ScheduleAlternative,
  ScheduleResult,
  StationWorkspaceData,
  TURKISH_MONTHS,
  WeekendBalanceResult,
  WORKER_DRIVER_2_ID,
  WORKER_DRIVER_ID,
} from '../types/models';
import {
  buildCalendarPdfWeeks,
  CALENDAR_WEEKDAYS_TR,
  exportScheduleToPdf,
  formatRoleDutyLines,
  getCalendarPdfTitle,
  getPdfExportFilename,
} from '../export/pdfExporter';
import {
  exportScheduleToExcel,
  exportToUserTemplateExcel,
  exportToCalendarTemplateExcel,
} from '../export/excelExporter';
import { computeMonthlySummaries } from '../engine/ruleEngine';
import { generateScheduleSuggestions } from '../engine/scheduler';
import {
  FileSpreadsheet,
  Upload,
  FileText,
  CheckCircle2,
  RefreshCw,
  TableProperties,
  Users,
  Printer,
  ShieldCheck,
  UserCheck,
  Scale,
  ArrowLeftRight,
  Edit3,
  Plus,
  Trash2,
  AlertTriangle,
  Undo2,
  Redo2,
  CalendarRange,
  X,
  Star,
  Lightbulb,
  ChevronLeft,
  ChevronRight,
  Layers,
  Loader2,
} from 'lucide-react';

interface SelectedShiftRef {
  date: string;
  dayOfMonth: number;
  role: RoleType;
  segIndex: number;
  personId: string;
  hours: 24 | 16 | 12 | 8;
  startTime: '09:00' | '17:00' | '21:00';
  endTime: '09:00' | '17:00' | '21:00';
}

interface StepScheduleResultProps {
  data: StationWorkspaceData;
  result: ScheduleResult | null;
  alternatives?: ScheduleAlternative[];
  activeAlternativeIndex?: number;
  isGeneratingMoreAlternatives?: boolean;
  alternativeStatusMessage?: string | null;
  onSelectAlternative?: (index: number) => void;
  onGenerateMoreAlternatives?: () => void;
  overtimeBalanceFeedback?: OvertimeBalanceResult | null;
  weekendBalanceFeedback?: WeekendBalanceResult | null;
  onBalanceOvertime?: (maxSplits: OvertimeSplitCap, preferredSplitPersonIds?: string[]) => void;
  onBalanceWeekends?: () => void;
  onUpdateOvertimeBalanceScope?: (scope: OvertimeBalanceScope) => void;
  onManualUpdateAssignments?: (nextAssignments: DailyAssignment[]) => void;
  canUndoSchedule?: boolean;
  canRedoSchedule?: boolean;
  undoCount?: number;
  redoCount?: number;
  lastUndoLabel?: string;
  lastRedoLabel?: string;
  onUndoSchedule?: () => void;
  onRedoSchedule?: () => void;
  onRegenerate: () => void;
  onBackToValidation: () => void;
}

export const StepScheduleResult: React.FC<StepScheduleResultProps> = ({
  data,
  result,
  alternatives = [],
  activeAlternativeIndex = 0,
  isGeneratingMoreAlternatives = false,
  alternativeStatusMessage = null,
  onSelectAlternative,
  onGenerateMoreAlternatives,
  overtimeBalanceFeedback,
  weekendBalanceFeedback = null,
  onBalanceOvertime,
  onBalanceWeekends,
  onUpdateOvertimeBalanceScope,
  onManualUpdateAssignments,
  canUndoSchedule = false,
  canRedoSchedule = false,
  undoCount = 0,
  redoCount = 0,
  lastUndoLabel,
  lastRedoLabel,
  onUndoSchedule,
  onRedoSchedule,
  onRegenerate,
  onBackToValidation,
}) => {
  const [activeTab, setActiveTab] = useState<'SCHEDULE' | 'SUMMARY' | 'BW_PREVIEW' | 'VALIDATOR'>(
    'SCHEDULE'
  );
  const [highlightPersonId, setHighlightPersonId] = useState<string>('ALL');
  const [pdfLayoutMode, setPdfLayoutMode] = useState<'AUTO_READABLE' | 'SINGLE_PAGE'>(
    'SINGLE_PAGE'
  );
  const [pdfOrientation, setPdfOrientation] = useState<'portrait' | 'landscape'>('landscape');
  const [exportingPdf, setExportingPdf] = useState(false);
  const [exportingExcel, setExportingExcel] = useState(false);
  const [userTemplateFile, setUserTemplateFile] = useState<File | null>(null);
  const [exportingUserTemplate, setExportingUserTemplate] = useState(false);
  const [userTemplateFeedback, setUserTemplateFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const templateFileInputRef = useRef<HTMLInputElement | null>(null);
  const [calendarTemplateFile, setCalendarTemplateFile] = useState<File | null>(null);
  const [exportingCalendarTemplate, setExportingCalendarTemplate] = useState(false);
  const [calendarTemplateFeedback, setCalendarTemplateFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const calendarTemplateInputRef = useRef<HTMLInputElement | null>(null);

  // Manual Editing States
  const [swapSlot1, setSwapSlot1] = useState<SelectedShiftRef | null>(null);
  const [swapSlot2, setSwapSlot2] = useState<SelectedShiftRef | null>(null);
  const [editingShift, setEditingShift] = useState<SelectedShiftRef | null>(null);
  const [editTargetPersonId, setEditTargetPersonId] = useState<string>('');
  const [editTargetDate, setEditTargetDate] = useState<string>('');
  const [editTargetRole, setEditTargetRole] = useState<RoleType>('ES');
  const [editMoveMode, setEditMoveMode] = useState<'CHANGE_PERSON' | 'MOVE_TO_CELL'>('CHANGE_PERSON');
  const [editShiftSlot, setEditShiftSlot] = useState<
    '24' | '12_DAY' | '12_NIGHT' | '8_DAY' | '16_NIGHT'
  >('24');
  const [addingCell, setAddingCell] = useState<{ date: string; dayOfMonth: number; role: RoleType } | null>(
    null
  );
  const [addPersonId, setAddPersonId] = useState<string>(() => data.personnel[0]?.id || '');
  const [addShiftSlot, setAddShiftSlot] = useState<
    '24' | '12_DAY' | '12_NIGHT' | '8_DAY' | '16_NIGHT'
  >('24');
  const [manualHistory, setManualHistory] = useState<DailyAssignment[][]>([]);
  const [lastManualActionMsg, setLastManualActionMsg] = useState<string | null>(null);

  // Non-Split (Bölmeden) Overtime Preferred Personnel Selection
  const [selectedNonSplitPersonIds, setSelectedNonSplitPersonIds] = useState<string[]>([]);
  const [isNonSplitNamesModalOpen, setIsNonSplitNamesModalOpen] = useState(false);

  const toggleNonSplitPerson = (personId: string) => {
    setSelectedNonSplitPersonIds((prev) =>
      prev.includes(personId) ? prev.filter((id) => id !== personId) : [...prev, personId]
    );
  };

  const selectAllNonSplitPersons = () => {
    setSelectedNonSplitPersonIds(data.personnel.map((p) => p.id));
  };

  const clearAllNonSplitPersons = () => {
    setSelectedNonSplitPersonIds([]);
  };

  const selectOvertimePriorityNonSplitPersons = () => {
    const prioIds = data.personnel
      .filter((p) => p.wantsOvertime && p.overtimePriority)
      .map((p) => p.id);
    setSelectedNonSplitPersonIds(prioIds);
  };

  const selectWantsOvertimeNonSplitPersons = () => {
    const wantIds = data.personnel
      .filter((p) => p.wantsOvertime)
      .map((p) => p.id);
    setSelectedNonSplitPersonIds(wantIds);
  };

  // 12-12 Overtime Preferred Personnel Selection
  const [selected12SplitPersonIds, setSelected12SplitPersonIds] = useState<string[]>([]);
  const [isSplitNamesModalOpen, setIsSplitNamesModalOpen] = useState(false);

  const toggleSplitPerson = (personId: string) => {
    setSelected12SplitPersonIds((prev) =>
      prev.includes(personId) ? prev.filter((id) => id !== personId) : [...prev, personId]
    );
  };

  const selectAllSplitPersons = () => {
    setSelected12SplitPersonIds(data.personnel.map((p) => p.id));
  };

  const clearAllSplitPersons = () => {
    setSelected12SplitPersonIds([]);
  };

  const selectOvertimePriorityPersons = () => {
    const prioIds = data.personnel
      .filter((p) => p.wantsOvertime && p.overtimePriority)
      .map((p) => p.id);
    setSelected12SplitPersonIds(prioIds);
  };

  const selectWantsOvertimeSplitPersons = () => {
    const wantIds = data.personnel
      .filter((p) => p.wantsOvertime)
      .map((p) => p.id);
    setSelected12SplitPersonIds(wantIds);
  };

  const { year, month, requiredHours } = data.settings;
  const monthNameTR = TURKISH_MONTHS[month - 1];
  const monthNameUpper = monthNameTR.toLocaleUpperCase('tr-TR');
  const monthYearUpper = formatMonthYearTR(year, month, true);
  const personMap = new Map<string, Person>(data.personnel.map((p) => [p.id, p]));
  const resolvePersonName = (personId: string): string =>
    isWorkerDriverId(personId)
      ? getWorkerDriverDisplayNameById(personId, data.settings)
      : personMap.get(personId)?.name || personId;

  if (!result || !result.success) {
    return (
      <div className="bg-white border-2 border-indigo-200 rounded-2xl p-8 text-center space-y-4 shadow-sm">
        <div className="text-lg font-extrabold text-slate-900">
          Henüz Geçerli Bir Aylık Nöbet Listesi Oluşturulmadı
        </div>
        <p className="text-sm text-slate-600 max-w-xl mx-auto">
          Lütfen önce "Kuralları Kontrol Et" adımından bütün kuralları doğrulayın veya üst menüdeki "2. Nöbet Listesini Oluştur" butonuna tıklayın.
        </p>
        <button
          type="button"
          onClick={onBackToValidation}
          className="px-6 py-3 text-sm font-extrabold text-white bg-gradient-to-r from-indigo-600 to-blue-600 rounded-xl hover:from-indigo-500 hover:to-blue-500 shadow-md transition-all cursor-pointer"
        >
          Kural Kontrolü Adımına Git →
        </button>
      </div>
    );
  }

  const handleDownloadPdf = async () => {
    try {
      setExportingPdf(true);
      await exportScheduleToPdf(result.assignments, data, {
        layoutMode: pdfLayoutMode,
        orientation: pdfOrientation,
      });
    } finally {
      setExportingPdf(false);
    }
  };

  const handleDownloadExcel = async () => {
    try {
      setExportingExcel(true);
      await exportScheduleToExcel(result.assignments, liveSummaries, data);
    } finally {
      setExportingExcel(false);
    }
  };

  const handleExportToUserTemplate = async (fileOverride?: File) => {
    const targetFile = fileOverride || userTemplateFile;
    if (!targetFile) {
      setUserTemplateFeedback({
        type: 'error',
        message: 'Lütfen önce mevcut Excel (.xlsx) dosyanızı seçin.',
      });
      templateFileInputRef.current?.click();
      return;
    }

    try {
      setExportingUserTemplate(true);
      setUserTemplateFeedback(null);
      const exportRes = await exportToUserTemplateExcel(
        targetFile,
        result.assignments,
        liveSummaries,
        data
      );
      const unmatchedNote =
        exportRes.unmatchedRows.length > 0
          ? ` (Eşleşmeyen satırlar: ${exportRes.unmatchedRows
              .map((u) => `B${u.row}: ${u.rawName}`)
              .join(', ')})`
          : '';
      const summaryNote =
        exportRes.summaryCellsFilledCount && exportRes.summaryCellsFilledCount > 0
          ? `, ${exportRes.summaryCellsFilledCount} özet kutucuğu (${
              exportRes.summaryCreatedOrCloned
                ? 'Ay Sonu Nöbet Özeti oluşturuldu'
                : 'Günaşırı, Mesai Karşılığı, Fazla Mesai, Nöbet Sayısı'
            })`
          : '';
      const srcNote = exportRes.srcLegendDetected
        ? ' · SRC nöbeti rengi uygulandı'
        : '';
      setUserTemplateFeedback({
        type: 'success',
        message: `'${exportRes.sheetName}' sekmesinde ${exportRes.matchedCount} personel satırı${summaryNote}${srcNote} dolduruldu ve '${exportRes.outputFileName}' indirildi.${unmatchedNote}`,
      });
    } catch (err) {
      setUserTemplateFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Excel şablonuna aktarım sırasında bir hata oluştu.',
      });
    } finally {
      setExportingUserTemplate(false);
    }
  };

  const handleExportToCalendarTemplate = async (fileOverride?: File) => {
    const targetFile = fileOverride || calendarTemplateFile;
    if (!targetFile) {
      setCalendarTemplateFeedback({
        type: 'error',
        message: 'Lütfen önce takvim şablonu Excel (.xlsx) dosyanızı yükleyin.',
      });
      calendarTemplateInputRef.current?.click();
      return;
    }

    try {
      setExportingCalendarTemplate(true);
      setCalendarTemplateFeedback(null);
      const res = await exportToCalendarTemplateExcel(
        targetFile,
        result.assignments,
        data
      );
      setCalendarTemplateFeedback({
        type: 'success',
        message: `'${res.sheetName}' sekmesinde ${res.filledDaysCount} gün takvim hücresi dolduruldu${
          res.clearedOverflowCount > 0 ? `, ${res.clearedOverflowCount} taşan gün temizlendi` : ''
        } ve '${res.outputFileName}' indirildi.`,
      });
    } catch (err) {
      setCalendarTemplateFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Takvim şablonuna aktarım sırasında bir hata oluştu.',
      });
    } finally {
      setExportingCalendarTemplate(false);
    }
  };

  const roleToKey = (role: RoleType): 'es' | 'ysp' | 'src' =>
    role === 'ES' ? 'es' : role === 'YSP' ? 'ysp' : 'src';

  const cloneAssignments = (assignments: DailyAssignment[]): DailyAssignment[] =>
    assignments.map((d) => ({
      ...d,
      es: d.es.map((s) => ({ ...s })),
      ysp: d.ysp.map((s) => ({ ...s })),
      src: d.src.map((s) => ({ ...s })),
    }));

  const recomputeDaySplitFlags = (day: DailyAssignment) => {
    day.splitModeES_YSP =
      day.es.length > 1 || day.ysp.length > 1
        ? day.es.some((s) => s.hours === 8 || s.hours === 16) ||
          day.ysp.some((s) => s.hours === 8 || s.hours === 16)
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

  const commitManualAssignments = (nextAssignments: DailyAssignment[], description: string) => {
    if (!onManualUpdateAssignments) return;
    setManualHistory((prev) => [...prev.slice(-19), cloneAssignments(result.assignments)]);
    setLastManualActionMsg(description);
    onManualUpdateAssignments(nextAssignments);
  };

  const handleUndoManualEdit = () => {
    if (!onManualUpdateAssignments || manualHistory.length === 0) return;
    const prevAssignments = manualHistory[manualHistory.length - 1];
    setManualHistory((prev) => prev.slice(0, -1));
    setLastManualActionMsg('Son manuel değişiklik geri alındı.');
    onManualUpdateAssignments(prevAssignments);
  };

  const handleToggleSwapSelect = (ref: SelectedShiftRef) => {
    const isSame = (a: SelectedShiftRef | null, b: SelectedShiftRef) =>
      a !== null && a.date === b.date && a.role === b.role && a.segIndex === b.segIndex;

    if (isSame(swapSlot1, ref)) {
      setSwapSlot1(null);
      return;
    }
    if (isSame(swapSlot2, ref)) {
      setSwapSlot2(null);
      return;
    }
    if (!swapSlot1) {
      setSwapSlot1(ref);
    } else {
      setSwapSlot2(ref);
    }
  };

  const handleExecuteSwap = () => {
    if (!swapSlot1 || !swapSlot2) return;
    const next = cloneAssignments(result.assignments);
    const d1 = next.find((d) => d.date === swapSlot1.date);
    const d2 = next.find((d) => d.date === swapSlot2.date);
    if (!d1 || !d2) return;

    const k1 = roleToKey(swapSlot1.role);
    const k2 = roleToKey(swapSlot2.role);
    const seg1 = d1[k1][swapSlot1.segIndex];
    const seg2 = d2[k2][swapSlot2.segIndex];
    if (!seg1 || !seg2) return;

    const p1Name = resolvePersonName(seg1.personId);
    const p2Name = resolvePersonName(seg2.personId);

    // Swap personIds between the two selected shifts
    const tempPersonId = seg1.personId;
    seg1.personId = seg2.personId;
    seg2.personId = tempPersonId;

    recomputeDaySplitFlags(d1);
    recomputeDaySplitFlags(d2);

    commitManualAssignments(
      next,
      `Yer Değiştirildi: ${p1Name} (${swapSlot1.dayOfMonth} ${monthNameTR} ${swapSlot1.role}) ⇄ ${p2Name} (${swapSlot2.dayOfMonth} ${monthNameTR} ${swapSlot2.role})`
    );
    setSwapSlot1(null);
    setSwapSlot2(null);
  };

  const handleSwapDualWorkerDriversOnDay = (dateStr: string) => {
    const next = cloneAssignments(result.assignments);
    const day = next.find((d) => d.date === dateStr);
    if (!day) return;
    const day12Seg = day.src.find(
      (s) => isWorkerDriverId(s.personId) && s.hours === 12 && s.startTime === '09:00'
    );
    const night12Seg = day.src.find(
      (s) => isWorkerDriverId(s.personId) && s.hours === 12 && s.startTime === '21:00'
    );
    if (!day12Seg || !night12Seg || day12Seg.personId === night12Seg.personId) return;

    const oldDayName = resolvePersonName(day12Seg.personId);
    const oldNightName = resolvePersonName(night12Seg.personId);

    const tempPersonId = day12Seg.personId;
    day12Seg.personId = night12Seg.personId;
    night12Seg.personId = tempPersonId;

    recomputeDaySplitFlags(day);

    commitManualAssignments(
      next,
      `İşçi Sürücüler Değiştirildi (${day.dayOfMonth} ${monthNameTR}): Gündüz ${oldNightName} ⇄ Gece ${oldDayName}`
    );
  };

  const handleDeleteShift = (ref: SelectedShiftRef) => {
    const next = cloneAssignments(result.assignments);
    const day = next.find((d) => d.date === ref.date);
    if (!day) return;
    const k = roleToKey(ref.role);
    const removed = day[k][ref.segIndex];
    if (!removed) return;
    const pName = personMap.get(removed.personId)?.name || removed.personId;
    day[k].splice(ref.segIndex, 1);
    recomputeDaySplitFlags(day);

    commitManualAssignments(
      next,
      `Nöbet Silindi: ${ref.dayOfMonth} ${monthNameTR} (${ref.role}) — ${pName} (${removed.hours}s)`
    );
    if (editingShift?.date === ref.date && editingShift?.role === ref.role) {
      setEditingShift(null);
    }
  };

  const slotToTiming = (
    slot: '24' | '12_DAY' | '12_NIGHT' | '8_DAY' | '16_NIGHT'
  ): {
    hours: 24 | 16 | 12 | 8;
    startTime: '09:00' | '17:00' | '21:00';
    endTime: '09:00' | '17:00' | '21:00';
  } => {
    switch (slot) {
      case '12_DAY':
        return { hours: 12, startTime: '09:00', endTime: '21:00' };
      case '12_NIGHT':
        return { hours: 12, startTime: '21:00', endTime: '09:00' };
      case '8_DAY':
        return { hours: 8, startTime: '09:00', endTime: '17:00' };
      case '16_NIGHT':
        return { hours: 16, startTime: '17:00', endTime: '09:00' };
      default:
        return { hours: 24, startTime: '09:00', endTime: '09:00' };
    }
  };

  const handleOpenEditShift = (ref: SelectedShiftRef) => {
    setEditingShift(ref);
    setEditTargetPersonId(ref.personId);
    setEditTargetDate(ref.date);
    setEditTargetRole(ref.role);
    setEditMoveMode('CHANGE_PERSON');
    if (ref.hours === 8) {
      setEditShiftSlot('8_DAY');
    } else if (ref.hours === 16) {
      setEditShiftSlot('16_NIGHT');
    } else if (ref.hours === 12 && ref.startTime === '21:00') {
      setEditShiftSlot('12_NIGHT');
    } else if (ref.hours === 12) {
      setEditShiftSlot('12_DAY');
    } else {
      setEditShiftSlot('24');
    }
  };

  const handleSaveEditShift = () => {
    if (!editingShift) return;
    const next = cloneAssignments(result.assignments);
    const srcDay = next.find((d) => d.date === editingShift.date);
    if (!srcDay) return;
    const srcKey = roleToKey(editingShift.role);
    const seg = srcDay[srcKey][editingShift.segIndex];
    if (!seg) return;

    const timing = slotToTiming(editShiftSlot);
    const oldPersonName = personMap.get(seg.personId)?.name || seg.personId;
    const newPerson = personMap.get(editTargetPersonId);
    const newPersonName = newPerson?.name || editTargetPersonId;

    if (editMoveMode === 'CHANGE_PERSON') {
      seg.personId = editTargetPersonId;
      seg.hours = timing.hours;
      seg.startTime = timing.startTime;
      seg.endTime = timing.endTime;
      seg.isSupport =
        newPerson !== undefined &&
        ((editingShift.role === 'SRC' && newPerson.primaryPool !== 'SRC') ||
          (editingShift.role !== 'SRC' && newPerson.primaryPool === 'SRC'));
      srcDay[srcKey].sort((a, b) => a.startTime.localeCompare(b.startTime));
      recomputeDaySplitFlags(srcDay);
      commitManualAssignments(
        next,
        `Nöbet Güncellendi: ${editingShift.dayOfMonth} ${monthNameTR} (${editingShift.role}) · ${oldPersonName} → ${newPersonName} (${timing.startTime}–${timing.endTime}, ${timing.hours}s)`
      );
    } else {
      const dstDay = next.find((d) => d.date === editTargetDate);
      if (!dstDay) return;
      const dstKey = roleToKey(editTargetRole);
      const movedSeg: AssignmentSegment = {
        ...seg,
        personId: editTargetPersonId,
        role: editTargetRole,
        hours: timing.hours,
        startTime: timing.startTime,
        endTime: timing.endTime,
        isSupport:
          newPerson !== undefined &&
          ((editTargetRole === 'SRC' && newPerson.primaryPool !== 'SRC') ||
            (editTargetRole !== 'SRC' && newPerson.primaryPool === 'SRC')),
      };

      // Remove from source cell
      srcDay[srcKey].splice(editingShift.segIndex, 1);
      // Place in target cell (if moving a 24h shift into a cell, replace existing 24h or append if partial)
      if (movedSeg.hours === 24) {
        dstDay[dstKey] = [movedSeg];
      } else {
        dstDay[dstKey].push(movedSeg);
        dstDay[dstKey].sort((a, b) => a.startTime.localeCompare(b.startTime));
      }

      recomputeDaySplitFlags(srcDay);
      recomputeDaySplitFlags(dstDay);
      commitManualAssignments(
        next,
        `Nöbet Hücreye Taşındı: ${newPersonName} (${movedSeg.startTime}–${movedSeg.endTime}, ${movedSeg.hours}s) · ${editingShift.dayOfMonth} ${monthNameTR} (${editingShift.role}) → ${dstDay.dayOfMonth} ${monthNameTR} (${editTargetRole})`
      );
    }
    setEditingShift(null);
  };

  const handleConfirmAddShift = () => {
    if (!addingCell || !addPersonId) return;
    const next = cloneAssignments(result.assignments);
    const day = next.find((d) => d.date === addingCell.date);
    if (!day) return;
    const k = roleToKey(addingCell.role);
    const p = personMap.get(addPersonId);
    const pName = p?.name || addPersonId;
    const timing = slotToTiming(addShiftSlot);

    const newSeg: AssignmentSegment = {
      personId: addPersonId,
      role: addingCell.role,
      startTime: timing.startTime,
      endTime: timing.endTime,
      hours: timing.hours,
      isSupport:
        p !== undefined &&
        ((addingCell.role === 'SRC' && p.primaryPool !== 'SRC') ||
          (addingCell.role !== 'SRC' && p.primaryPool === 'SRC')),
    };

    if (newSeg.hours === 24) {
      day[k] = [newSeg];
    } else {
      day[k].push(newSeg);
      day[k].sort((a, b) => a.startTime.localeCompare(b.startTime));
    }
    recomputeDaySplitFlags(day);

    commitManualAssignments(
      next,
      `Nöbet Eklendi: ${addingCell.dayOfMonth} ${monthNameTR} (${addingCell.role}) — ${pName} (${newSeg.startTime}–${newSeg.endTime}, ${newSeg.hours}s)`
    );
    setAddingCell(null);
  };

  const renderRoleCell = (
    segs: AssignmentSegment[],
    roleTheme: 'ES' | 'YSP' | 'SRC',
    dateStr: string,
    dayOfMonth: number
  ) => {
    const themeMap = {
      ES: {
        cardBg: 'bg-sky-50/90 border-sky-200 text-sky-950',
        badge: 'bg-sky-600 text-white',
      },
      YSP: {
        cardBg: 'bg-emerald-50/90 border-emerald-200 text-emerald-950',
        badge: 'bg-emerald-600 text-white',
      },
      SRC: {
        cardBg: 'bg-orange-50/90 border-orange-200 text-orange-950',
        badge: 'bg-orange-600 text-white',
      },
    }[roleTheme];

    return (
      <div className="space-y-1.5">
        {segs.length === 0 && (
          <div className="p-2 rounded-xl border border-dashed border-rose-300 bg-rose-50/60 text-[11px] font-bold text-rose-800 flex items-center justify-between">
            <span>Nöbetçi Atanmadı</span>
          </div>
        )}
        {segs.map((seg, idx) => {
          const isWorker = isWorkerDriverId(seg.personId);
          const p = isWorker ? undefined : personMap.get(seg.personId);
          const upperName = resolvePersonName(seg.personId).toLocaleUpperCase('tr-TR');
          const isHighlighted =
            highlightPersonId !== 'ALL' && seg.personId === highlightPersonId;
          const isDimmed =
            highlightPersonId !== 'ALL' && seg.personId !== highlightPersonId;
          const isFixedSrc =
            !isWorker &&
            roleTheme === 'SRC' &&
            data.fixedSRC.some((f) => f.date === dateStr && f.personId === seg.personId);

          const refObj: SelectedShiftRef = {
            date: dateStr,
            dayOfMonth,
            role: roleTheme,
            segIndex: idx,
            personId: seg.personId,
            hours: seg.hours,
            startTime: seg.startTime,
            endTime: seg.endTime,
          };

          const isSelectedForSwap =
            (swapSlot1?.date === dateStr &&
              swapSlot1?.role === roleTheme &&
              swapSlot1?.segIndex === idx) ||
            (swapSlot2?.date === dateStr &&
              swapSlot2?.role === roleTheme &&
              swapSlot2?.segIndex === idx);

          return (
            <div
              key={idx}
              onClick={() =>
                setHighlightPersonId((prev) =>
                  prev === seg.personId ? 'ALL' : seg.personId
                )
              }
              title="Bu personelin nöbetlerini vurgulamak için tıklayın"
              className={`p-2 rounded-xl border transition-all cursor-pointer ${
                isSelectedForSwap
                  ? 'bg-amber-100 border-amber-500 ring-2 ring-amber-500 text-slate-950 shadow-md'
                  : isHighlighted
                  ? 'bg-gradient-to-r from-indigo-900 to-blue-900 text-white border-amber-400 ring-2 ring-amber-400 shadow-md scale-[1.01]'
                  : isDimmed
                  ? 'bg-slate-50/60 text-slate-400 border-slate-200 opacity-50'
                  : isWorker
                  ? 'bg-slate-800 border-slate-900 text-white shadow-xs'
                  : themeMap.cardBg
              }`}
            >
              <div className="flex items-center justify-between gap-1.5">
                <span className="text-xs sm:text-sm font-extrabold tracking-tight leading-snug">
                  {upperName}
                </span>
                <div className="flex items-center gap-1 shrink-0">
                  {isFixedSrc && (
                    <span
                      className={`px-1.5 py-0.5 text-[10px] font-bold rounded ${
                        isHighlighted
                          ? 'bg-amber-400 text-slate-950'
                          : 'bg-orange-200 text-orange-950'
                      }`}
                    >
                      Sabit
                    </span>
                  )}
                  {isWorker ? (
                    <span className="px-1.5 py-0.5 text-[10px] font-extrabold rounded bg-amber-400 text-slate-950">
                      İŞÇİ SRC
                    </span>
                  ) : (
                    p && (
                      <span
                        className={`px-1.5 py-0.5 text-[10px] font-bold rounded ${
                          isHighlighted ? 'bg-white/20 text-white' : themeMap.badge
                        }`}
                      >
                        {formatPersonTitleLabel(p.title)}
                      </span>
                    )
                  )}
                </div>
              </div>
              <div className="flex items-center justify-between gap-1 mt-1">
                <div
                  className={`text-xs font-mono tabular-nums font-semibold ${
                    isHighlighted || isWorker ? 'text-amber-300' : 'opacity-80'
                  }`}
                >
                  {seg.startTime}–{seg.endTime} ({seg.hours}s)
                  {seg.isSupport ? ' · Destek' : ''}
                </div>

                {/* Manual Edit Action Buttons on Each Shift */}
                {onManualUpdateAssignments && (
                  <div
                    className="flex items-center gap-1"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => handleToggleSwapSelect(refObj)}
                      className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold border transition-colors cursor-pointer inline-flex items-center gap-0.5 ${
                        isSelectedForSwap
                          ? 'bg-amber-500 text-slate-950 border-amber-700'
                          : isHighlighted
                          ? 'bg-white/15 text-white border-white/30 hover:bg-white/25'
                          : 'bg-white/90 text-slate-700 border-slate-300 hover:bg-amber-50 hover:border-amber-400'
                      }`}
                      title="İki personelin nöbetini karşılıklı değiştirmek için seçin"
                    >
                      <ArrowLeftRight className="w-2.5 h-2.5" />
                      {isSelectedForSwap ? 'Seçildi' : 'Yer Değiştir'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleOpenEditShift(refObj)}
                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold border transition-colors cursor-pointer inline-flex items-center gap-0.5 ${
                        isHighlighted
                          ? 'bg-white/15 text-white border-white/30 hover:bg-white/25'
                          : 'bg-white/90 text-indigo-800 border-indigo-200 hover:bg-indigo-50'
                      }`}
                      title="Nöbeti başka bir personele veya başka bir hücreye taşı"
                    >
                      <Edit3 className="w-2.5 h-2.5" />
                      Taşı
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteShift(refObj)}
                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold border transition-colors cursor-pointer inline-flex items-center ${
                        isHighlighted
                          ? 'bg-rose-500/80 text-white border-rose-300 hover:bg-rose-600'
                          : 'bg-white/90 text-rose-700 border-rose-200 hover:bg-rose-50'
                      }`}
                      title="Bu nöbeti sil"
                    >
                      <Trash2 className="w-2.5 h-2.5" />
                    </button>
                  </div>
                )}
              </div>
            </div>
          );
        })}

        {/* Quick 1-Click Swap Button for Dual 12h Worker Drivers */}
        {onManualUpdateAssignments &&
          roleTheme === 'SRC' &&
          segs.length === 2 &&
          segs.some((s) => isWorkerDriverId(s.personId) && s.hours === 12 && s.startTime === '09:00') &&
          segs.some((s) => isWorkerDriverId(s.personId) && s.hours === 12 && s.startTime === '21:00') && (
            <button
              type="button"
              onClick={() => handleSwapDualWorkerDriversOnDay(dateStr)}
              className="w-full py-1.5 px-2.5 rounded-lg border border-amber-400 bg-amber-50 hover:bg-amber-100 text-[11px] font-extrabold text-amber-950 transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5 shadow-xs"
              title="Bu gündeki işçi sürücülerin gündüz (09:00–21:00) ve gece (21:00–09:00) vardiyalarını kendi aralarında değiştir"
            >
              <ArrowLeftRight className="w-3.5 h-3.5 text-amber-700" />
              <span>İşçileri Değiştir (Gündüz ⇄ Gece)</span>
            </button>
          )}

        {/* Add Shift Button per Cell */}
        {onManualUpdateAssignments && segs.length < 2 && (
          <button
            type="button"
            onClick={() => {
              setAddingCell({ date: dateStr, dayOfMonth, role: roleTheme });
              setAddPersonId(
                data.personnel.find((p) =>
                  roleTheme === 'ES'
                    ? canTitleBeES(p.title) && p.canES
                    : roleTheme === 'YSP'
                    ? p.canYSP
                    : p.canSRC
                )?.id ||
                  data.personnel[0]?.id ||
                  ''
              );
              if (segs.length === 0) {
                setAddShiftSlot('24');
              } else if (segs[0].hours === 8) {
                setAddShiftSlot('16_NIGHT');
              } else if (segs[0].hours === 16) {
                setAddShiftSlot('8_DAY');
              } else if (segs[0].hours === 12 && segs[0].startTime === '21:00') {
                setAddShiftSlot('12_DAY');
              } else {
                setAddShiftSlot('12_NIGHT');
              }
            }}
            className="w-full py-1 px-2 text-[10px] font-bold text-slate-600 hover:text-indigo-900 bg-white/70 hover:bg-indigo-50 border border-dashed border-slate-300 hover:border-indigo-400 rounded-lg inline-flex items-center justify-center gap-1 transition-colors cursor-pointer"
          >
            <Plus className="w-3 h-3" />
            Nöbet Ekle
          </button>
        )}
      </div>
    );
  };

  const liveSummaries = computeMonthlySummaries(result.assignments, data);

  const highlightedSummary =
    highlightPersonId !== 'ALL'
      ? liveSummaries.find((s) => s.personId === highlightPersonId)
      : null;

  const finalValidatorChecks = [
    'E.S. görevlerinin tamamı yalnızca AABT unvanlı personellere atandı (ATT E.S. = 0)',
    `Seçilen ayın tamamında (${result.assignments.length} gün) her gün tam 1 E.S. mevcut`,
    `Seçilen ayın tamamında (${result.assignments.length} gün) her gün tam 1 YSP mevcut`,
    `Seçilen ayın tamamında (${result.assignments.length} gün) her gün tam 1 SRC mevcut`,
    'Hiçbir personel aynı zaman diliminde iki farklı görevde yer almıyor',
    'Dinlenme kuralları (24s→24s, 16s→24s, 12s→12s, 8s→16s) eksiksiz sağlandı',
    'Günaşırı sayısı tüm personeller için maksimum 3 sınırında (Önceki ay son nöbeti dahil)',
    'Her günaşırı nöbet sonrasında ertesi gün ve sonraki gün (2 tam gün) kesin boş bırakıldı',
    'Nöbetler arası maksimum 9 boş gün kuralı tüm personeller için sağlandı (≥10 boş gün = 0)',
    'Yıllık izinden önce maksimum 3 gün boşluk sağlandı, önceki gün 00:00 sonrası gece nöbeti yazılmadı (gündüz 12/8s serbest) ve dönüş günü zorunlu nöbet verildi',
    'Eğitim günlerinde nöbet yazılmadı; eğitim öncesi gün 00:00 sonrası gece nöbeti engellendi (gündüz 12/8s serbest)',
    `Kullanıcı tarafından sabitlenen tüm SRC görevleri (${data.fixedSRC.length} adet) değiştirilmeden korundu`,
    `Kullanıcı özel nöbet istekleri (${data.preferences.length} adet İstiyor/İstemiyor) eksiksiz uygulandı`,
    'Fazla mesai tercihleri, ekstra fazla mesai önceliği ve yıllık izinli personel dengesi kurallara uygun dağıtıldı',
    'Mecbur kalınmadıkça sürücülerden (SRC) destek alınmaması ve havuzlar arası destek kuralları sağlandı',
    'Çıktılarda yalnızca seçilen ayın tarihleri yer alıyor (Önceki/sonraki ay tarihleri gizlendi)',
  ];

  const liveSuggestions = generateScheduleSuggestions(
    {
      ...result,
      summaries: liveSummaries,
    },
    data
  );

  return (
    <div className="space-y-6">
      {/* Top Export & Command Bar */}
      <section className="bg-white border-2 border-emerald-300 rounded-2xl p-6 shadow-md">
        <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-5 pb-5 border-b border-slate-200">
          <div>
            {result.validationIssues.length === 0 ? (
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-emerald-100 border border-emerald-300 text-xs font-extrabold text-emerald-900">
                <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                <span>SON KESİN DOĞRULAMA GEÇTİ (16/16 KURAL · 0 İHLAL)</span>
              </div>
            ) : (
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-rose-100 border border-rose-300 text-xs font-extrabold text-rose-900">
                <AlertTriangle className="w-4 h-4 text-rose-700" />
                <span>MANUEL DÜZENLEME AKTİF ({result.validationIssues.length} KURAL UYARISI)</span>
              </div>
            )}
            <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 mt-2">
              {monthYearUpper} AYLIK NÖBET LİSTESİ HAZIR
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
              Bursa 112 ASHİ Nöbet · Ulus Nokta Katkılarıyla... · 1 {monthNameTR} –{' '}
              {result.assignments.length} {monthNameTR} {year}
            </p>
          </div>

          {/* Prominent Colorful Export Controls */}
          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={pdfLayoutMode}
              onChange={(e) =>
                setPdfLayoutMode(e.target.value as 'AUTO_READABLE' | 'SINGLE_PAGE')
              }
              aria-label="PDF Sayfa Düzeni"
              className="px-3 py-2.5 text-xs font-bold bg-slate-100 border border-slate-300 rounded-xl text-slate-900"
            >
              <option value="SINGLE_PAGE">PDF: A4 Yatay Takvim (Siyah-Beyaz)</option>
              <option value="AUTO_READABLE">PDF: Standart A4 Takvim Düzeni</option>
            </select>

            <select
              value={pdfOrientation}
              onChange={(e) =>
                setPdfOrientation(e.target.value as 'portrait' | 'landscape')
              }
              aria-label="PDF Yönü"
              className="px-3 py-2.5 text-xs font-bold bg-slate-100 border border-slate-300 rounded-xl text-slate-900"
            >
              <option value="landscape">A4 Yatay (Önerilen Takvim)</option>
              <option value="portrait">A4 Dikey</option>
            </select>

            <button
              type="button"
              disabled={exportingPdf}
              onClick={handleDownloadPdf}
              title={`A4 tek sayfa siyah-beyaz takvim PDF indir (${getPdfExportFilename(month)})`}
              className="inline-flex items-center gap-2 px-5 py-3 text-xs sm:text-sm font-extrabold text-white bg-gradient-to-r from-slate-800 to-slate-950 hover:from-slate-700 hover:to-slate-900 rounded-xl shadow-md disabled:opacity-50 transition-all cursor-pointer whitespace-nowrap"
            >
              <FileText className="w-4 h-4 text-amber-400" />
              {exportingPdf ? 'PDF Hazırlanıyor...' : 'A4 Tek Sayfa PDF İndir'}
            </button>

            <button
              type="button"
              disabled={exportingExcel}
              onClick={handleDownloadExcel}
              title={`Profesyonel Excel şablonunu indir (${monthNameTR} Nöbet.xlsx)`}
              className="inline-flex items-center gap-2 px-5 py-3 text-xs sm:text-sm font-extrabold text-white bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 rounded-xl shadow-md shadow-emerald-600/25 disabled:opacity-50 transition-all cursor-pointer whitespace-nowrap"
            >
              <FileSpreadsheet className="w-4 h-4" />
              {exportingExcel ? 'Excel Hazırlanıyor...' : "EXCEL'E AKTAR"}
            </button>

            <button
              type="button"
              onClick={onRegenerate}
              className="inline-flex items-center gap-1.5 px-4 py-3 text-xs font-extrabold text-white bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-500 hover:to-blue-500 rounded-xl shadow-md transition-all cursor-pointer whitespace-nowrap"
              title="Alternatif geçerli nöbet dağılımı oluştur"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Yeniden Dağıt
            </button>
          </div>
        </div>

        {/* Alternative Valid Schedule Combinations Switcher */}
        {alternatives.length > 0 && onSelectAlternative && (
          <div className="mt-4 pt-4 border-t border-slate-200 bg-gradient-to-r from-indigo-50/80 via-slate-50 to-blue-50/70 p-3.5 rounded-xl border border-indigo-200 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0">
                  <Layers className="w-4 h-4" />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-extrabold uppercase tracking-wide text-indigo-950">
                      Alternatif Geçerli Kombinasyonlar
                    </span>
                    <span className="px-2 py-0.5 text-[11px] font-extrabold rounded-md bg-indigo-600 text-white font-mono tabular-nums">
                      {activeAlternativeIndex + 1} / {alternatives.length}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600">
                    Tüm kombinasyonlar aynı istek, izin, eğitim ve kesin kuralları sağlar. Sırayla inceleyip seçebilirsiniz.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0 flex-wrap">
                <div className="inline-flex items-center rounded-lg border border-indigo-300 bg-white overflow-hidden shadow-xs">
                  <button
                    type="button"
                    disabled={activeAlternativeIndex <= 0}
                    onClick={() => onSelectAlternative(activeAlternativeIndex - 1)}
                    className="inline-flex items-center gap-1 px-3 py-2 text-xs font-extrabold text-indigo-900 hover:bg-indigo-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                    title="Önceki kombinasyon"
                  >
                    <ChevronLeft className="w-4 h-4" />
                    Önceki
                  </button>
                  <span className="h-5 w-px bg-indigo-200" />
                  <button
                    type="button"
                    disabled={activeAlternativeIndex >= alternatives.length - 1}
                    onClick={() => onSelectAlternative(activeAlternativeIndex + 1)}
                    className="inline-flex items-center gap-1 px-3 py-2 text-xs font-extrabold text-indigo-900 hover:bg-indigo-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                    title="Sonraki kombinasyon"
                  >
                    Sonraki
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>

                {onGenerateMoreAlternatives && (
                  <button
                    type="button"
                    disabled={isGeneratingMoreAlternatives}
                    onClick={onGenerateMoreAlternatives}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-extrabold text-white bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 rounded-lg shadow-xs transition-all cursor-pointer whitespace-nowrap"
                    title="Aynı kurallarla farklı yeni kombinasyonlar ara"
                  >
                    {isGeneratingMoreAlternatives ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Plus className="w-3.5 h-3.5" />
                    )}
                    {isGeneratingMoreAlternatives ? 'Aranıyor...' : 'Yeni Alternatif Üret'}
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {alternatives.map((alt, idx) => {
                const isActive = idx === activeAlternativeIndex;
                return (
                  <button
                    key={alt.id}
                    type="button"
                    onClick={() => onSelectAlternative(idx)}
                    className={`px-3 py-2 rounded-xl border-2 text-left transition-all cursor-pointer min-w-[148px] ${
                      isActive
                        ? 'bg-indigo-600 border-indigo-700 text-white shadow-md shadow-indigo-600/20'
                        : 'bg-white border-slate-200 text-slate-800 hover:border-indigo-400 hover:bg-indigo-50/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-extrabold whitespace-nowrap">
                        {alt.label}
                      </span>
                      {idx === 0 && (
                        <span
                          className={`px-1.5 py-0.5 text-[10px] font-bold rounded ${
                            isActive
                              ? 'bg-amber-400 text-slate-950'
                              : 'bg-amber-100 text-amber-900'
                          }`}
                        >
                          İlk
                        </span>
                      )}
                    </div>
                    <div
                      className={`text-[10px] font-mono mt-0.5 tabular-nums whitespace-nowrap ${
                        isActive ? 'text-indigo-100' : 'text-slate-500'
                      }`}
                    >
                      {idx === 0
                        ? `Günaşırı: ${alt.totalEveryOtherCount} · Mesai±${alt.overtimeSpreadHours}s`
                        : `Fark: ${alt.diffDaysFromFirst}g · Günaşırı: ${alt.totalEveryOtherCount}`}
                    </div>
                  </button>
                );
              })}
            </div>

            {alternatives[activeAlternativeIndex] && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-medium text-slate-700 px-1">
                <span>
                  <strong className="text-slate-900">Seçili:</strong>{' '}
                  {alternatives[activeAlternativeIndex].label}
                </span>
                {activeAlternativeIndex > 0 && (
                  <span>
                    <strong className="text-slate-900">1. Listeye Göre Fark:</strong>{' '}
                    {alternatives[activeAlternativeIndex].diffDaysFromFirst} gün
                  </span>
                )}
                <span>
                  <strong className="text-slate-900">Günaşırı:</strong>{' '}
                  {alternatives[activeAlternativeIndex].totalEveryOtherCount}
                </span>
                <span>
                  <strong className="text-slate-900">Destek:</strong>{' '}
                  {alternatives[activeAlternativeIndex].totalSupportShifts}
                </span>
                <span>
                  <strong className="text-slate-900">Mesai Farkı:</strong>{' '}
                  {alternatives[activeAlternativeIndex].overtimeSpreadHours} saat
                </span>
                <span>
                  <strong className="text-slate-900">E.S. Farkı:</strong>{' '}
                  {alternatives[activeAlternativeIndex].esSpreadDelta}
                </span>
              </div>
            )}

            {alternativeStatusMessage && (
              <div className="text-[11px] font-semibold text-indigo-900 bg-white/90 border border-indigo-200 rounded-lg px-3 py-1.5">
                {alternativeStatusMessage}
              </div>
            )}
          </div>
        )}

        {/* User Custom Excel (.xlsx) Template Upload & Active Month Sheet Export Bar */}
        <div className="mt-4 pt-4 border-t border-slate-200 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 bg-emerald-50/70 p-3.5 rounded-xl border border-emerald-200">
          <div className="flex items-start sm:items-center gap-2.5">
            <FileSpreadsheet className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5 sm:mt-0" />
            <div>
              <div className="text-xs font-extrabold text-emerald-950 uppercase tracking-wide">
                Mevcut Excel Şablonuna Aktar ({monthNameUpper} Sekmesi · Hücre Stillerini Korur)
              </div>
              <div className="text-[11px] text-slate-600">
                Mevcut Excel dosyanızı (<code>.xlsx</code>) seçin; diğer aylara ve tablo tasarımına dokunulmadan yalnızca{' '}
                <span className="font-bold text-slate-800">&apos;{monthNameUpper}&apos;</span> sekmesindeki örtüşen personel satırları,{' '}
                <span className="font-bold text-slate-800">SRC nöbeti rengi (24/16 saat)</span>,{' '}
                <span className="font-bold text-slate-800">nöbet yazılamaz siyah kutular</span> ve altta{' '}
                <span className="font-bold text-slate-800">Ay Sonu Nöbet Özeti</span> doldurulup{' '}
                <span className="font-bold text-emerald-900">{year} Sağlıkçı Nöbet Listeleri.xlsx</span> olarak indirilir.
              </div>
              {userTemplateFeedback && (
                <div
                  className={`mt-1.5 text-xs font-bold px-2.5 py-1 rounded-lg inline-block ${
                    userTemplateFeedback.type === 'success'
                      ? 'bg-emerald-100 text-emerald-900 border border-emerald-300'
                      : 'bg-rose-100 text-rose-900 border border-rose-300'
                  }`}
                >
                  {userTemplateFeedback.message}
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <label className="inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-bold text-slate-800 bg-white hover:bg-slate-50 border border-emerald-300 rounded-xl shadow-xs cursor-pointer transition-colors">
              <Upload className="w-3.5 h-3.5 text-emerald-700" />
              <span className="max-w-[200px] truncate">
                {userTemplateFile ? userTemplateFile.name : 'Excel Dosyası Seç (.xlsx)'}
              </span>
              <input
                ref={templateFileInputRef}
                type="file"
                accept=".xlsx"
                onChange={(e) => {
                  const f = e.target.files?.[0] || null;
                  setUserTemplateFile(f);
                  if (f) {
                    setUserTemplateFeedback({
                      type: 'success',
                      message: `Seçilen dosya: ${f.name} — Aktarmak için "Kendi Excel'ime Aktar (${monthNameUpper})" butonuna tıklayın.`,
                    });
                  }
                }}
                className="text-xs text-slate-700 file:mr-2 file:py-1 file:px-2.5 file:rounded-lg file:border-0 file:text-xs file:font-bold file:bg-emerald-100 file:text-emerald-900 hover:file:bg-emerald-200 cursor-pointer"
              />
            </label>

            <button
              type="button"
              disabled={exportingUserTemplate}
              onClick={() => handleExportToUserTemplate()}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs sm:text-sm font-extrabold text-white bg-gradient-to-r from-teal-700 to-emerald-700 hover:from-teal-600 hover:to-emerald-600 rounded-xl shadow-md disabled:opacity-50 transition-all cursor-pointer whitespace-nowrap"
            >
              <FileSpreadsheet className="w-4 h-4 text-amber-300" />
              {exportingUserTemplate
                ? `${monthNameUpper} Sekmesi Dolduruluyor...`
                : `Kendi Excel'ime Aktar (${monthNameUpper})`}
            </button>
          </div>
        </div>

        {/* Calendar Grid Excel (.xlsx) Template Upload & Export Bar (e.g. NÖBETLER TABLO.xlsx) */}
        <div className="mt-3 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 bg-indigo-50/70 p-3.5 rounded-xl border border-indigo-200">
          <div className="flex items-start sm:items-center gap-2.5">
            <TableProperties className="w-5 h-5 text-indigo-700 shrink-0 mt-0.5 sm:mt-0" />
            <div>
              <div className="text-xs font-extrabold text-indigo-950 uppercase tracking-wide">
                Takvim Şablonuna Aktar (.xlsx) ({monthNameUpper} {year} · Formül ve Stilleri Korur)
              </div>
              <div className="text-[11px] text-slate-600">
                Takvim düzenindeki <code>.xlsx</code> şablonunuzu (örn. <code>NÖBETLER TABLO.xlsx</code>) yükleyin;{' '}
                <span className="font-bold text-slate-800">B–H</span> sütunlarındaki tarih formülleri ve düzen korunarak{' '}
                <span className="font-bold text-slate-800">E.S. / YSP / SRC</span> ekipleri 3 satır halinde işlenir ve{' '}
                <span className="font-bold text-indigo-900">NOBET_LISTESI_[AY]_{year}.xlsx</span> olarak indirilir.
              </div>
              {calendarTemplateFeedback && (
                <div
                  className={`mt-1.5 text-xs font-bold px-2.5 py-1 rounded-lg inline-block ${
                    calendarTemplateFeedback.type === 'success'
                      ? 'bg-emerald-100 text-emerald-900 border border-emerald-300'
                      : 'bg-rose-100 text-rose-900 border border-rose-300'
                  }`}
                >
                  {calendarTemplateFeedback.message}
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <label className="inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-bold text-slate-800 bg-white hover:bg-slate-50 border border-indigo-300 rounded-xl shadow-xs cursor-pointer transition-colors">
              <Upload className="w-3.5 h-3.5 text-indigo-700" />
              <span className="max-w-[200px] truncate">
                {calendarTemplateFile ? calendarTemplateFile.name : 'Takvim Şablonu Seç (.xlsx)'}
              </span>
              <input
                ref={calendarTemplateInputRef}
                type="file"
                accept=".xlsx"
                onChange={(e) => {
                  const f = e.target.files?.[0] || null;
                  setCalendarTemplateFile(f);
                  if (f) {
                    setCalendarTemplateFeedback({
                      type: 'success',
                      message: `Seçilen takvim şablonu: ${f.name} — Aktarmak için "Excel Şablonuna Aktar (.xlsx)" butonuna tıklayın.`,
                    });
                  }
                }}
                className="text-xs text-slate-700 file:mr-2 file:py-1 file:px-2.5 file:rounded-lg file:border-0 file:text-xs file:font-bold file:bg-indigo-100 file:text-indigo-900 hover:file:bg-indigo-200 cursor-pointer"
              />
            </label>

            <button
              type="button"
              disabled={exportingCalendarTemplate}
              onClick={() => handleExportToCalendarTemplate()}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs sm:text-sm font-extrabold text-white bg-gradient-to-r from-indigo-700 to-blue-700 hover:from-indigo-600 hover:to-blue-600 rounded-xl shadow-md disabled:opacity-50 transition-all cursor-pointer whitespace-nowrap"
            >
              <FileSpreadsheet className="w-4 h-4 text-amber-300" />
              {exportingCalendarTemplate
                ? `${monthNameUpper} Takvimi Dolduruluyor...`
                : 'Excel Şablonuna Aktar (.xlsx)'}
            </button>
          </div>
        </div>

        {/* Overtime Distribution Buttons Bar */}
        {onBalanceOvertime && (
          <div className="mt-4 pt-4 border-t border-slate-200 flex flex-col gap-3 bg-slate-50/80 p-3.5 rounded-xl border border-slate-200">
            {/* Scope Toggle Row */}
            {onUpdateOvertimeBalanceScope && (
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-3 border-b border-slate-200/80">
                <div className="text-xs font-extrabold text-slate-800 flex items-center gap-2">
                  <Scale className="w-4 h-4 text-emerald-700 shrink-0" />
                  <span>Fazla Mesai Eşitleme Kapsamı:</span>
                </div>
                <div className="inline-flex flex-wrap items-center gap-1.5 bg-white p-1 rounded-xl border border-slate-300 shadow-2xs">
                  <button
                    type="button"
                    onClick={() => onUpdateOvertimeBalanceScope('WITHIN_POOL')}
                    className={`px-3 py-1.5 text-xs font-extrabold rounded-lg transition-all cursor-pointer whitespace-nowrap ${
                      (data.settings.overtimeBalanceScope ?? 'WITHIN_POOL') === 'WITHIN_POOL'
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                    title="Sağlıkçıların ve sürücülerin fazla mesaileri kendi havuzları içinde eşitlenir; destek yalnız zorunluluk halinde alınır"
                  >
                    Sürücü & Sağlıkçılar Kendi Aralarında Eşit
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateOvertimeBalanceScope('ALL_STATION')}
                    className={`px-3 py-1.5 text-xs font-extrabold rounded-lg transition-all cursor-pointer whitespace-nowrap ${
                      data.settings.overtimeBalanceScope === 'ALL_STATION'
                        ? 'bg-indigo-600 text-white shadow-xs'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                    title="Tüm listede fazla mesaileri eşitlemek için destek isteyen/öncelikli personellere çapraz destek ve 2 adımlı aktarım uygulanabilir"
                  >
                    Tüm Listede Fazla Mesaileri Eşit Dağıt
                  </button>
                </div>
              </div>
            )}

            <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
              <div className="flex items-center gap-2">
                <Scale className="w-4 h-4 text-purple-700 shrink-0" />
                <div>
                  <div className="text-xs font-extrabold text-slate-900 uppercase tracking-wide flex flex-wrap items-center gap-2">
                    <span>Fazla Mesai Dağıtım Seçenekleri</span>
                    {selectedNonSplitPersonIds.length > 0 && (
                      <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-900 text-[10px] font-black border border-indigo-300">
                        {selectedNonSplitPersonIds.length} Kişi Bölmeden İçin Seçili
                      </span>
                    )}
                    {selected12SplitPersonIds.length > 0 && (
                      <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[10px] font-black border border-amber-300">
                        {selected12SplitPersonIds.length} Kişi 12-12 İçin Seçili
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-600">
                    Nöbetleri bölmeden veya 12+12 şeklinde bölerek fazla mesaiyi eşitler. "Bölmeden İsimleri Seç" ve "12-12 İsimleri Seç" butonlarıyla fazla mesai alacak personelleri doğrudan belirleyebilirsiniz.
                  </div>
                </div>
              </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Select Non-Split Personnel Button */}
              <button
                type="button"
                onClick={() => setIsNonSplitNamesModalOpen(true)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-extrabold rounded-xl border transition-all cursor-pointer whitespace-nowrap ${
                  selectedNonSplitPersonIds.length > 0
                    ? 'bg-gradient-to-r from-indigo-700 to-slate-900 text-white border-indigo-800 ring-2 ring-indigo-300 shadow-md'
                    : 'bg-white text-slate-800 border-slate-300 hover:bg-indigo-50 hover:border-indigo-300 shadow-xs'
                }`}
                title="Bölmeden eşit dağıtımda 24 saatlik fazla mesai nöbetlerini alacak personelleri seçin"
              >
                <Users className="w-3.5 h-3.5 text-indigo-600" />
                <span>Bölmeden İsimleri Seç</span>
                {selectedNonSplitPersonIds.length > 0 ? (
                  <span className="px-1.5 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[10px] font-black">
                    {selectedNonSplitPersonIds.length}
                  </span>
                ) : (
                  <span className="px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-500 text-[10px] font-bold">
                    Tümü
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => onBalanceOvertime(0, selectedNonSplitPersonIds)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-extrabold rounded-xl border transition-all cursor-pointer whitespace-nowrap ${
                  overtimeBalanceFeedback?.maxAllowedSplits === 0
                    ? 'bg-gradient-to-r from-slate-800 to-indigo-950 text-white border-indigo-900 ring-2 ring-amber-400 shadow-md'
                    : 'bg-white text-slate-800 border-slate-300 hover:bg-indigo-50 hover:border-indigo-400 shadow-xs'
                }`}
                title="Hiçbir nöbeti 12+12 bölmeden, mevcut blokları koruyarak fazla mesaiyi seçilen/öncelikli personellere eşit dağıtır (0 bölme)"
              >
                <Scale className="w-3.5 h-3.5 text-indigo-500" />
                Eşit Dağıt — Bölmeden
              </button>

              <div className="h-6 w-px bg-slate-300 mx-1 hidden sm:block" />

              {/* Select 12-12 Personnel Button */}
              <button
                type="button"
                onClick={() => setIsSplitNamesModalOpen(true)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-extrabold rounded-xl border transition-all cursor-pointer whitespace-nowrap ${
                  selected12SplitPersonIds.length > 0
                    ? 'bg-gradient-to-r from-amber-500 to-orange-500 text-slate-950 border-amber-600 ring-2 ring-amber-300 shadow-md'
                    : 'bg-white text-slate-800 border-slate-300 hover:bg-amber-50 hover:border-amber-300 shadow-xs'
                }`}
                title="12+12 nöbet bölmelerinde 12 saatlik nöbetleri alacak personelleri seçin"
              >
                <Users className="w-3.5 h-3.5 text-amber-600" />
                <span>12-12 İsimleri Seç</span>
                {selected12SplitPersonIds.length > 0 ? (
                  <span className="px-1.5 py-0.5 rounded-full bg-slate-950 text-amber-300 text-[10px] font-black">
                    {selected12SplitPersonIds.length}
                  </span>
                ) : (
                  <span className="px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-500 text-[10px] font-bold">
                    Tümü
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => onBalanceOvertime(1, selected12SplitPersonIds)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-extrabold rounded-xl border transition-all cursor-pointer whitespace-nowrap ${
                  overtimeBalanceFeedback?.maxAllowedSplits === 1
                    ? 'bg-gradient-to-r from-violet-600 to-purple-700 text-white border-purple-800 ring-2 ring-amber-400 shadow-md'
                    : 'bg-white text-purple-900 border-purple-300 hover:bg-purple-50 hover:border-purple-400 shadow-xs'
                }`}
                title="1 adet nöbeti 12+12 bölerek 12 saatlik nöbetleri seçilen veya öncelikli personellere dağıtır ve fazla mesaiyi dengeler"
              >
                <Scale className="w-3.5 h-3.5 text-purple-600" />
                Eşit Dağıt — 1× 12+12
              </button>

              <button
                type="button"
                onClick={() => onBalanceOvertime(2, selected12SplitPersonIds)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-extrabold rounded-xl border transition-all cursor-pointer whitespace-nowrap ${
                  overtimeBalanceFeedback?.maxAllowedSplits === 2
                    ? 'bg-gradient-to-r from-fuchsia-600 to-purple-700 text-white border-fuchsia-800 ring-2 ring-amber-400 shadow-md'
                    : 'bg-white text-fuchsia-900 border-fuchsia-300 hover:bg-fuchsia-50 hover:border-fuchsia-400 shadow-xs'
                }`}
                title="En fazla 2 adet nöbeti 12+12 bölerek 12 saatlik nöbetleri seçilen veya öncelikli personellere dağıtır"
              >
                <Scale className="w-3.5 h-3.5 text-fuchsia-600" />
                Eşit Dağıt — 2× 12+12
              </button>

              {/* NEW BUTTON: 3x 12+12 */}
              <button
                type="button"
                onClick={() => onBalanceOvertime(3, selected12SplitPersonIds)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-extrabold rounded-xl border transition-all cursor-pointer whitespace-nowrap ${
                  overtimeBalanceFeedback?.maxAllowedSplits === 3
                    ? 'bg-gradient-to-r from-rose-600 to-pink-700 text-white border-rose-800 ring-2 ring-amber-400 shadow-md'
                    : 'bg-white text-rose-900 border-rose-300 hover:bg-rose-50 hover:border-rose-400 shadow-xs'
                }`}
                title="En fazla 3 adet nöbeti 12+12 bölerek 12 saatlik nöbetleri seçilen veya öncelikli personellere dağıtır ve fazla mesaiyi dengeler"
              >
                <Scale className="w-3.5 h-3.5 text-rose-600" />
                Eşit Dağıt — 3× 12+12
              </button>

              {/* NEW BUTTON: 4x 12+12 */}
              <button
                type="button"
                onClick={() => onBalanceOvertime(4, selected12SplitPersonIds)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-extrabold rounded-xl border transition-all cursor-pointer whitespace-nowrap ${
                  overtimeBalanceFeedback?.maxAllowedSplits === 4
                    ? 'bg-gradient-to-r from-amber-600 to-orange-700 text-white border-orange-800 ring-2 ring-amber-400 shadow-md'
                    : 'bg-white text-amber-900 border-amber-300 hover:bg-amber-50 hover:border-amber-400 shadow-xs'
                }`}
                title="En fazla 4 adet nöbeti 12+12 bölerek 12 saatlik nöbetleri seçilen veya öncelikli personellere dağıtır ve fazla mesaiyi dengeler"
              >
                <Scale className="w-3.5 h-3.5 text-amber-600" />
                Eşit Dağıt — 4× 12+12
              </button>

              {/* Haftasonunu Eşit Dağıt Button */}
              {onBalanceWeekends && (
                <button
                  type="button"
                  onClick={onBalanceWeekends}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-extrabold rounded-xl border transition-all cursor-pointer whitespace-nowrap bg-gradient-to-r from-amber-600 to-orange-600 hover:from-amber-500 hover:to-orange-500 text-white border-orange-700 shadow-sm"
                  title="Kural ihlali olmadan Cumartesi ve Pazar nöbetlerini personellere eşit dağıtır (toplam aylık mesai saatleri korunur)"
                >
                  <CalendarRange className="w-3.5 h-3.5" />
                  Haftasonunu Eşit Dağıt
                </button>
              )}

              {/* Sequential Undo / Redo Buttons */}
              {(onUndoSchedule || onRedoSchedule) && (
                <div className="inline-flex items-center gap-1.5 pl-1">
                  <button
                    type="button"
                    disabled={!canUndoSchedule}
                    onClick={onUndoSchedule}
                    className="inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-extrabold rounded-xl border border-slate-300 bg-white text-slate-800 hover:bg-slate-100 transition-all cursor-pointer whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed shadow-xs"
                    title={
                      canUndoSchedule && lastUndoLabel
                        ? `Geri Al: ${lastUndoLabel} (${undoCount})`
                        : 'Geri alınacak değişiklik yok'
                    }
                  >
                    <Undo2 className="w-3.5 h-3.5 text-indigo-700" />
                    <span>Geri Al{undoCount > 0 ? ` (${undoCount})` : ''}</span>
                  </button>
                  <button
                    type="button"
                    disabled={!canRedoSchedule}
                    onClick={onRedoSchedule}
                    className="inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-extrabold rounded-xl border border-slate-300 bg-white text-slate-800 hover:bg-slate-100 transition-all cursor-pointer whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed shadow-xs"
                    title={
                      canRedoSchedule && lastRedoLabel
                        ? `İleri Al: ${lastRedoLabel} (${redoCount})`
                        : 'İleri alınacak değişiklik yok'
                    }
                  >
                    <Redo2 className="w-3.5 h-3.5 text-indigo-700" />
                    <span>İleri Al{redoCount > 0 ? ` (${redoCount})` : ''}</span>
                  </button>
                </div>
              )}
            </div>
            </div>
          </div>
        )}

        {/* Weekend Balance Feedback Panel */}
        {weekendBalanceFeedback && (
          <div className="mt-4 p-4 rounded-xl border-2 border-amber-300 bg-amber-50/90 text-amber-950 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2.5">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs sm:text-sm font-extrabold">
                  <CalendarRange className="w-4 h-4 text-amber-700 shrink-0" />
                  <span>{weekendBalanceFeedback.statusMessage}</span>
                </div>
                <p className="text-xs text-slate-700 leading-relaxed">
                  {weekendBalanceFeedback.detailedMessage}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs font-mono tabular-nums shrink-0">
                <span className="px-2.5 py-1 rounded-lg bg-white border border-amber-300 font-extrabold text-amber-900">
                  Değişim: {weekendBalanceFeedback.swapsCount}
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-emerald-100 border border-emerald-300 font-extrabold text-emerald-900">
                  Kural İhlali: {weekendBalanceFeedback.strictViolationsCount}
                </span>
              </div>
            </div>
            {weekendBalanceFeedback.personStats.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {weekendBalanceFeedback.personStats.map((ps) => {
                  const changed = ps.beforeDays !== ps.afterDays || ps.beforeHours !== ps.afterHours;
                  return (
                    <span
                      key={ps.personId}
                      className={`px-2 py-1 rounded-lg text-[11px] font-bold border font-mono tabular-nums ${
                        changed
                          ? 'bg-amber-200/80 border-amber-400 text-amber-950'
                          : 'bg-white border-amber-200 text-slate-700'
                      }`}
                    >
                      {ps.name}:{' '}
                      {changed
                        ? `${ps.beforeDays}→${ps.afterDays}g`
                        : `${ps.afterDays}g`}{' '}
                      (Cmt:{ps.saturdayCount}/Paz:{ps.sundayCount})
                    </span>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Overtime Balance Detailed Feedback & Summary Panel */}
        {overtimeBalanceFeedback && (
          <div
            className={`mt-4 p-4 rounded-xl border-2 space-y-3.5 ${
              overtimeBalanceFeedback.rolledBack
                ? 'bg-amber-50 border-amber-300 text-amber-950'
                : 'bg-purple-50/90 border-purple-300 text-purple-950'
            }`}
          >
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs sm:text-sm font-extrabold">
                  <Scale className="w-4 h-4 text-purple-700 shrink-0" />
                  <span>{overtimeBalanceFeedback.statusMessage}</span>
                </div>
                <p className="text-xs text-slate-700 leading-relaxed">
                  {overtimeBalanceFeedback.detailedMessage}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs font-mono tabular-nums shrink-0">
                <span className="px-2.5 py-1 rounded-lg bg-white border border-purple-300 font-extrabold text-purple-900">
                  Kullanılan 12+12 Bölme: {overtimeBalanceFeedback.split12Count} / Maks.{' '}
                  {overtimeBalanceFeedback.maxAllowedSplits}
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-white border border-indigo-200 font-bold text-indigo-900">
                  Tam Vardiya Aktarımı: {overtimeBalanceFeedback.fullTransfersCount}
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-emerald-100 border border-emerald-300 font-extrabold text-emerald-900">
                  Kural İhlali: {overtimeBalanceFeedback.strictViolationsCount}
                </span>
              </div>
            </div>

            {/* 12+12 Split Shift Details */}
            <div className="pt-3 border-t border-purple-200/80">
              <div className="text-xs font-extrabold text-purple-950 mb-2">
                12+12 Bölünen Nöbetler ({overtimeBalanceFeedback.splitDetails.length} Adet):
              </div>
              {overtimeBalanceFeedback.splitDetails.length === 0 ? (
                <div className="text-xs font-semibold text-slate-700 bg-white/80 border border-purple-200 rounded-lg px-3 py-2">
                  Hiçbir nöbet 12+12 olarak bölünmedi (0 bölme kullanıldı; tüm nöbetlerin 24 saatlik bütünlüğü korundu).
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {overtimeBalanceFeedback.splitDetails.map((sd, idx) => (
                    <div
                      key={`${sd.date}-${sd.role}-${idx}`}
                      className="p-2.5 bg-white border border-purple-200 rounded-lg text-xs flex flex-col gap-1 shadow-2xs"
                    >
                      <div className="flex items-center justify-between font-extrabold text-slate-900">
                        <span>
                          { idx + 1 }. Bölme: {sd.dayOfMonth} {monthNameTR} {year} ({getDayOfWeekTR(sd.date, true)})
                        </span>
                        <span className="px-2 py-0.5 rounded bg-purple-100 text-purple-900 font-mono text-[11px]">
                          Görev: {sd.role === 'ES' ? 'E.S.' : sd.role}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-600">
                        Önceki 24s Nöbetçi: <strong className="text-slate-900">{sd.originalPersonName}</strong>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono tabular-nums pt-0.5">
                        <span className="px-2 py-0.5 rounded bg-sky-50 border border-sky-200 text-sky-950 font-bold">
                          09:00–21:00 (12s): {sd.firstHalfPersonName}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-indigo-950 font-bold">
                          21:00–09:00 (12s): {sd.secondHalfPersonName}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Per-Person Summary Grid */}
            <div className="pt-3 border-t border-purple-200/80">
              <div className="text-xs font-extrabold text-purple-950 mb-2">
                Personel Özeti & Fazla Mesai Dağılımı:
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2">
                {liveSummaries.map((s) => (
                  <div
                    key={s.personId}
                    className="px-2.5 py-2 bg-gradient-to-br from-white via-purple-50/40 to-indigo-50/50 border border-purple-200/90 rounded-lg flex flex-col justify-between gap-1.5 shadow-2xs"
                  >
                    <div className="text-[11px] font-extrabold text-slate-900 truncate" title={s.personName}>
                      {s.personName}
                    </div>
                    <div className="flex items-center justify-between gap-1 text-xs font-mono tabular-nums">
                      <span className="px-1.5 py-0.5 rounded bg-purple-100 text-purple-900 border border-purple-300 font-extrabold text-[11px]">
                        {s.dutySummaryCode}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded font-extrabold text-[11px] ${
                          s.overtimeHours > 0
                            ? 'bg-emerald-100 text-emerald-900 border border-emerald-300'
                            : 'bg-slate-100 text-slate-600 border border-slate-200'
                        }`}
                      >
                        +{s.overtimeHours}s FM
                        {typeof s.targetOvertimeHours === 'number'
                          ? ` (Hedef: +${s.targetOvertimeHours}s)`
                          : ''}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Colorful Sub-navigation Tabs */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('SCHEDULE')}
              className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-extrabold rounded-xl border transition-all cursor-pointer whitespace-nowrap ${
                activeTab === 'SCHEDULE'
                  ? 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white border-indigo-700 shadow-md'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-indigo-50'
              }`}
            >
              <TableProperties className="w-4 h-4" />
              Aylık Nöbet Tablosu (Renkli)
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('SUMMARY')}
              className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-extrabold rounded-xl border transition-all cursor-pointer whitespace-nowrap ${
                activeTab === 'SUMMARY'
                  ? 'bg-gradient-to-r from-purple-600 to-violet-600 text-white border-purple-700 shadow-md'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-purple-50'
              }`}
            >
              <Users className="w-4 h-4" />
              Personel Özeti
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('BW_PREVIEW')}
              className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-extrabold rounded-xl border transition-all cursor-pointer whitespace-nowrap ${
                activeTab === 'BW_PREVIEW'
                  ? 'bg-slate-900 text-white border-black shadow-md'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-200'
              }`}
            >
              <Printer className="w-4 h-4" />
              A4 Tek Sayfa PDF Önizleme
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('VALIDATOR')}
              className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-extrabold rounded-xl border transition-all cursor-pointer whitespace-nowrap ${
                activeTab === 'VALIDATOR'
                  ? 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white border-emerald-700 shadow-md'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-emerald-50'
              }`}
            >
              <ShieldCheck className="w-4 h-4" />
              Son Doğrulama Raporu (16/16)
            </button>
          </div>
        </div>

        {/* Interactive Quick Person Highlight Bar */}
        {activeTab === 'SCHEDULE' && (
          <div className="mt-4 pt-4 border-t border-slate-200">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-slate-700 mr-1">
                <UserCheck className="w-4 h-4 text-indigo-600" />
                Personel Nöbetlerini Vurgula:
              </span>
              <button
                type="button"
                onClick={() => setHighlightPersonId('ALL')}
                className={`px-3 py-1.5 text-xs font-bold rounded-lg border transition-all cursor-pointer ${
                  highlightPersonId === 'ALL'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-slate-100 text-slate-700 border-slate-300 hover:bg-slate-200'
                }`}
              >
                Tümünü Göster
              </button>
              {data.personnel.map((p) => {
                const isSelected = highlightPersonId === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() =>
                      setHighlightPersonId((prev) => (prev === p.id ? 'ALL' : p.id))
                    }
                    className={`px-3 py-1.5 text-xs font-bold rounded-lg border transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-indigo-600 text-white border-indigo-700 shadow-sm ring-2 ring-amber-400'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-indigo-50 hover:border-indigo-300'
                    }`}
                  >
                    {p.name}
                  </button>
                );
              })}
            </div>

            {highlightedSummary && (
              <div className="mt-3 p-3 bg-indigo-950 text-white rounded-xl flex flex-wrap items-center justify-between gap-3 text-xs font-mono tabular-nums">
                <div className="font-sans font-extrabold text-amber-300 text-sm">
                  ★ {highlightedSummary.personName} ({formatPersonTitleLabel(highlightedSummary.title)})
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <span className="px-2 py-0.5 rounded bg-sky-500/30 text-sky-200 font-bold">
                    E.S.: {highlightedSummary.esCount}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-emerald-500/30 text-emerald-200 font-bold">
                    YSP: {highlightedSummary.yspCount}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-orange-500/30 text-orange-200 font-bold">
                    SRC: {highlightedSummary.srcCount}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded font-bold ${
                      (highlightedSummary.shift16Count ?? 0) > 0
                        ? 'bg-cyan-500/30 text-cyan-200 border border-cyan-400/50'
                        : 'bg-slate-700/60 text-slate-300'
                    }`}
                    title={`16 Saatlik Nöbet Sayısı: ${highlightedSummary.shift16Count ?? 0}`}
                  >
                    16s: {highlightedSummary.shift16Count ?? 0}
                  </span>
                  <span>
                    Günaşırı Tercihi:{' '}
                    <strong>
                      {highlightedSummary.avoidEveryOtherDay
                        ? 'Günaşırı Çalışmasın'
                        : highlightedSummary.minimizeEveryOtherDay
                        ? 'Minimum Günaşırı'
                        : 'Yok'}
                    </strong>
                  </span>
                  <span>Gerçekleşen Günaşırı: <strong>{highlightedSummary.everyOtherCount}/3</strong></span>
                  <span>
                    Normal Saat:{' '}
                    <strong>
                      {highlightedSummary.normalHours}s
                      {highlightedSummary.leaveDeductedHours
                        ? ` (${requiredHours}s - ${highlightedSummary.leaveDeductedHours}s Y.İzin)`
                        : ''}
                    </strong>
                  </span>
                  <span>Toplam Saat: <strong>{highlightedSummary.totalHours}s</strong></span>
                  <span className="px-2.5 py-0.5 rounded bg-emerald-500/30 border border-emerald-400/50 text-emerald-200 font-extrabold">
                    Fazla Mesai: +{highlightedSummary.overtimeHours}s
                    {typeof highlightedSummary.targetOvertimeHours === 'number'
                      ? ` (Hedef: +${highlightedSummary.targetOvertimeHours}s)`
                      : ''}
                  </span>
                  <span className="px-2.5 py-0.5 rounded bg-purple-500/40 border border-purple-300/50 text-purple-100 font-extrabold">
                    Personel Özeti: {highlightedSummary.dutySummaryCode}
                  </span>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Manual Editing Toolbar, Swap Bar, Cell Editor Modal & Rule Violation Warning */}
        {onManualUpdateAssignments && (
          <div className="mt-4 pt-4 border-t border-slate-200 space-y-3">
            {/* Manual Action Status & Undo Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 bg-indigo-50/70 border border-indigo-200 rounded-xl px-4 py-2.5 text-xs">
              <div className="flex items-center gap-2 text-indigo-950 font-semibold">
                <Edit3 className="w-4 h-4 text-indigo-700 shrink-0" />
                <span>
                  <strong>Manuel Düzenleme:</strong> Tablodaki nöbetlerde{' '}
                  <strong>"Yer Değiştir"</strong> ile iki nöbeti karşılıklı değiştirebilir,{' '}
                  <strong>"Taşı"</strong> ile başka personele/hücreye aktarabilir,{' '}
                  <strong>"Nöbet Ekle"</strong> veya <strong>Sil</strong> butonlarını kullanabilirsiniz.
                  {lastManualActionMsg ? ` (${lastManualActionMsg})` : ''}
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {onUndoSchedule || onRedoSchedule ? (
                  <>
                    <button
                      type="button"
                      disabled={!canUndoSchedule}
                      onClick={onUndoSchedule}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-indigo-300 text-indigo-900 font-extrabold hover:bg-indigo-100 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                      title={lastUndoLabel ? `Geri Al: ${lastUndoLabel}` : 'Geri alınacak değişiklik yok'}
                    >
                      <Undo2 className="w-3.5 h-3.5" />
                      Geri Al{undoCount > 0 ? ` (${undoCount})` : ''}
                    </button>
                    <button
                      type="button"
                      disabled={!canRedoSchedule}
                      onClick={onRedoSchedule}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-indigo-300 text-indigo-900 font-extrabold hover:bg-indigo-100 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                      title={lastRedoLabel ? `İleri Al: ${lastRedoLabel}` : 'İleri alınacak değişiklik yok'}
                    >
                      <Redo2 className="w-3.5 h-3.5" />
                      İleri Al{redoCount > 0 ? ` (${redoCount})` : ''}
                    </button>
                  </>
                ) : (
                  manualHistory.length > 0 && (
                    <button
                      type="button"
                      onClick={handleUndoManualEdit}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-indigo-300 text-indigo-900 font-extrabold hover:bg-indigo-100 transition-colors cursor-pointer shrink-0"
                    >
                      <Undo2 className="w-3.5 h-3.5" />
                      Son Manuel Değişikliği Geri Al
                    </button>
                  )
                )}
              </div>
            </div>

            {/* Active 2-Shift Swap Bar */}
            {(swapSlot1 || swapSlot2) && (
              <div className="p-3.5 rounded-xl bg-amber-50 border-2 border-amber-400 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-slate-900">
                  <ArrowLeftRight className="w-4 h-4 text-amber-700 shrink-0" />
                  <span>Karşılıklı Yer Değiştirme (Swap):</span>
                  <span className="px-2.5 py-1 rounded-lg bg-white border border-amber-300">
                    1. Nöbet:{' '}
                    {swapSlot1
                      ? `${swapSlot1.dayOfMonth} ${monthNameTR} (${swapSlot1.role}) — ${resolvePersonName(
                          swapSlot1.personId
                        )} (${swapSlot1.hours}s)`
                      : 'Tablodan 1. nöbeti seçin'}
                  </span>
                  <span>⇄</span>
                  <span className="px-2.5 py-1 rounded-lg bg-white border border-amber-300">
                    2. Nöbet:{' '}
                    {swapSlot2
                      ? `${swapSlot2.dayOfMonth} ${monthNameTR} (${swapSlot2.role}) — ${resolvePersonName(
                          swapSlot2.personId
                        )} (${swapSlot2.hours}s)`
                      : 'Tablodan 2. nöbeti seçin'}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={!swapSlot1 || !swapSlot2}
                    onClick={handleExecuteSwap}
                    className="px-4 py-2 rounded-xl text-xs font-extrabold text-white bg-gradient-to-r from-amber-600 to-orange-600 hover:from-amber-500 hover:to-orange-500 disabled:opacity-40 shadow-sm cursor-pointer"
                  >
                    Seçilen 2 Nöbetin Yerini Değiştir
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSwapSlot1(null);
                      setSwapSlot2(null);
                    }}
                    className="px-3 py-2 rounded-xl text-xs font-bold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 cursor-pointer"
                  >
                    İptal
                  </button>
                </div>
              </div>
            )}

            {/* Modal: Nöbeti Taşı / Düzenle (Fixed Centered Modal) */}
            {editingShift && (
              <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in duration-150">
                <div className="bg-white rounded-2xl shadow-2xl border-2 border-indigo-400 max-w-lg w-full overflow-hidden p-6 space-y-4">
                  <div className="flex items-center justify-between pb-3 border-b border-slate-200">
                    <div className="flex items-center gap-2">
                      <span className="p-2 rounded-xl bg-indigo-600 text-white shadow-xs">
                        <Edit3 className="w-4 h-4" />
                      </span>
                      <div>
                        <h3 className="text-base font-extrabold text-slate-900">
                          Nöbeti Taşı / Personel Değiştir
                        </h3>
                        <p className="text-xs font-bold text-indigo-800">
                          {editingShift.dayOfMonth} {monthNameTR} {year} · Görev:{' '}
                          {editingShift.role === 'ES' ? 'E.S.' : editingShift.role} · Mevcut:{' '}
                          {resolvePersonName(editingShift.personId)} ({editingShift.hours} Saat)
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setEditingShift(null)}
                      className="p-1.5 rounded-lg bg-slate-100 text-slate-500 hover:bg-slate-200 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="space-y-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        İşlem Türü
                      </label>
                      <select
                        value={editMoveMode}
                        onChange={(e) =>
                          setEditMoveMode(e.target.value as 'CHANGE_PERSON' | 'MOVE_TO_CELL')
                        }
                        className="w-full px-3.5 py-2.5 text-sm font-bold bg-white border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      >
                        <option value="CHANGE_PERSON">Başka Personele Devret (Aynı Gün/Görev)</option>
                        <option value="MOVE_TO_CELL">Başka Güne / Hücreye Taşı</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Atanacak Personel
                      </label>
                      <select
                        value={editTargetPersonId}
                        onChange={(e) => setEditTargetPersonId(e.target.value)}
                        className="w-full px-3.5 py-2.5 text-sm font-bold bg-white border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      >
                        {data.personnel.map((p) => {
                          const isAttEs =
                            (editMoveMode === 'CHANGE_PERSON'
                              ? editingShift.role === 'ES'
                              : editTargetRole === 'ES') && !canTitleBeES(p.title);
                          return (
                            <option key={p.id} value={p.id} disabled={isAttEs}>
                              {p.name} ({formatPersonTitleLabel(p.title)} · {p.primaryPool === 'ES_YSP' ? 'E.S./YSP' : 'SRC'}) {isAttEs ? '— [Standart ATT E.S. Olamaz]' : ''}
                            </option>
                          );
                        })}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Nöbet Süresi & Saat Dilimi
                      </label>
                      <select
                        value={editShiftSlot}
                        onChange={(e) =>
                          setEditShiftSlot(
                            e.target.value as '24' | '12_DAY' | '12_NIGHT' | '8_DAY' | '16_NIGHT'
                          )
                        }
                        className="w-full px-3.5 py-2.5 text-sm font-bold bg-white border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      >
                        <option value="24">24 Saat Tam Nöbet (09:00–09:00)</option>
                        <option value="12_DAY">12 Saat Gündüz (09:00–21:00)</option>
                        <option value="12_NIGHT">12 Saat Gece (21:00–09:00)</option>
                        <option value="8_DAY">8 Saat (09:00–17:00)</option>
                        <option value="16_NIGHT">16 Saat (17:00–09:00)</option>
                      </select>
                    </div>

                    {editMoveMode === 'MOVE_TO_CELL' && (
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">
                            Hedef Tarih (Gün)
                          </label>
                          <select
                            value={editTargetDate}
                            onChange={(e) => setEditTargetDate(e.target.value)}
                            className="w-full px-3 py-2 text-xs font-bold bg-white border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          >
                            {result.assignments.map((d) => (
                              <option key={d.date} value={d.date}>
                                {d.dayOfMonth} {monthNameTR} ({getDayOfWeekTR(d.date, true)})
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">
                            Hedef Görev Hücresi
                          </label>
                          <select
                            value={editTargetRole}
                            onChange={(e) => setEditTargetRole(e.target.value as RoleType)}
                            className="w-full px-3 py-2 text-xs font-bold bg-white border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          >
                            <option value="ES">E.S. (Ekip Sorumlusu)</option>
                            <option value="YSP">YSP (Yardımcı Sağlık Personeli)</option>
                            <option value="SRC">SRC (Sürücü)</option>
                          </select>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-200">
                    <button
                      type="button"
                      onClick={() => setEditingShift(null)}
                      className="px-4 py-2.5 rounded-xl text-xs font-bold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 transition-colors cursor-pointer"
                    >
                      Vazgeç
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveEditShift}
                      className="px-5 py-2.5 rounded-xl text-xs font-extrabold text-white bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-500 hover:to-blue-500 shadow-md transition-all cursor-pointer"
                    >
                      Değişikliği Kaydet
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Modal: Yeni Nöbet Ekle (Fixed Centered Modal) */}
            {addingCell && (
              <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in duration-150">
                <div className="bg-white rounded-2xl shadow-2xl border-2 border-emerald-400 max-w-lg w-full overflow-hidden p-6 space-y-4">
                  <div className="flex items-center justify-between pb-3 border-b border-slate-200">
                    <div className="flex items-center gap-2">
                      <span className="p-2 rounded-xl bg-emerald-600 text-white shadow-xs">
                        <Plus className="w-4 h-4" />
                      </span>
                      <div>
                        <h3 className="text-base font-extrabold text-slate-900">
                          Yeni Nöbet Ekle
                        </h3>
                        <p className="text-xs font-bold text-emerald-800">
                          {addingCell.dayOfMonth} {monthNameTR} {year} · Görev:{' '}
                          {addingCell.role === 'ES'
                            ? 'E.S. (Ekip Sorumlusu)'
                            : addingCell.role === 'YSP'
                            ? 'YSP (Yardımcı Sağlık Personeli)'
                            : 'SRC (Sürücü)'}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setAddingCell(null)}
                      className="p-1.5 rounded-lg bg-slate-100 text-slate-500 hover:bg-slate-200 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="space-y-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Atanacak Personel
                      </label>
                      <select
                        value={addPersonId}
                        onChange={(e) => setAddPersonId(e.target.value)}
                        className="w-full px-3.5 py-2.5 text-sm font-bold bg-white border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      >
                        {data.personnel.map((p) => {
                          const isAttEs = addingCell.role === 'ES' && !canTitleBeES(p.title);
                          return (
                            <option key={p.id} value={p.id} disabled={isAttEs}>
                              {p.name} ({formatPersonTitleLabel(p.title)} · {p.primaryPool === 'ES_YSP' ? 'E.S./YSP' : 'SRC'}) {isAttEs ? '— [Standart ATT E.S. Olamaz]' : ''}
                            </option>
                          );
                        })}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Nöbet Süresi & Saat Dilimi
                      </label>
                      <select
                        value={addShiftSlot}
                        onChange={(e) =>
                          setAddShiftSlot(
                            e.target.value as '24' | '12_DAY' | '12_NIGHT' | '8_DAY' | '16_NIGHT'
                          )
                        }
                        className="w-full px-3.5 py-2.5 text-sm font-bold bg-white border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      >
                        <option value="24">24 Saat Tam Nöbet (09:00–09:00)</option>
                        <option value="12_DAY">12 Saat Gündüz (09:00–21:00)</option>
                        <option value="12_NIGHT">12 Saat Gece (21:00–09:00)</option>
                        <option value="8_DAY">8 Saat (09:00–17:00)</option>
                        <option value="16_NIGHT">16 Saat (17:00–09:00)</option>
                      </select>
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-200">
                    <button
                      type="button"
                      onClick={() => setAddingCell(null)}
                      className="px-4 py-2.5 rounded-xl text-xs font-bold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 transition-colors cursor-pointer"
                    >
                      Vazgeç
                    </button>
                    <button
                      type="button"
                      onClick={handleConfirmAddShift}
                      className="px-5 py-2.5 rounded-xl text-xs font-extrabold text-white bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 shadow-md transition-all cursor-pointer"
                    >
                      Nöbeti Ekle & Kaydet
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Modal: Bölmeden Eşit Dağıtılacak Personelleri Seç (Fixed Centered Modal) */}
            {isNonSplitNamesModalOpen && (
              <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in duration-150">
                <div className="bg-white rounded-2xl shadow-2xl border-2 border-indigo-400 max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden">
                  {/* Modal Header */}
                  <div className="p-5 border-b border-slate-200 bg-gradient-to-r from-indigo-50 via-slate-50 to-white flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <span className="p-2.5 rounded-xl bg-indigo-600 text-white font-extrabold shadow-sm">
                        <Users className="w-5 h-5" />
                      </span>
                      <div>
                        <h3 className="text-base font-extrabold text-slate-900">
                          Bölmeden Eşit Dağıtılacak Personelleri Seç
                        </h3>
                        <p className="text-xs text-slate-600 mt-0.5">
                          24 saatlik nöbetler bölünmeden, fazla mesai öncelikle burada seçtiğiniz personellere aktarılarak dengelenir.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setIsNonSplitNamesModalOpen(false)}
                      className="p-1.5 rounded-lg bg-slate-100 text-slate-500 hover:bg-slate-200 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Quick Filters Bar */}
                  <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={selectAllNonSplitPersons}
                        className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
                      >
                        Tümünü Seç
                      </button>
                      <button
                        type="button"
                        onClick={clearAllNonSplitPersons}
                        className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
                      >
                        Seçimi Sıfırla
                      </button>
                      <button
                        type="button"
                        onClick={selectOvertimePriorityNonSplitPersons}
                        className="px-2.5 py-1.5 rounded-lg bg-amber-100 border border-amber-300 font-bold text-amber-900 hover:bg-amber-200 cursor-pointer flex items-center gap-1"
                      >
                        <Star className="w-3.5 h-3.5 text-amber-600 fill-amber-500" />
                        Ekstra FM Önceliği Olanlar
                      </button>
                      <button
                        type="button"
                        onClick={selectWantsOvertimeNonSplitPersons}
                        className="px-2.5 py-1.5 rounded-lg bg-indigo-100 border border-indigo-300 font-bold text-indigo-900 hover:bg-indigo-200 cursor-pointer"
                      >
                        Fazla Mesai İsteyenler
                      </button>
                    </div>

                    <div className="font-extrabold text-slate-800 text-xs">
                      {selectedNonSplitPersonIds.length === 0 ? (
                        <span className="text-slate-500">Seçim yok (Varsayılan öncelik uygulanır)</span>
                      ) : (
                        <span className="text-indigo-900 bg-indigo-100 px-2 py-0.5 rounded-md border border-indigo-300">
                          {selectedNonSplitPersonIds.length} / {data.personnel.length} Kişi Seçili
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Body Personnel List */}
                  <div className="p-5 overflow-y-auto space-y-4 max-h-[50vh]">
                    {/* ES & YSP Pool */}
                    <div>
                      <div className="text-xs font-extrabold text-indigo-950 uppercase tracking-wide mb-2 flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-indigo-600" />
                        E.S. ve YSP Havuzu (AABT & ATT Personelleri)
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {data.personnel
                          .filter((p) => p.primaryPool === 'ES_YSP')
                          .map((p) => {
                            const isSelected = selectedNonSplitPersonIds.includes(p.id);
                            const summary = result.summaries.find((s) => s.personId === p.id);
                            return (
                              <label
                                key={p.id}
                                className={`flex items-start gap-2.5 p-3 rounded-xl border-2 cursor-pointer transition-all ${
                                  isSelected
                                    ? 'bg-indigo-50/90 border-indigo-500 shadow-xs ring-1 ring-indigo-300'
                                    : 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50/50'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={isSelected}
                                  onChange={() => toggleNonSplitPerson(p.id)}
                                  className="mt-0.5 w-4 h-4 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500"
                                />
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="font-extrabold text-xs text-slate-900 truncate">
                                      {p.name}
                                    </span>
                                    <span
                                      className={`px-1.5 py-0.2 rounded text-[10px] font-bold ${
                                        p.title === 'AABT'
                                          ? 'bg-blue-100 text-blue-800'
                                          : p.title === 'ATT_4_MODUL'
                                          ? 'bg-violet-100 text-violet-800'
                                          : 'bg-emerald-100 text-emerald-800'
                                      }`}
                                    >
                                      {formatPersonTitleLabel(p.title)}
                                    </span>
                                    {p.overtimePriority && (
                                      <span className="px-1.5 py-0.2 rounded bg-amber-100 text-amber-900 text-[10px] font-black flex items-center gap-0.5 border border-amber-300">
                                        <Star className="w-2.5 h-2.5 text-amber-600 fill-amber-500" />
                                        Ekstra FM
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[11px] text-slate-500 mt-1 flex items-center gap-2">
                                    <span>Toplam: {summary?.totalHours || 0}s</span>
                                    <span>·</span>
                                    <span
                                      className={
                                        summary && summary.overtimeHours > 0
                                          ? 'font-bold text-indigo-700'
                                          : ''
                                      }
                                    >
                                      FM: +{summary?.overtimeHours || 0}s
                                    </span>
                                  </div>
                                </div>
                              </label>
                            );
                          })}
                      </div>
                    </div>

                    {/* SRC Pool */}
                    <div>
                      <div className="text-xs font-extrabold text-amber-950 uppercase tracking-wide mb-2 flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-amber-600" />
                        SRC (Sürücü) Havuzu
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {data.personnel
                          .filter((p) => p.primaryPool === 'SRC')
                          .map((p) => {
                            const isSelected = selectedNonSplitPersonIds.includes(p.id);
                            const summary = result.summaries.find((s) => s.personId === p.id);
                            return (
                              <label
                                key={p.id}
                                className={`flex items-start gap-2.5 p-3 rounded-xl border-2 cursor-pointer transition-all ${
                                  isSelected
                                    ? 'bg-indigo-50/90 border-indigo-500 shadow-xs ring-1 ring-indigo-300'
                                    : 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50/50'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={isSelected}
                                  onChange={() => toggleNonSplitPerson(p.id)}
                                  className="mt-0.5 w-4 h-4 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500"
                                />
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="font-extrabold text-xs text-slate-900 truncate">
                                      {p.name}
                                    </span>
                                    <span className="px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">
                                      SRC
                                    </span>
                                    {p.overtimePriority && (
                                      <span className="px-1.5 py-0.2 rounded bg-amber-100 text-amber-900 text-[10px] font-black flex items-center gap-0.5 border border-amber-300">
                                        <Star className="w-2.5 h-2.5 text-amber-600 fill-amber-500" />
                                        Ekstra FM
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[11px] text-slate-500 mt-1 flex items-center gap-2">
                                    <span>Toplam: {summary?.totalHours || 0}s</span>
                                    <span>·</span>
                                    <span
                                      className={
                                        summary && summary.overtimeHours > 0
                                          ? 'font-bold text-indigo-700'
                                          : ''
                                      }
                                    >
                                      FM: +{summary?.overtimeHours || 0}s
                                    </span>
                                  </div>
                                </div>
                              </label>
                            );
                          })}
                      </div>
                    </div>
                  </div>

                  {/* Modal Footer */}
                  <div className="p-4 border-t border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div className="text-xs text-slate-600">
                      {selectedNonSplitPersonIds.length > 0 ? (
                        <span className="font-bold text-indigo-900">
                          {selectedNonSplitPersonIds.length} personel seçili. Fazla mesai 24 saatlik nöbetler halinde bu kişilere aktarılacak.
                        </span>
                      ) : (
                        <span>Hiçbir personel seçilmedi. Standart dengeleme sırası uygulanır.</span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setIsNonSplitNamesModalOpen(false)}
                        className="px-4 py-2.5 rounded-xl text-xs font-bold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 cursor-pointer"
                      >
                        Kapat
                      </button>

                      {onBalanceOvertime && (
                        <button
                          type="button"
                          onClick={() => {
                            onBalanceOvertime(0, selectedNonSplitPersonIds);
                            setIsNonSplitNamesModalOpen(false);
                          }}
                          className="px-4 py-2.5 rounded-xl text-xs font-extrabold text-white bg-gradient-to-r from-slate-800 to-indigo-950 hover:from-slate-700 hover:to-indigo-900 shadow-md transition-all cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
                          title="Seçilen personellere göre nöbetleri bölmeden eşit dağıt"
                        >
                          <Scale className="w-3.5 h-3.5 text-indigo-300" />
                          <span>Bölmeden Eşit Dağıt</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => setIsNonSplitNamesModalOpen(false)}
                        className="px-4 py-2.5 rounded-xl text-xs font-extrabold text-white bg-indigo-600 hover:bg-indigo-500 shadow-md transition-all cursor-pointer"
                      >
                        Seçimi Kaydet
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Modal: 12-12 Çalışacak Personelleri Seç (Fixed Centered Modal) */}
            {isSplitNamesModalOpen && (
              <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in duration-150">
                <div className="bg-white rounded-2xl shadow-2xl border-2 border-amber-400 max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden">
                  {/* Modal Header */}
                  <div className="p-5 border-b border-slate-200 bg-gradient-to-r from-amber-50 via-orange-50 to-white flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <span className="p-2.5 rounded-xl bg-amber-500 text-slate-950 font-extrabold shadow-sm">
                        <Users className="w-5 h-5" />
                      </span>
                      <div>
                        <h3 className="text-base font-extrabold text-slate-900">
                          12-12 Çalışacak Personelleri Seç
                        </h3>
                        <p className="text-xs text-slate-600 mt-0.5">
                          12 saatlik nöbetler (09:00–21:00 / 21:00–09:00) öncelikle burada seçtiğiniz personellere atanır.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setIsSplitNamesModalOpen(false)}
                      className="p-1.5 rounded-lg bg-slate-100 text-slate-500 hover:bg-slate-200 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Quick Filters Bar */}
                  <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={selectAllSplitPersons}
                        className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
                      >
                        Tümünü Seç
                      </button>
                      <button
                        type="button"
                        onClick={clearAllSplitPersons}
                        className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
                      >
                        Seçimi Sıfırla
                      </button>
                      <button
                        type="button"
                        onClick={selectOvertimePriorityPersons}
                        className="px-2.5 py-1.5 rounded-lg bg-amber-100 border border-amber-300 font-bold text-amber-900 hover:bg-amber-200 cursor-pointer flex items-center gap-1"
                      >
                        <Star className="w-3.5 h-3.5 text-amber-600 fill-amber-500" />
                        Ekstra FM Önceliği Olanlar
                      </button>
                      <button
                        type="button"
                        onClick={selectWantsOvertimeSplitPersons}
                        className="px-2.5 py-1.5 rounded-lg bg-indigo-100 border border-indigo-300 font-bold text-indigo-900 hover:bg-indigo-200 cursor-pointer"
                      >
                        Fazla Mesai İsteyenler
                      </button>
                    </div>

                    <div className="font-extrabold text-slate-800 text-xs">
                      {selected12SplitPersonIds.length === 0 ? (
                        <span className="text-slate-500">Seçim yok (Varsayılan öncelik uygulanır)</span>
                      ) : (
                        <span className="text-amber-900 bg-amber-100 px-2 py-0.5 rounded-md border border-amber-300">
                          {selected12SplitPersonIds.length} / {data.personnel.length} Kişi Seçili
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Body Personnel List */}
                  <div className="p-5 overflow-y-auto space-y-4 max-h-[50vh]">
                    {/* ES & YSP Pool */}
                    <div>
                      <div className="text-xs font-extrabold text-indigo-950 uppercase tracking-wide mb-2 flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-indigo-600" />
                        E.S. ve YSP Havuzu (AABT & ATT Personelleri)
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {data.personnel
                          .filter((p) => p.primaryPool === 'ES_YSP')
                          .map((p) => {
                            const isSelected = selected12SplitPersonIds.includes(p.id);
                            const summary = result.summaries.find((s) => s.personId === p.id);
                            return (
                              <label
                                key={p.id}
                                className={`flex items-start gap-2.5 p-3 rounded-xl border-2 cursor-pointer transition-all ${
                                  isSelected
                                    ? 'bg-amber-50/90 border-amber-400 shadow-xs'
                                    : 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50/50'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={isSelected}
                                  onChange={() => toggleSplitPerson(p.id)}
                                  className="mt-0.5 w-4 h-4 text-amber-600 rounded border-slate-300 focus:ring-amber-500"
                                />
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="font-extrabold text-xs text-slate-900 truncate">
                                      {p.name}
                                    </span>
                                    <span
                                      className={`px-1.5 py-0.2 rounded text-[10px] font-bold ${
                                        p.title === 'AABT'
                                          ? 'bg-blue-100 text-blue-800'
                                          : p.title === 'ATT_4_MODUL'
                                          ? 'bg-violet-100 text-violet-800'
                                          : 'bg-emerald-100 text-emerald-800'
                                      }`}
                                    >
                                      {formatPersonTitleLabel(p.title)}
                                    </span>
                                    {p.overtimePriority && (
                                      <span className="px-1.5 py-0.2 rounded bg-amber-100 text-amber-900 text-[10px] font-black flex items-center gap-0.5 border border-amber-300">
                                        <Star className="w-2.5 h-2.5 text-amber-600 fill-amber-500" />
                                        Ekstra FM
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[11px] text-slate-500 mt-1 flex items-center gap-2">
                                    <span>Toplam: {summary?.totalHours || 0}s</span>
                                    <span>·</span>
                                    <span
                                      className={
                                        summary && summary.overtimeHours > 0
                                          ? 'font-bold text-purple-700'
                                          : ''
                                      }
                                    >
                                      FM: +{summary?.overtimeHours || 0}s
                                    </span>
                                    {summary && summary.overtime12Count > 0 && (
                                      <span className="px-1.5 py-0.2 rounded bg-sky-100 text-sky-800 text-[10px] font-bold">
                                        {summary.overtime12Count}× 12s var
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </label>
                            );
                          })}
                      </div>
                    </div>

                    {/* SRC Pool */}
                    <div>
                      <div className="text-xs font-extrabold text-amber-950 uppercase tracking-wide mb-2 flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-amber-600" />
                        SRC (Sürücü) Havuzu
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {data.personnel
                          .filter((p) => p.primaryPool === 'SRC')
                          .map((p) => {
                            const isSelected = selected12SplitPersonIds.includes(p.id);
                            const summary = result.summaries.find((s) => s.personId === p.id);
                            return (
                              <label
                                key={p.id}
                                className={`flex items-start gap-2.5 p-3 rounded-xl border-2 cursor-pointer transition-all ${
                                  isSelected
                                    ? 'bg-amber-50/90 border-amber-400 shadow-xs'
                                    : 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50/50'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={isSelected}
                                  onChange={() => toggleSplitPerson(p.id)}
                                  className="mt-0.5 w-4 h-4 text-amber-600 rounded border-slate-300 focus:ring-amber-500"
                                />
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="font-extrabold text-xs text-slate-900 truncate">
                                      {p.name}
                                    </span>
                                    <span className="px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">
                                      SRC
                                    </span>
                                    {p.overtimePriority && (
                                      <span className="px-1.5 py-0.2 rounded bg-amber-100 text-amber-900 text-[10px] font-black flex items-center gap-0.5 border border-amber-300">
                                        <Star className="w-2.5 h-2.5 text-amber-600 fill-amber-500" />
                                        Ekstra FM
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[11px] text-slate-500 mt-1 flex items-center gap-2">
                                    <span>Toplam: {summary?.totalHours || 0}s</span>
                                    <span>·</span>
                                    <span
                                      className={
                                        summary && summary.overtimeHours > 0
                                          ? 'font-bold text-purple-700'
                                          : ''
                                      }
                                    >
                                      FM: +{summary?.overtimeHours || 0}s
                                    </span>
                                    {summary && summary.overtime12Count > 0 && (
                                      <span className="px-1.5 py-0.2 rounded bg-sky-100 text-sky-800 text-[10px] font-bold">
                                        {summary.overtime12Count}× 12s var
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </label>
                            );
                          })}
                      </div>
                    </div>
                  </div>

                  {/* Modal Footer */}
                  <div className="p-4 border-t border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div className="text-xs text-slate-600">
                      {selected12SplitPersonIds.length > 0 ? (
                        <span className="font-bold text-amber-900">
                          {selected12SplitPersonIds.length} personel seçili. Dağıt butonuna basıldığında 12 saatler bu kişilere dağıtılacak.
                        </span>
                      ) : (
                        <span>Hiçbir personel seçilmedi. Standart öncelik sırası geçerli olacaktır.</span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setIsSplitNamesModalOpen(false)}
                        className="px-4 py-2.5 rounded-xl text-xs font-bold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 cursor-pointer"
                      >
                        Kapat
                      </button>

                      {onBalanceOvertime && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              onBalanceOvertime(0, selected12SplitPersonIds);
                              setIsSplitNamesModalOpen(false);
                            }}
                            className="px-3.5 py-2.5 rounded-xl text-xs font-extrabold text-white bg-gradient-to-r from-slate-800 to-indigo-950 hover:from-slate-700 hover:to-indigo-900 shadow-sm transition-all cursor-pointer whitespace-nowrap"
                            title="Nöbetleri bölmeden bu personellere göre eşit dağıt"
                          >
                            Bölmeden Dağıt
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onBalanceOvertime(1, selected12SplitPersonIds);
                              setIsSplitNamesModalOpen(false);
                            }}
                            className="px-3.5 py-2.5 rounded-xl text-xs font-extrabold text-white bg-purple-600 hover:bg-purple-700 shadow-sm transition-all cursor-pointer whitespace-nowrap"
                            title="1 nöbeti 12+12 böl ve seçili isimlere dağıt"
                          >
                            1× 12+12 Dağıt
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onBalanceOvertime(2, selected12SplitPersonIds);
                              setIsSplitNamesModalOpen(false);
                            }}
                            className="px-3.5 py-2.5 rounded-xl text-xs font-extrabold text-white bg-fuchsia-600 hover:bg-fuchsia-700 shadow-sm transition-all cursor-pointer whitespace-nowrap"
                            title="2 nöbeti 12+12 böl ve seçili isimlere dağıt"
                          >
                            2× 12+12 Dağıt
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onBalanceOvertime(3, selected12SplitPersonIds);
                              setIsSplitNamesModalOpen(false);
                            }}
                            className="px-3.5 py-2.5 rounded-xl text-xs font-extrabold text-white bg-gradient-to-r from-rose-600 to-pink-700 hover:from-rose-500 hover:to-pink-600 shadow-md transition-all cursor-pointer whitespace-nowrap"
                            title="3 nöbeti 12+12 böl ve seçili isimlere dağıt"
                          >
                            3× 12+12 Dağıt
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onBalanceOvertime(4, selected12SplitPersonIds);
                              setIsSplitNamesModalOpen(false);
                            }}
                            className="px-3.5 py-2.5 rounded-xl text-xs font-extrabold text-white bg-gradient-to-r from-amber-600 to-orange-700 hover:from-amber-500 hover:to-orange-600 shadow-md transition-all cursor-pointer whitespace-nowrap"
                            title="4 nöbeti 12+12 böl ve seçili isimlere dağıt"
                          >
                            4× 12+12 Dağıt
                          </button>
                        </>
                      )}

                      <button
                        type="button"
                        onClick={() => setIsSplitNamesModalOpen(false)}
                        className="px-4 py-2.5 rounded-xl text-xs font-extrabold text-slate-950 bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-300 hover:to-amber-400 shadow-md transition-all cursor-pointer"
                      >
                        Seçimi Kaydet
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Rule Violation Warning Banner (Non-blocking — keeps manual edits active) */}
            {result.validationIssues.length > 0 && (
              <div className="p-4 rounded-xl bg-rose-50 border-2 border-rose-400 text-rose-950 space-y-2">
                <div className="flex items-center gap-2 text-sm font-extrabold text-rose-900">
                  <AlertTriangle className="w-5 h-5 text-rose-700 shrink-0" />
                  <span>Bu değişiklik nöbet kuralını ihlal ediyor.</span>
                </div>
                <p className="text-xs text-rose-800">
                  Yaptığınız manuel düzenleme korunmuştur ve Excel/PDF çıktısına aynen yansıtılacaktır. İhlal edilen nöbet kuralları aşağıda listelenmiştir:
                </p>
                <ul className="list-disc list-inside text-xs font-semibold text-rose-900 space-y-1 max-h-40 overflow-y-auto bg-white/80 p-2.5 rounded-lg border border-rose-200">
                  {result.validationIssues.map((iss, idx) => (
                    <li key={idx}>{iss.message}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </section>

      {/* TAB 1: Monthly Schedule Table (Section 35) */}
      {activeTab === 'SCHEDULE' && (
        <section className="bg-white border-2 border-slate-200 rounded-2xl overflow-hidden shadow-sm">
          <div className="px-6 py-4 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div className="text-sm font-extrabold tracking-wide">
              {monthYearUpper} — GÜNLÜK EKİP LİSTESİ (TARİH | E.S. | YSP | SRC)
            </div>
            <div className="text-xs font-mono tabular-nums text-indigo-200">
              Herhangi bir personelin üzerine tıklayarak ay içindeki tüm nöbetlerini vurgulayabilirsiniz
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="text-xs font-extrabold uppercase tracking-wider text-white">
                  <th className="py-3.5 px-4 bg-slate-800 w-48 border-r border-slate-700">
                    TARİH & GÜN
                  </th>
                  <th className="py-3.5 px-4 bg-gradient-to-r from-sky-700 to-blue-800 border-r border-blue-900">
                    E.S. (EKİP SORUMLUSU — AABT / ATT 4 MODÜL)
                  </th>
                  <th className="py-3.5 px-4 bg-gradient-to-r from-emerald-700 to-teal-800 border-r border-teal-900">
                    YSP (YARDIMCI SAĞLIK PERSONELİ)
                  </th>
                  <th className="py-3.5 px-4 bg-gradient-to-r from-orange-600 to-amber-700">
                    SRC (SÜRÜCÜ)
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {result.assignments.map((day) => {
                  const dayLong = getDayOfWeekTR(day.date, true);
                  const isWeekend = dayLong === 'Cumartesi' || dayLong === 'Pazar';
                  return (
                    <tr
                      key={day.date}
                      className={`transition-colors ${
                        isWeekend ? 'bg-amber-50/40' : 'bg-white'
                      } hover:bg-slate-50`}
                    >
                      <td className="py-3 px-4 border-r border-slate-200 align-middle">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-mono tabular-nums font-extrabold text-slate-900">
                            {day.dayOfMonth} {monthNameTR} {year}
                          </span>
                          {isWeekend && (
                            <span className="px-1.5 py-0.5 text-[10px] font-extrabold uppercase rounded bg-amber-200 text-amber-950">
                              H.Sonu
                            </span>
                          )}
                        </div>
                        <div
                          className={`text-xs font-bold mt-0.5 ${
                            isWeekend ? 'text-amber-800' : 'text-slate-500'
                          }`}
                        >
                          {dayLong}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 border-r border-slate-200 bg-sky-50/25 align-middle">
                        {renderRoleCell(day.es, 'ES', day.date, day.dayOfMonth)}
                      </td>
                      <td className="py-2.5 px-3 border-r border-slate-200 bg-emerald-50/25 align-middle">
                        {renderRoleCell(day.ysp, 'YSP', day.date, day.dayOfMonth)}
                      </td>
                      <td className="py-2.5 px-3 bg-orange-50/25 align-middle">
                        {renderRoleCell(day.src, 'SRC', day.date, day.dayOfMonth)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* TAB 2 (and also shown below Schedule): Personnel Summary Table (Section 16 & 36) */}
      {(activeTab === 'SUMMARY' || activeTab === 'SCHEDULE') && (
        <section className="bg-white border-2 border-purple-300 rounded-2xl overflow-hidden shadow-md">
          <div className="px-6 py-4 bg-gradient-to-r from-fuchsia-900 via-purple-900 to-indigo-950 text-white flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <h3 className="text-sm font-extrabold tracking-wide uppercase flex items-center gap-2">
                <Users className="w-4 h-4 text-amber-300" />
                <span>PERSONEL AYLIK ÇALIŞMA VE NÖBET ÖZET TABLOSU</span>
              </h3>
              <p className="text-xs text-purple-200 mt-0.5 font-mono tabular-nums">
                Aylık Hedef Çalışma Süresi: {requiredHours} saat ={' '}
                {formatRequiredHoursBreakdown(requiredHours)}
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse font-mono tabular-nums">
              <thead>
                <tr className="bg-gradient-to-r from-slate-100 via-indigo-50/80 to-purple-50/80 border-b-2 border-purple-200 text-[11px] font-extrabold text-slate-800 font-sans uppercase whitespace-nowrap">
                  <th className="py-3 px-3.5 text-indigo-950 whitespace-nowrap">Personel</th>
                  <th className="py-3 px-2 text-center text-purple-950 whitespace-nowrap">Unvan</th>
                  <th className="py-3 px-1.5 text-center text-sky-800 whitespace-nowrap">E.S.</th>
                  <th className="py-3 px-1.5 text-center text-emerald-800 whitespace-nowrap">YSP</th>
                  <th className="py-3 px-1.5 text-center text-orange-800 whitespace-nowrap">SRC</th>
                  <th
                    className="py-3 px-2 text-center text-indigo-900 whitespace-nowrap"
                    title="Toplam Nöbet / 24s / 16s / 12s Gündüz / 12s Gece Vardiya Sayıları"
                  >
                    Vardiya (Top / 24s / 16s / 12G / 12N)
                  </th>
                  <th className="py-3 px-2 text-center text-amber-900 whitespace-nowrap">
                    Günaşırı Tercihi
                  </th>
                  <th className="py-3 px-2 text-center text-teal-900 whitespace-nowrap">
                    Günaşırı
                  </th>
                  <th className="py-3 px-2 text-center text-rose-900 whitespace-nowrap">
                    İhlal
                  </th>
                  <th className="py-3 px-2 text-right text-slate-800 whitespace-nowrap">
                    Normal Saat
                  </th>
                  <th className="py-3 px-2 text-right text-emerald-900 whitespace-nowrap">
                    Fazla Mesai
                  </th>
                  <th className="py-3 px-2 text-right text-blue-900 whitespace-nowrap">
                    Toplam Saat
                  </th>
                  <th className="py-3 px-3.5 text-right text-purple-900 whitespace-nowrap">
                    Personel Özeti
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-purple-100 text-xs">
                {liveSummaries.map((s, idx) => (
                  <tr
                    key={s.personId}
                    className={`transition-colors whitespace-nowrap ${
                      idx % 2 === 0 ? 'bg-white' : 'bg-indigo-50/25'
                    } hover:bg-purple-50/60`}
                  >
                    <td className="py-2.5 px-3.5 font-sans font-bold text-slate-900 whitespace-nowrap">
                      <div className="flex items-center gap-1.5 whitespace-nowrap">
                        <span
                          className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                            s.primaryPool === 'SRC'
                              ? 'bg-gradient-to-br from-orange-500 to-amber-600'
                              : 'bg-gradient-to-br from-indigo-500 to-blue-600'
                          }`}
                        />
                        <span className="font-extrabold text-slate-900 whitespace-nowrap">
                          {s.personName}
                        </span>
                        {s.overtimePriority && (
                          <span className="inline-flex items-center px-2 py-0.5 text-[10px] font-extrabold rounded-md bg-gradient-to-r from-amber-100 to-yellow-100 text-amber-900 border border-amber-300 whitespace-nowrap shrink-0">
                            ★ Ekstra FM Öncelikli
                          </span>
                        )}
                        {typeof s.targetOvertimeHours === 'number' && (
                          <span className="inline-flex items-center px-2 py-0.5 text-[10px] font-extrabold rounded-md bg-emerald-100 text-emerald-950 border border-emerald-300 whitespace-nowrap shrink-0">
                            Hedef FM: +{s.targetOvertimeHours}s
                          </span>
                        )}
                        {!s.wantsOvertime && (
                          <span className="inline-flex items-center px-2 py-0.5 text-[10px] font-bold rounded-md bg-rose-100 text-rose-900 border border-rose-300 whitespace-nowrap shrink-0">
                            FM İstemiyor
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-2.5 px-2 text-center font-sans whitespace-nowrap">
                      <span
                        className={`inline-flex items-center justify-center px-2.5 py-0.5 text-[11px] font-extrabold rounded-lg shadow-2xs whitespace-nowrap ${
                          s.title === 'AABT'
                            ? 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white'
                            : s.title === 'ATT_4_MODUL'
                            ? 'bg-gradient-to-r from-violet-600 to-purple-600 text-white'
                            : 'bg-gradient-to-r from-teal-600 to-emerald-600 text-white'
                        }`}
                      >
                        {formatPersonTitleLabel(s.title)}
                      </span>
                    </td>
                    <td className="py-2.5 px-1.5 text-center whitespace-nowrap">
                      <span
                        className={`inline-flex items-center justify-center min-w-[2rem] px-2 py-0.5 rounded-lg font-extrabold text-xs whitespace-nowrap ${
                          s.esCount > 0
                            ? 'bg-sky-100 text-sky-900 border border-sky-300'
                            : 'bg-slate-100 text-slate-400'
                        }`}
                      >
                        {s.esCount}
                      </span>
                    </td>
                    <td className="py-2.5 px-1.5 text-center whitespace-nowrap">
                      <span
                        className={`inline-flex items-center justify-center min-w-[2rem] px-2 py-0.5 rounded-lg font-extrabold text-xs whitespace-nowrap ${
                          s.yspCount > 0
                            ? 'bg-emerald-100 text-emerald-900 border border-emerald-300'
                            : 'bg-slate-100 text-slate-400'
                        }`}
                      >
                        {s.yspCount}
                      </span>
                    </td>
                    <td className="py-2.5 px-1.5 text-center whitespace-nowrap">
                      <span
                        className={`inline-flex items-center justify-center min-w-[2rem] px-2 py-0.5 rounded-lg font-extrabold text-xs whitespace-nowrap ${
                          s.srcCount > 0
                            ? 'bg-orange-100 text-orange-900 border border-orange-300'
                            : 'bg-slate-100 text-slate-400'
                        }`}
                      >
                        {s.srcCount}
                      </span>
                    </td>
                    <td className="py-2.5 px-2 text-center whitespace-nowrap">
                      <div className="inline-flex items-center gap-1 text-[11px] font-bold whitespace-nowrap">
                        <span
                          className="inline-flex items-center justify-center px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-950 border border-indigo-300 whitespace-nowrap"
                          title={`Toplam Nöbet Sayısı: ${s.shiftCount}`}
                        >
                          Top:{s.shiftCount}
                        </span>
                        <span
                          className="inline-flex items-center justify-center px-1.5 py-0.5 rounded bg-slate-100 text-slate-800 border border-slate-300 whitespace-nowrap"
                          title={`24 Saatlik Nöbet Sayısı: ${s.shift24Count}`}
                        >
                          24s:{s.shift24Count}
                        </span>
                        <span
                          className={`inline-flex items-center justify-center px-1.5 py-0.5 rounded border whitespace-nowrap ${
                            (s.shift16Count ?? 0) > 0
                              ? 'bg-cyan-100 text-cyan-950 border-cyan-300'
                              : 'bg-slate-50 text-slate-400 border-slate-200'
                          }`}
                          title={
                            typeof s.max8HourTrimCount === 'number'
                              ? `16 Saatlik Nöbet Sayısı: ${s.shift16Count ?? 0} (Maks. 8s Kesinti Sınırı: ${s.max8HourTrimCount})`
                              : `16 Saatlik Nöbet Sayısı: ${s.shift16Count ?? 0}`
                          }
                        >
                          16s:{s.shift16Count ?? 0}
                          {typeof s.max8HourTrimCount === 'number' ? `/${s.max8HourTrimCount}` : ''}
                        </span>
                        <span
                          className={`inline-flex items-center justify-center px-1.5 py-0.5 rounded border whitespace-nowrap ${
                            (s.day12Count ?? 0) > 0
                              ? 'bg-amber-100 text-amber-950 border-amber-300'
                              : 'bg-slate-50 text-slate-400 border-slate-200'
                          }`}
                          title={`12 Saatlik Gündüz Vardiyası Sayısı: ${s.day12Count ?? 0}`}
                        >
                          12G:{s.day12Count ?? 0}
                        </span>
                        <span
                          className={`inline-flex items-center justify-center px-1.5 py-0.5 rounded border whitespace-nowrap ${
                            (s.night12Count ?? 0) > 0
                              ? 'bg-purple-100 text-purple-950 border-purple-300'
                              : 'bg-slate-50 text-slate-400 border-slate-200'
                          }`}
                          title={`12 Saatlik Gece Vardiyası Sayısı: ${s.night12Count ?? 0}`}
                        >
                          12N:{s.night12Count ?? 0}
                        </span>
                      </div>
                    </td>
                    <td className="py-2.5 px-2 text-center font-sans whitespace-nowrap">
                      {s.avoidEveryOtherDay ? (
                        <span className="inline-flex items-center justify-center px-2.5 py-0.5 text-[11px] font-extrabold rounded-lg bg-gradient-to-r from-red-100 to-rose-100 text-red-900 border border-red-300 whitespace-nowrap">
                          Günaşırı Çalışmasın
                        </span>
                      ) : s.minimizeEveryOtherDay ? (
                        <span className="inline-flex items-center justify-center px-2.5 py-0.5 text-[11px] font-extrabold rounded-lg bg-gradient-to-r from-amber-100 to-yellow-100 text-amber-950 border border-amber-300 whitespace-nowrap">
                          Minimum Günaşırı
                        </span>
                      ) : (
                        <span className="inline-flex items-center justify-center px-2.5 py-0.5 text-[11px] font-bold rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-200 whitespace-nowrap">
                          Standart
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-2 text-center whitespace-nowrap">
                      <span
                        className={`inline-flex items-center justify-center px-2.5 py-0.5 rounded-lg font-extrabold text-xs whitespace-nowrap ${
                          s.everyOtherCount === 0
                            ? 'bg-emerald-100 text-emerald-900 border border-emerald-300'
                            : s.everyOtherCount === 1
                            ? 'bg-sky-100 text-sky-900 border border-sky-300'
                            : s.everyOtherCount === 2
                            ? 'bg-amber-100 text-amber-950 border border-amber-300'
                            : 'bg-rose-100 text-rose-900 border border-rose-300'
                        }`}
                      >
                        {s.everyOtherCount} / 3
                      </span>
                    </td>
                    <td className="py-2.5 px-2 text-center whitespace-nowrap">
                      <span
                        className={`inline-flex items-center justify-center min-w-[2rem] px-2 py-0.5 rounded-lg font-extrabold text-xs whitespace-nowrap ${
                          (s.violationCount ?? 0) === 0
                            ? 'bg-emerald-100 text-emerald-900 border border-emerald-300'
                            : 'bg-rose-100 text-rose-900 border border-rose-400'
                        }`}
                      >
                        {s.violationCount ?? 0}
                      </span>
                    </td>
                    <td className="py-2.5 px-2 text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-1 whitespace-nowrap">
                        <span className="inline-flex items-center justify-center px-2.5 py-0.5 rounded-lg bg-slate-100 border border-slate-300 font-extrabold text-xs text-slate-900 whitespace-nowrap">
                          {s.effectiveRequiredHours ?? s.normalHours} s
                        </span>
                        {Boolean(s.leaveDeductedHours && s.leaveDeductedHours > 0) && (
                          <span
                            className="inline-flex items-center justify-center px-1.5 py-0.5 rounded bg-teal-50 border border-teal-200 text-[10px] font-bold text-teal-800 whitespace-nowrap"
                            title="Yalnızca hafta içi (Pzt–Cum) resmi tatil olmayan iş günleri için 8'er saat düşülmüştür; Cumartesi ve Pazar günleri için 0 saat düşülür."
                          >
                            -{s.leaveDeductedHours}s İzin
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-2.5 px-2 text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-1 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center justify-center px-2.5 py-0.5 rounded-lg font-extrabold text-xs shadow-2xs whitespace-nowrap ${
                            s.overtimeHours > 0
                              ? 'bg-gradient-to-r from-emerald-500 to-teal-600 text-white border border-emerald-700'
                              : 'bg-slate-100 text-slate-600 border border-slate-300'
                          }`}
                        >
                          +{s.overtimeHours} s
                        </span>
                        {typeof s.targetOvertimeHours === 'number' && (
                          <span
                            className={`inline-flex items-center justify-center px-1.5 py-0.5 rounded text-[10px] font-extrabold border whitespace-nowrap ${
                              Math.abs(s.overtimeHours - s.targetOvertimeHours) <= 8
                                ? 'bg-emerald-50 text-emerald-900 border-emerald-300'
                                : 'bg-amber-50 text-amber-900 border-amber-300'
                            }`}
                            title={`Girilen Hedef Fazla Mesai: +${s.targetOvertimeHours} saat (Gerçekleşen: +${s.overtimeHours} saat)`}
                          >
                            Hedef: +{s.targetOvertimeHours}s
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-2.5 px-2 text-right whitespace-nowrap">
                      <span className="inline-flex items-center justify-center px-2.5 py-0.5 rounded-lg bg-blue-100 border border-blue-300 font-extrabold text-xs text-blue-950 whitespace-nowrap">
                        {s.totalHours} s
                      </span>
                    </td>
                    <td className="py-2.5 px-3.5 text-right whitespace-nowrap">
                      <span
                        className={`inline-flex items-center justify-center min-w-[3.25rem] px-3 py-0.5 rounded-lg font-extrabold text-xs shadow-2xs whitespace-nowrap ${
                          s.totalHours - s.shift24Count * 24 > 0
                            ? 'bg-gradient-to-r from-amber-500 via-orange-500 to-rose-500 text-white border border-orange-600'
                            : 'bg-gradient-to-r from-purple-600 via-fuchsia-600 to-indigo-600 text-white border border-purple-700'
                        }`}
                        title={
                          s.totalHours - s.shift24Count * 24 > 0
                            ? `${s.shift24Count} adet 24 saatlik nöbet + ${s.totalHours - s.shift24Count * 24} saatlik nöbet`
                            : `${s.shift24Count} adet 24 saatlik nöbet`
                        }
                      >
                        {s.dutySummaryCode}
                      </span>
                    </td>
                  </tr>
                ))}
                {data.settings.workerDriverEnabled &&
                  (isDualWorkerDriverMode(data.settings)
                    ? [WORKER_DRIVER_ID, WORKER_DRIVER_2_ID]
                    : [WORKER_DRIVER_ID]
                  ).map((workerId) => {
                    const segs = result.assignments.flatMap((d) =>
                      d.src.filter((s) => s.personId === workerId)
                    );
                    if (segs.length === 0) return null;
                    const wdHours = segs.reduce((acc, s) => acc + s.hours, 0);
                    const day12Cnt = segs.filter((s) => s.hours === 12 && s.startTime === '09:00').length;
                    const night12Cnt = segs.filter((s) => s.hours === 12 && s.startTime === '21:00').length;
                    const shift8Cnt = segs.filter((s) => s.hours === 8).length;
                    const isDual = isDualWorkerDriverMode(data.settings);
                    const roleBadgeText = isDual
                      ? 'Sal/Çar/Cum/Cmt · 12s Gündüz/Gece'
                      : '09:00–17:00 · Pazar & Tatil Hariç';
                    const dutyBreakdown = isDual
                      ? `${day12Cnt}×12G + ${night12Cnt}×12N`
                      : `${shift8Cnt} × 8s Gündüz`;
                    const summaryCode = isDual
                      ? `${day12Cnt}G+${night12Cnt}N`
                      : `${shift8Cnt}×8s`;
                    return (
                      <tr
                        key={workerId}
                        className="bg-amber-50/80 border-t-2 border-amber-300 font-semibold whitespace-nowrap"
                      >
                        <td className="py-2.5 px-3.5 font-sans font-bold text-slate-900 whitespace-nowrap">
                          <div className="flex items-center gap-1.5 whitespace-nowrap">
                            <span className="w-2.5 h-2.5 rounded-full shrink-0 bg-slate-800" />
                            <span className="font-extrabold text-slate-900 whitespace-nowrap">
                              {getWorkerDriverDisplayNameById(workerId, data.settings)}
                            </span>
                            <span className="inline-flex items-center px-2 py-0.5 text-[10px] font-extrabold rounded-md bg-slate-800 text-amber-300 whitespace-nowrap shrink-0">
                              {roleBadgeText}
                            </span>
                          </div>
                        </td>
                        <td className="py-2.5 px-2 text-center font-sans whitespace-nowrap">
                          <span className="inline-flex items-center justify-center px-2.5 py-0.5 text-[11px] font-extrabold rounded-lg bg-slate-800 text-amber-300 whitespace-nowrap">
                            İŞÇİ SRC
                          </span>
                        </td>
                        <td className="py-2.5 px-1.5 text-center text-slate-400">0</td>
                        <td className="py-2.5 px-1.5 text-center text-slate-400">0</td>
                        <td className="py-2.5 px-1.5 text-center">
                          <span className="inline-flex items-center justify-center min-w-[2rem] px-2 py-0.5 rounded-lg font-extrabold text-xs bg-amber-200 text-amber-950 border border-amber-400">
                            {segs.length}
                          </span>
                        </td>
                        <td className="py-2.5 px-2 text-center text-[11px] font-bold text-slate-800">
                          {dutyBreakdown}
                        </td>
                        <td className="py-2.5 px-2 text-center text-slate-500 font-sans">
                          {isDual ? 'Dönüşümlü 12s' : 'Mesai Düzeni'}
                        </td>
                        <td className="py-2.5 px-2 text-center text-slate-400">—</td>
                        <td className="py-2.5 px-2 text-center">
                          <span className="inline-flex items-center justify-center min-w-[2rem] px-2 py-0.5 rounded-lg font-extrabold text-xs bg-emerald-100 text-emerald-900 border border-emerald-300">
                            0
                          </span>
                        </td>
                        <td className="py-2.5 px-2 text-right font-extrabold text-slate-800">
                          {wdHours} s
                        </td>
                        <td className="py-2.5 px-2 text-right text-slate-500">+0 s</td>
                        <td className="py-2.5 px-2 text-right">
                          <span className="inline-flex items-center justify-center px-2.5 py-0.5 rounded-lg bg-slate-800 font-extrabold text-xs text-amber-300">
                            {wdHours} s
                          </span>
                        </td>
                        <td className="py-2.5 px-3.5 text-right">
                          <span className="inline-flex items-center justify-center px-3 py-0.5 rounded-lg font-extrabold text-xs bg-amber-500 text-slate-950">
                            {summaryCode}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* TAB 3: A4 Landscape Grayscale Calendar PDF Preview */}
      {activeTab === 'BW_PREVIEW' && (() => {
        const calendarWeeks = buildCalendarPdfWeeks(year, month, result.assignments);
        const calendarTitle = getCalendarPdfTitle(year, month);
        const dutyCellHeightClass =
          calendarWeeks.length >= 6
            ? 'h-[86px]'
            : calendarWeeks.length === 5
            ? 'h-[104px]'
            : 'h-[130px]';

        return (
          <section className="bg-white border border-slate-300 shadow-lg rounded-xl p-4 sm:p-5 max-w-[1160px] mx-auto overflow-x-auto">
            <div className="min-w-[820px]">
              <div className="text-center font-extrabold text-[18px] text-black tracking-wide mb-2.5 uppercase">
                {calendarTitle}
              </div>

              <table className="w-full border-collapse table-fixed border-2 border-slate-900">
                <thead>
                  <tr>
                    {CALENDAR_WEEKDAYS_TR.map((dayLabel, idx) => {
                      const isWeekendCol = idx === 5 || idx === 6;
                      return (
                        <th
                          key={dayLabel}
                          style={{
                            WebkitPrintColorAdjust: 'exact',
                            printColorAdjust: 'exact',
                          }}
                          className={`border border-slate-900 py-2 px-1 text-center text-[11px] font-extrabold text-black tracking-wide ${
                            isWeekendCol ? 'bg-[#d1d5db]' : 'bg-[#f3f4f6]'
                          }`}
                        >
                          {dayLabel}
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {calendarWeeks.map((week) => (
                    <React.Fragment key={week.weekIndex}>
                      {/* Day numbers row */}
                      <tr>
                        {week.cells.map((cell) => (
                          <td
                            key={`num-${week.weekIndex}-${cell.weekdayIndex}`}
                            style={{
                              WebkitPrintColorAdjust: 'exact',
                              printColorAdjust: 'exact',
                            }}
                            className={`border border-slate-700 py-1 px-1 text-center text-[12px] font-extrabold text-black ${
                              cell.isGrayCell ? 'bg-[#e2e4e8]' : 'bg-white'
                            }`}
                          >
                            {cell.dayOfMonth !== null ? cell.dayOfMonth : '\u00A0'}
                          </td>
                        ))}
                      </tr>
                      {/* Stacked uppercase E.S. / YSP / SRC duty boxes row */}
                      <tr>
                        {week.cells.map((cell) => {
                          const esLines = cell.assignment
                            ? formatRoleDutyLines(cell.assignment.es, resolvePersonName)
                            : [];
                          const yspLines = cell.assignment
                            ? formatRoleDutyLines(cell.assignment.ysp, resolvePersonName)
                            : [];
                          const srcLines = cell.assignment
                            ? formatRoleDutyLines(cell.assignment.src, resolvePersonName)
                            : [];
                          const groups = [esLines, yspLines, srcLines].filter(
                            (g) => g.length > 0
                          );
                          const totalLines = groups.reduce((acc, g) => acc + g.length, 0);
                          const textSizeClass =
                            totalLines <= 3
                              ? 'text-[10.5px]'
                              : totalLines === 4
                              ? 'text-[9.5px]'
                              : 'text-[8.5px]';

                          return (
                            <td
                              key={`duty-${week.weekIndex}-${cell.weekdayIndex}`}
                              style={{
                                WebkitPrintColorAdjust: 'exact',
                                printColorAdjust: 'exact',
                              }}
                              className={`border border-slate-700 border-b-2 border-b-slate-900 ${dutyCellHeightClass} px-1 py-1 align-middle text-center ${
                                cell.isGrayCell ? 'bg-[#e2e4e8]' : 'bg-white'
                              }`}
                            >
                              {groups.length > 0 && (
                                <div
                                  className={`flex flex-col items-center justify-center leading-tight font-bold text-black ${textSizeClass} ${
                                    totalLines <= 3 ? 'gap-1.5' : 'gap-0.5'
                                  }`}
                                >
                                  {groups.map((lines, gIdx) => (
                                    <div key={gIdx} className="w-full text-center">
                                      {lines.map((line, lIdx) => (
                                        <div key={lIdx} className="truncate">
                                          {line}
                                        </div>
                                      ))}
                                    </div>
                                  ))}
                                </div>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    </React.Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        );
      })()}

      {/* TAB 4: Final Validator Report (Section 44) */}
      {activeTab === 'VALIDATOR' && (
        <section className="bg-white border-2 border-emerald-200 rounded-2xl p-6 space-y-4 shadow-sm">
          <div>
            <h3 className="text-base font-extrabold text-slate-900">
              Son Doğrulama (Final Validator) — 16 Kesin Kural Kontrol Raporu
            </h3>
            <p className="text-xs text-slate-600 mt-1">
              Liste oluşturulduktan sonra bütün ay baştan sona yeniden taranmış ve aşağıdaki 16 kesin kuralın tamamı sıfır hata ile doğrulanmıştır.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {finalValidatorChecks.map((checkText, idx) => (
              <div
                key={idx}
                className="p-3.5 bg-emerald-50/70 border border-emerald-300 rounded-xl flex items-start gap-2.5"
              >
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                <span className="text-xs font-bold text-emerald-950">{checkText}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Bottom Smart Schedule Analysis & Actionable Suggestions Section */}
      {liveSuggestions.length > 0 && (
        <section className="bg-gradient-to-br from-amber-50/90 via-white to-indigo-50/70 border-2 border-amber-300 rounded-2xl p-6 shadow-md space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-amber-200/80">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-amber-500 to-orange-600 text-white flex items-center justify-center shadow-md shadow-amber-500/20 shrink-0">
                <Lightbulb className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base sm:text-lg font-extrabold text-slate-900">
                  Akıllı Dağıtım Analizi ve İyileştirme Önerileri
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  Nöbet motorunun özel istekler, bölünmesiz 24 saat dağılımı, sürücü havuzu koruması, yıllık izin ve fazla mesai önceliği üzerinde yaptığı karşılaştırmalı analizler:
                </p>
              </div>
            </div>
            <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-extrabold bg-amber-100 text-amber-900 border border-amber-300 self-start sm:self-center whitespace-nowrap">
              {liveSuggestions.length} Analiz & Öneri
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {liveSuggestions.map((sug) => {
              const isActionable = sug.severity === 'ACTIONABLE';
              const isOptimization = sug.severity === 'OPTIMIZATION';
              return (
                <div
                  key={sug.id}
                  className={`p-4 rounded-xl border-2 transition-all flex flex-col justify-between gap-2 ${
                    isActionable
                      ? 'bg-amber-50/90 border-amber-300 text-amber-950 shadow-2xs'
                      : isOptimization
                      ? 'bg-indigo-50/80 border-indigo-200 text-indigo-950'
                      : 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase tracking-wider border ${
                          isActionable
                            ? 'bg-amber-200/80 text-amber-950 border-amber-400'
                            : isOptimization
                            ? 'bg-indigo-100 text-indigo-900 border-indigo-300'
                            : 'bg-emerald-100 text-emerald-900 border-emerald-300'
                        }`}
                      >
                        {sug.category === 'SPLIT_PREVENTION'
                          ? 'Bölünmesiz Dağıtım Önerisi'
                          : sug.category === 'REQUEST_IMPACT'
                          ? 'Özel İstek Etkisi'
                          : sug.category === 'DRIVER_SUPPORT'
                          ? 'Sürücü Havuzu Analizi'
                          : sug.category === 'OVERTIME_BALANCE'
                          ? 'Fazla Mesai Önceliği'
                          : sug.category === 'LEAVE_OPTIMIZATION'
                          ? 'Yıllık İzin & Mesai Dengesi'
                          : 'Uzun Süreli Eğitim Planı'}
                      </span>
                      {sug.date && (
                        <span className="text-[11px] font-mono font-bold opacity-75">
                          {sug.date}
                        </span>
                      )}
                    </div>
                    <div className="text-xs sm:text-sm font-extrabold leading-snug">
                      {sug.title}
                    </div>
                    <p className="text-xs leading-relaxed font-medium opacity-90">
                      {sug.message}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
};
