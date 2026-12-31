import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  ConflictPair,
  DailyAssignment,
  FixedSRC,
  formatMonthYearTR,
  getDaysInMonth,
  Leave,
  MonthlySettings,
  OvertimeBalanceResult,
  OvertimeBalanceScope,
  OvertimeSplitCap,
  Person,
  Preference,
  PreviousDuty,
  sanitizePersonEveryOtherFlags,
  sanitizePersonSupportFlags,
  ScheduleAlternative,
  ScheduleResult,
  StationWorkspaceData,
  Training,
  ValidationIssue,
  WeekendBalanceResult,
  WorkModel,
} from './types/models';
import { DEFAULT_WORKSPACE_DATA } from './data/defaultData';
import {
  computeMonthlySummaries,
  runFinalValidator,
  validatePreGenerationInputs,
} from './engine/ruleEngine';
import {
  balanceScheduleOvertime,
  balanceScheduleWeekends,
  buildScheduleAlternative,
  generateMonthlyScheduleWithAlternatives,
  generateMoreScheduleAlternatives,
} from './engine/scheduler';
import { exportScheduleToPdf } from './export/pdfExporter';
import { exportScheduleToExcel } from './export/excelExporter';
import { StepMonthSettings } from './components/StepMonthSettings';
import { StepPersonnel } from './components/StepPersonnel';
import { StepPreviousAndFixed } from './components/StepPreviousAndFixed';
import { StepLeavesAndTrainings } from './components/StepLeavesAndTrainings';
import { StepPreferencesAndModels } from './components/StepPreferencesAndModels';
import { StepValidationAndGenerate } from './components/StepValidationAndGenerate';
import { StepScheduleResult } from './components/StepScheduleResult';
import { StepFeedback } from './components/StepFeedback';
import { UpdatesModal } from './components/UpdatesModal';
import { BackupRestoreModal } from './components/BackupRestoreModal';
import { LicenseGate, LicenseGateMode } from './components/LicenseGate';
import {
  getNewUpdatesCount,
  hasUnreadUpdates,
  markLatestUpdateAsRead,
} from './data/appUpdates';
import {
  BackupPackage,
  loadScheduleFromStorage,
  saveScheduleToStorage,
  STORAGE_KEY,
} from './services/backupService';
import {
  getStoredLicenseCode,
  LICENSE_GATE_ENABLED,
  saveStoredLicenseCode,
  verifyLicenseCode,
} from './services/licenseService';
import {
  Calendar,
  Users,
  Pin,
  Palmtree,
  HeartHandshake,
  ShieldCheck,
  TableProperties,
  Play,
  FileText,
  FileSpreadsheet,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
  Scale,
  Archive,
  KeyRound,
  MessageSquarePlus,
  Undo2,
  Redo2,
  CalendarRange,
} from 'lucide-react';
import appLogo from './assets/logo.png';

function loadWorkspaceFromStorage(): StationWorkspaceData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as StationWorkspaceData;
      if (parsed && parsed.settings && Array.isArray(parsed.personnel)) {
        return {
          ...DEFAULT_WORKSPACE_DATA,
          ...parsed,
          settings: {
            ...DEFAULT_WORKSPACE_DATA.settings,
            ...parsed.settings,
            overtimeBalanceScope:
              parsed.settings.overtimeBalanceScope === 'ALL_STATION' ||
              parsed.settings.overtimeBalanceScope === 'WITHIN_POOL'
                ? parsed.settings.overtimeBalanceScope
                : 'WITHIN_POOL',
            workerDriverEnabled: Boolean(parsed.settings.workerDriverEnabled),
            workerDriverMode:
              parsed.settings.workerDriverMode === 'DUAL_12H_MON_TUE_THU_FRI'
                ? 'DUAL_12H_MON_TUE_THU_FRI'
                : 'CLASSIC_8H',
            workerDriverCompleteTo24: parsed.settings.workerDriverCompleteTo24 !== false,
            workerDriverName:
              typeof parsed.settings.workerDriverName === 'string' &&
              parsed.settings.workerDriverName.trim()
                ? parsed.settings.workerDriverName.trim()
                : undefined,
            workerDriverName2:
              typeof parsed.settings.workerDriverName2 === 'string' &&
              parsed.settings.workerDriverName2.trim()
                ? parsed.settings.workerDriverName2.trim()
                : undefined,
            workerDriverFirstDayShift: parsed.settings.workerDriverFirstDayShift === 2 ? 2 : 1,
            workerDriverAllowedHolidays: Array.isArray(parsed.settings.workerDriverAllowedHolidays)
              ? Array.from(
                  new Set(
                    parsed.settings.workerDriverAllowedHolidays
                      .filter((d): d is string => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.trim()))
                      .map((d) => d.trim())
                  )
                )
              : [],
          },
          personnel: parsed.personnel.map((p) =>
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
          previousDuties: Array.isArray(parsed.previousDuties) ? parsed.previousDuties : [],
          fixedSRC: Array.isArray(parsed.fixedSRC) ? parsed.fixedSRC : [],
          leaves: Array.isArray(parsed.leaves)
            ? parsed.leaves
                .filter((l: any) => l && l.personId && l.startDate && (l.returnDate || l.endDate))
                .map((l: any, idx: number) => ({
                  ...l,
                  id: String(l.id || `lv-${idx}`),
                  personId: String(l.personId),
                  startDate: String(l.startDate),
                  returnDate: String(l.returnDate || l.endDate),
                }))
            : [],
          trainings: Array.isArray(parsed.trainings) ? parsed.trainings : [],
          preferences: Array.isArray(parsed.preferences) ? parsed.preferences : [],
          workModels: Array.isArray(parsed.workModels)
            ? parsed.workModels.filter((wm) => Boolean(wm && wm.date && wm.role && wm.hours))
            : [],
          conflictPairs: Array.isArray(parsed.conflictPairs) ? parsed.conflictPairs : [],
        };
      }
    }
  } catch {
    // Fallback to default dataset
  }
  return DEFAULT_WORKSPACE_DATA;
}

function SchedulerApp({
  onChangeLicenseCode,
}: {
  onChangeLicenseCode: () => void;
}) {
  const [workspace, setWorkspace] = useState<StationWorkspaceData>(() =>
    loadWorkspaceFromStorage()
  );
  const [currentStep, setCurrentStep] = useState<number>(0);
  const [hasCheckedRules, setHasCheckedRules] = useState<boolean>(() => {
    return validatePreGenerationInputs(workspace).length === 0;
  });
  const [validationIssues, setValidationIssues] = useState<ValidationIssue[]>(() => {
    return validatePreGenerationInputs(workspace);
  });
  const [generationFailedIssues, setGenerationFailedIssues] = useState<ValidationIssue[]>([]);

  const initialScheduleState = loadScheduleFromStorage();
  const initialHasValidMonth =
    Boolean(initialScheduleState.scheduleResult?.success) &&
    (initialScheduleState.scheduleResult?.assignments.length || 0) > 0 &&
    Boolean(
      initialScheduleState.scheduleResult?.assignments[0]?.date.startsWith(
        `${workspace.settings.year}-${String(workspace.settings.month).padStart(2, '0')}`
      )
    );

  const [initialBundle] = useState<{
    result: ScheduleResult | null;
    alternatives: ScheduleAlternative[];
    activeIndex: number;
  }>(() => {
    if (initialHasValidMonth && initialScheduleState.scheduleResult) {
      const storedAlts = initialScheduleState.scheduleAlternatives;
      if (storedAlts.length > 0) {
        return {
          result: initialScheduleState.scheduleResult,
          alternatives: storedAlts,
          activeIndex: Math.max(
            0,
            Math.min(storedAlts.length - 1, initialScheduleState.activeAlternativeIndex)
          ),
        };
      }
      return {
        result: initialScheduleState.scheduleResult,
        alternatives: [
          buildScheduleAlternative(
            initialScheduleState.scheduleResult,
            1,
            initialScheduleState.scheduleResult.assignments
          ),
        ],
        activeIndex: 0,
      };
    }
    if (validatePreGenerationInputs(workspace).length === 0) {
      const gen = generateMonthlyScheduleWithAlternatives(workspace, { maxAlternatives: 3 });
      return {
        result: gen.primary,
        alternatives: gen.alternatives,
        activeIndex: 0,
      };
    }
    return { result: null, alternatives: [], activeIndex: 0 };
  });

  const [scheduleResult, setScheduleResult] = useState<ScheduleResult | null>(initialBundle.result);
  const [scheduleAlternatives, setScheduleAlternatives] = useState<ScheduleAlternative[]>(
    initialBundle.alternatives
  );
  const [activeAlternativeIndex, setActiveAlternativeIndex] = useState<number>(
    initialBundle.activeIndex
  );
  const [isGeneratingMoreAlts, setIsGeneratingMoreAlts] = useState(false);
  const [alternativeStatusMsg, setAlternativeStatusMsg] = useState<string | null>(null);
  const [baseScheduleResult, setBaseScheduleResult] = useState<ScheduleResult | null>(() =>
    initialHasValidMonth
      ? initialScheduleState.baseScheduleResult || initialBundle.result
      : initialBundle.result
  );
  const [overtimeBalanceFeedback, setOvertimeBalanceFeedback] =
    useState<OvertimeBalanceResult | null>(() => initialScheduleState.overtimeBalanceFeedback);
  const [weekendBalanceFeedback, setWeekendBalanceFeedback] =
    useState<WeekendBalanceResult | null>(null);
  interface ScheduleHistorySnapshot {
    label: string;
    scheduleResult: ScheduleResult | null;
    baseScheduleResult: ScheduleResult | null;
    overtimeBalanceFeedback: OvertimeBalanceResult | null;
    weekendBalanceFeedback: WeekendBalanceResult | null;
    activeAlternativeIndex: number;
  }
  const [undoStack, setUndoStack] = useState<ScheduleHistorySnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<ScheduleHistorySnapshot[]>([]);
  const [isUpdatesModalOpen, setIsUpdatesModalOpen] = useState<boolean>(() =>
    hasUnreadUpdates()
  );
  const [isBackupModalOpen, setIsBackupModalOpen] = useState(false);
  const [quickExporting, setQuickExporting] = useState<'NONE' | 'PDF' | 'EXCEL'>('NONE');

  const createCurrentSnapshot = (label: string): ScheduleHistorySnapshot => ({
    label,
    scheduleResult,
    baseScheduleResult,
    overtimeBalanceFeedback,
    weekendBalanceFeedback,
    activeAlternativeIndex,
  });

  const pushUndoSnapshot = (label: string) => {
    const snap = createCurrentSnapshot(label);
    setUndoStack((prev) => [...prev.slice(-29), snap]);
    setRedoStack([]);
  };

  const applyHistorySnapshot = (snap: ScheduleHistorySnapshot) => {
    setScheduleResult(snap.scheduleResult);
    setBaseScheduleResult(snap.baseScheduleResult);
    setOvertimeBalanceFeedback(snap.overtimeBalanceFeedback);
    setWeekendBalanceFeedback(snap.weekendBalanceFeedback);
    setActiveAlternativeIndex(snap.activeAlternativeIndex);
  };

  const handleUndoSchedule = () => {
    if (undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    const current = createCurrentSnapshot(previous.label);
    setUndoStack((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [...prev.slice(-29), current]);
    applyHistorySnapshot(previous);
  };

  const handleRedoSchedule = () => {
    if (redoStack.length === 0) return;
    const nextSnap = redoStack[redoStack.length - 1];
    const current = createCurrentSnapshot(nextSnap.label);
    setRedoStack((prev) => prev.slice(0, -1));
    setUndoStack((prev) => [...prev.slice(-29), current]);
    applyHistorySnapshot(nextSnap);
  };

  const handleMarkUpdatesRead = () => {
    markLatestUpdateAsRead();
    setIsUpdatesModalOpen(false);
  };

  // Persist workspace to localStorage whenever it changes
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(workspace));
    } catch {
      // Ignore storage quota errors
    }
  }, [workspace]);

  // Persist schedule & alternatives to storage whenever they change
  useEffect(() => {
    saveScheduleToStorage(
      scheduleResult,
      baseScheduleResult,
      overtimeBalanceFeedback,
      scheduleAlternatives,
      activeAlternativeIndex
    );
  }, [
    scheduleResult,
    baseScheduleResult,
    overtimeBalanceFeedback,
    scheduleAlternatives,
    activeAlternativeIndex,
  ]);

  const handleRestoreData = (pkg: BackupPackage) => {
    const nextWorkspace = pkg.data.workspace;
    let nextSchedule = pkg.data.scheduleResult || null;
    if (nextSchedule && Array.isArray(nextSchedule.assignments) && nextSchedule.assignments.length > 0) {
      nextSchedule = {
        ...nextSchedule,
        summaries: computeMonthlySummaries(nextSchedule.assignments, nextWorkspace),
      };
    }
    let nextBaseSchedule = pkg.data.baseScheduleResult || nextSchedule;
    if (
      nextBaseSchedule &&
      Array.isArray(nextBaseSchedule.assignments) &&
      nextBaseSchedule.assignments.length > 0
    ) {
      nextBaseSchedule = {
        ...nextBaseSchedule,
        summaries: computeMonthlySummaries(nextBaseSchedule.assignments, nextWorkspace),
      };
    }
    const nextFeedback = pkg.data.overtimeBalanceFeedback || null;
    const nextStep =
      typeof pkg.data.currentStep === 'number'
        ? pkg.data.currentStep
        : nextSchedule && nextSchedule.success
        ? 6
        : 0;

    const restoredAlts =
      nextSchedule && nextSchedule.success
        ? [buildScheduleAlternative(nextSchedule, 1, nextSchedule.assignments)]
        : [];

    setWorkspace(nextWorkspace);
    setScheduleResult(nextSchedule);
    setBaseScheduleResult(nextBaseSchedule);
    setScheduleAlternatives(restoredAlts);
    setActiveAlternativeIndex(0);
    setAlternativeStatusMsg(null);
    setOvertimeBalanceFeedback(nextFeedback);
    setWeekendBalanceFeedback(null);
    setUndoStack([]);
    setRedoStack([]);
    setValidationIssues([]);
    setGenerationFailedIssues([]);
    setHasCheckedRules(Boolean(nextSchedule && nextSchedule.success));
    setCurrentStep(nextStep);

    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(nextWorkspace));
      saveScheduleToStorage(nextSchedule, nextBaseSchedule, nextFeedback, restoredAlts, 0);
    } catch {
      // Ignore
    }
  };

  // Whenever inputs change, require a fresh Rule Check before generating
  const updateWorkspace = (next: StationWorkspaceData) => {
    setWorkspace(next);
    setHasCheckedRules(false);
    setValidationIssues([]);
    setGenerationFailedIssues([]);
    setOvertimeBalanceFeedback(null);
    if (
      scheduleResult &&
      scheduleResult.assignments.length > 0 &&
      next.settings.year === workspace.settings.year &&
      next.settings.month === workspace.settings.month
    ) {
      const refreshedSummaries = computeMonthlySummaries(scheduleResult.assignments, next);
      setScheduleResult({
        ...scheduleResult,
        summaries: refreshedSummaries,
      });
    }
    if (
      baseScheduleResult &&
      baseScheduleResult.assignments.length > 0 &&
      next.settings.year === workspace.settings.year &&
      next.settings.month === workspace.settings.month
    ) {
      const refreshedBaseSummaries = computeMonthlySummaries(baseScheduleResult.assignments, next);
      setBaseScheduleResult({
        ...baseScheduleResult,
        summaries: refreshedBaseSummaries,
      });
    }
  };

  const handleUpdateSettings = (settings: MonthlySettings) => {
    updateWorkspace({ ...workspace, settings });
  };

  const handleUpdatePersonnel = (personnel: Person[]) => {
    updateWorkspace({ ...workspace, personnel });
  };

  const handleUpdatePreviousDuties = (previousDuties: PreviousDuty[]) => {
    updateWorkspace({ ...workspace, previousDuties });
  };

  const handleUpdateFixedSRC = (fixedSRC: FixedSRC[]) => {
    updateWorkspace({ ...workspace, fixedSRC });
  };

  const handleUpdateLeaves = (leaves: Leave[]) => {
    updateWorkspace({ ...workspace, leaves });
  };

  const handleUpdateTrainings = (trainings: Training[]) => {
    updateWorkspace({ ...workspace, trainings });
  };

  const handleUpdatePreferences = (preferences: Preference[]) => {
    updateWorkspace({ ...workspace, preferences });
  };

  const handleUpdateWorkModels = (workModels: WorkModel[]) => {
    updateWorkspace({ ...workspace, workModels });
  };

  const handleUpdateConflictPairs = (conflictPairs: ConflictPair[]) => {
    updateWorkspace({ ...workspace, conflictPairs });
  };

  const handleResetEmptyMonth = () => {
    updateWorkspace({
      ...workspace,
      previousDuties: [],
      fixedSRC: [],
      leaves: [],
      trainings: [],
      preferences: [],
      workModels: [],
    });
    setScheduleResult(null);
    setBaseScheduleResult(null);
    setScheduleAlternatives([]);
    setActiveAlternativeIndex(0);
    setAlternativeStatusMsg(null);
    setWeekendBalanceFeedback(null);
    setUndoStack([]);
    setRedoStack([]);
  };

  const handleLoadDefaultSample = () => {
    updateWorkspace(DEFAULT_WORKSPACE_DATA);
    setScheduleResult(null);
    setBaseScheduleResult(null);
    setScheduleAlternatives([]);
    setActiveAlternativeIndex(0);
    setAlternativeStatusMsg(null);
    setWeekendBalanceFeedback(null);
    setUndoStack([]);
    setRedoStack([]);
  };

  const handleRunRuleCheck = () => {
    const issues = validatePreGenerationInputs(workspace);
    setValidationIssues(issues);
    setGenerationFailedIssues([]);
    setHasCheckedRules(true);
    setCurrentStep(5);
  };

  const handleGenerateSchedule = () => {
    const issues = validatePreGenerationInputs(workspace);
    if (issues.length > 0) {
      setValidationIssues(issues);
      setHasCheckedRules(true);
      setCurrentStep(5);
      return;
    }

    if (scheduleResult?.success) {
      pushUndoSnapshot('Yeni Nöbet Listesi Oluştur');
    }
    setHasCheckedRules(true);
    setValidationIssues([]);
    setOvertimeBalanceFeedback(null);
    setWeekendBalanceFeedback(null);
    setAlternativeStatusMsg(null);

    const { primary: res, alternatives } = generateMonthlyScheduleWithAlternatives(workspace, {
      maxAlternatives: 3,
    });
    setScheduleResult(res);
    setBaseScheduleResult(res);
    setScheduleAlternatives(alternatives);
    setActiveAlternativeIndex(0);

    if (res.success) {
      setGenerationFailedIssues([]);
      if (alternatives.length > 1) {
        setAlternativeStatusMsg(
          `Aynı istek ve kurallarla ${alternatives.length} farklı geçerli kombinasyon hazırlandı.`
        );
      } else {
        setAlternativeStatusMsg(
          'Mevcut kısıtlarla 1 benzersiz geçerli kombinasyon bulundu. "Yeni Alternatif Üret" ile tekrar deneyebilirsiniz.'
        );
      }
      setCurrentStep(6);
    } else {
      setGenerationFailedIssues(res.validationIssues);
      setCurrentStep(5);
    }
  };

  const handleSelectAlternative = (index: number) => {
    if (index < 0 || index >= scheduleAlternatives.length) return;
    if (index === activeAlternativeIndex) return;
    pushUndoSnapshot(`Kombinasyon ${activeAlternativeIndex + 1} → ${index + 1}`);
    const chosen = scheduleAlternatives[index];
    setActiveAlternativeIndex(index);
    setScheduleResult(chosen.result);
    setBaseScheduleResult(chosen.result);
    setOvertimeBalanceFeedback(null);
    setWeekendBalanceFeedback(null);
    setAlternativeStatusMsg(null);
  };

  const handleGenerateMoreAlternatives = () => {
    if (!scheduleResult || !scheduleResult.success || isGeneratingMoreAlts) return;
    setIsGeneratingMoreAlts(true);
    setAlternativeStatusMsg(null);
    window.setTimeout(() => {
      try {
        const currentList =
          scheduleAlternatives.length > 0
            ? scheduleAlternatives
            : [buildScheduleAlternative(scheduleResult, 1, scheduleResult.assignments)];
        const added = generateMoreScheduleAlternatives(workspace, currentList, 2);
        if (added.length > 0) {
          pushUndoSnapshot('Yeni Alternatif Kombinasyon');
          const merged = [...currentList, ...added];
          const firstNewIdx = currentList.length;
          setScheduleAlternatives(merged);
          setActiveAlternativeIndex(firstNewIdx);
          setScheduleResult(merged[firstNewIdx].result);
          setBaseScheduleResult(merged[firstNewIdx].result);
          setOvertimeBalanceFeedback(null);
          setWeekendBalanceFeedback(null);
          setAlternativeStatusMsg(
            `${added.length} yeni farklı geçerli kombinasyon eklendi (Toplam: ${merged.length}).`
          );
        } else {
          setAlternativeStatusMsg(
            'Mevcut kısıtlarla yeni bir benzersiz kombinasyon bulunamadı.'
          );
        }
      } finally {
        setIsGeneratingMoreAlts(false);
      }
    }, 30);
  };

  const handleBalanceOvertime = (
    maxSplits: OvertimeSplitCap,
    preferredSplitPersonIds?: string[]
  ) => {
    const sourceSchedule = baseScheduleResult?.success ? baseScheduleResult : scheduleResult;
    if (!sourceSchedule || !sourceSchedule.success) return;
    pushUndoSnapshot(
      maxSplits === 0 ? 'Eşit Dağıt — Bölmeden' : `Eşit Dağıt — ${maxSplits}× 12+12`
    );
    const balanceRes = balanceScheduleOvertime(
      sourceSchedule,
      workspace,
      maxSplits,
      preferredSplitPersonIds
    );
    setOvertimeBalanceFeedback(balanceRes);
    setWeekendBalanceFeedback(null);
    if (balanceRes.isValid && !balanceRes.rolledBack) {
      setScheduleResult(balanceRes.scheduleResult);
    }
    setCurrentStep(6);
  };

  const handleBalanceWeekends = () => {
    if (!scheduleResult || !scheduleResult.success) return;
    pushUndoSnapshot('Haftasonunu Eşit Dağıt');
    const res = balanceScheduleWeekends(scheduleResult, workspace);
    setWeekendBalanceFeedback(res);
    if (res.isValid && res.applied) {
      setScheduleResult(res.scheduleResult);
    }
    setCurrentStep(6);
  };

  const handleUpdateOvertimeBalanceScope = (scope: OvertimeBalanceScope) => {
    const nextWorkspace: StationWorkspaceData = {
      ...workspace,
      settings: {
        ...workspace.settings,
        overtimeBalanceScope: scope,
      },
    };
    setWorkspace(nextWorkspace);
    const sourceSchedule = baseScheduleResult?.success ? baseScheduleResult : scheduleResult;
    if (sourceSchedule && sourceSchedule.success) {
      pushUndoSnapshot('Fazla Mesai Eşitleme Kapsamı');
      const currentSplits: OvertimeSplitCap = overtimeBalanceFeedback?.maxAllowedSplits ?? 0;
      const balanceRes = balanceScheduleOvertime(sourceSchedule, nextWorkspace, currentSplits);
      setOvertimeBalanceFeedback(balanceRes);
      setWeekendBalanceFeedback(null);
      if (balanceRes.isValid && !balanceRes.rolledBack) {
        setScheduleResult(balanceRes.scheduleResult);
      }
    }
  };

  const handleManualUpdateAssignments = (nextAssignments: DailyAssignment[]) => {
    if (!scheduleResult) return;
    pushUndoSnapshot('Manuel Liste Değişikliği');
    const nextSummaries = computeMonthlySummaries(nextAssignments, workspace);
    const nextIssues = runFinalValidator(nextAssignments, workspace);
    const totalSupportShifts = nextAssignments.reduce(
      (acc, d) => acc + [...d.es, ...d.ysp, ...d.src].filter((s) => s.isSupport).length,
      0
    );
    const totalSplitDays = nextAssignments.filter(
      (d) => d.es.length > 1 || d.ysp.length > 1 || d.src.length > 1
    ).length;

    const updated: ScheduleResult = {
      ...scheduleResult,
      success: true,
      assignments: nextAssignments,
      summaries: nextSummaries,
      validationIssues: nextIssues,
      optimizationMetrics: {
        ...scheduleResult.optimizationMetrics,
        totalSupportShifts,
        totalSplitDays,
      },
    };
    setScheduleResult(updated);
    setBaseScheduleResult(updated);
    setWeekendBalanceFeedback(null);
    setScheduleAlternatives((prev) => {
      if (prev.length === 0 || activeAlternativeIndex < 0 || activeAlternativeIndex >= prev.length) {
        return prev;
      }
      const next = [...prev];
      const reference =
        activeAlternativeIndex === 0 ? updated.assignments : prev[0].result.assignments;
      next[activeAlternativeIndex] = {
        ...buildScheduleAlternative(
          updated,
          activeAlternativeIndex + 1,
          reference,
          prev[activeAlternativeIndex].id
        ),
        label: prev[activeAlternativeIndex].label,
      };
      return next;
    });
  };

  const handleQuickPdfExport = async () => {
    if (!scheduleResult || !scheduleResult.success) return;
    try {
      setQuickExporting('PDF');
      await exportScheduleToPdf(scheduleResult.assignments, workspace, {
        layoutMode: 'SINGLE_PAGE',
        orientation: 'landscape',
      });
    } finally {
      setQuickExporting('NONE');
    }
  };

  const handleQuickExcelExport = async () => {
    if (!scheduleResult || !scheduleResult.success) return;
    try {
      setQuickExporting('EXCEL');
      await exportScheduleToExcel(
        scheduleResult.assignments,
        scheduleResult.summaries,
        workspace
      );
    } finally {
      setQuickExporting('NONE');
    }
  };

  const steps = [
    {
      index: 0,
      label: '1. Dönem & Saat',
      sub: formatMonthYearTR(workspace.settings.year, workspace.settings.month),
      icon: Calendar,
      activeClass: 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white border-indigo-700 shadow-md shadow-indigo-500/20',
      inactiveClass: 'bg-white text-slate-700 border-slate-200 hover:border-indigo-300 hover:bg-indigo-50/60',
      iconColor: 'text-indigo-600',
    },
    {
      index: 1,
      label: '2. Personel Havuzu',
      sub: `${workspace.personnel.length} Personel`,
      icon: Users,
      activeClass: 'bg-gradient-to-r from-violet-600 to-purple-600 text-white border-purple-700 shadow-md shadow-purple-500/20',
      inactiveClass: 'bg-white text-slate-700 border-slate-200 hover:border-purple-300 hover:bg-purple-50/60',
      iconColor: 'text-purple-600',
    },
    {
      index: 2,
      label: '3. Sabit SRC & Önceki Ay',
      sub: `${workspace.fixedSRC.length} Sabit SRC`,
      icon: Pin,
      activeClass: 'bg-gradient-to-r from-amber-500 to-orange-600 text-white border-orange-700 shadow-md shadow-orange-500/20',
      inactiveClass: 'bg-white text-slate-700 border-slate-200 hover:border-orange-300 hover:bg-orange-50/60',
      iconColor: 'text-orange-600',
    },
    {
      index: 3,
      label: '4. İzin & Eğitimler',
      sub: `${workspace.leaves.length} İzin · ${workspace.trainings.length} Eğitim`,
      icon: Palmtree,
      activeClass: 'bg-gradient-to-r from-teal-600 to-cyan-600 text-white border-teal-700 shadow-md shadow-teal-500/20',
      inactiveClass: 'bg-white text-slate-700 border-slate-200 hover:border-teal-300 hover:bg-teal-50/60',
      iconColor: 'text-teal-600',
    },
    {
      index: 4,
      label: '5. Özel İstek & Sabit E.S./YSP',
      sub: `${workspace.preferences.length} İstek · ${workspace.workModels.length} Sabit E.S./YSP`,
      icon: HeartHandshake,
      activeClass: 'bg-gradient-to-r from-rose-600 to-pink-600 text-white border-rose-700 shadow-md shadow-rose-500/20',
      inactiveClass: 'bg-white text-slate-700 border-slate-200 hover:border-rose-300 hover:bg-rose-50/60',
      iconColor: 'text-rose-600',
    },
    {
      index: 5,
      label: '6. Kuralları Kontrol Et',
      sub: hasCheckedRules
        ? validationIssues.length === 0
          ? 'Sorun Yok (Yeşil)'
          : `${validationIssues.length} Hata (Kırmızı)`
        : 'Kontrol Bekliyor',
      icon: ShieldCheck,
      activeClass: 'bg-gradient-to-r from-emerald-600 to-green-600 text-white border-emerald-700 shadow-md shadow-emerald-500/20',
      inactiveClass: 'bg-white text-slate-700 border-slate-200 hover:border-emerald-300 hover:bg-emerald-50/60',
      iconColor: 'text-emerald-600',
    },
    {
      index: 6,
      label: '7. Nöbet Listesi & Çıktı',
      sub: scheduleResult?.success ? 'Liste Hazır' : 'Henüz Oluşmadı',
      icon: TableProperties,
      activeClass: 'bg-gradient-to-r from-red-600 to-rose-700 text-white border-red-800 shadow-md shadow-red-500/20',
      inactiveClass: 'bg-white text-slate-700 border-slate-200 hover:border-red-300 hover:bg-red-50/60',
      iconColor: 'text-red-600',
    },
    {
      index: 7,
      label: 'Güncelleme ve Geri Bildirim',
      sub:
        getNewUpdatesCount() > 0
          ? `${getNewUpdatesCount()} Yeni Güncelleme`
          : 'Yenilikler & Form',
      icon: MessageSquarePlus,
      activeClass: 'bg-gradient-to-r from-sky-600 to-indigo-600 text-white border-indigo-700 shadow-md shadow-sky-500/20',
      inactiveClass: 'bg-white text-slate-700 border-slate-200 hover:border-sky-300 hover:bg-sky-50/60',
      iconColor: 'text-sky-600',
    },
  ];

  const daysInMonth = getDaysInMonth(workspace.settings.year, workspace.settings.month);
  const allActiveErrors = [...validationIssues, ...generationFailedIssues];
  const aabtCount = workspace.personnel.filter((p) => p.title === 'AABT').length;
  const att4ModulCount = workspace.personnel.filter((p) => p.title === 'ATT_4_MODUL').length;
  const attCount = workspace.personnel.filter((p) => p.title === 'ATT').length;

  return (
    <div className="min-h-screen flex flex-col bg-slate-100 text-slate-900">
      {/* Vibrant 112 Command Top Header */}
      <header className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white border-b border-indigo-800/60 px-6 py-4 shadow-lg">
        <div className="max-w-[1440px] mx-auto flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          {/* Brand & Station Name */}
          <div className="flex items-center gap-3.5">
            <button
              type="button"
              onClick={() => setCurrentStep(0)}
              className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-slate-950/80 p-1 flex items-center justify-center shadow-md shadow-red-600/25 border border-indigo-400/30 shrink-0 cursor-pointer overflow-hidden hover:border-red-400/60 transition-all"
              title="Ana Ekrana Dön"
            >
              <img
                src={appLogo}
                alt="112 Nöbet Resmi Logosu"
                className="w-full h-full object-contain select-none"
                draggable={false}
              />
            </button>
            <div>
              <div className="flex flex-col">
                <a
                  href="#top"
                  onClick={(e) => {
                    e.preventDefault();
                    setCurrentStep(0);
                  }}
                  className="text-lg sm:text-xl font-extrabold tracking-tight text-white hover:text-sky-200 transition-colors leading-tight"
                >
                  Bursa 112 ASHİ Nöbet
                </a>
                <span className="text-[11px] sm:text-xs font-semibold text-amber-300/95 tracking-wide leading-snug">
                  Ulus Nokta Katkılarıyla...
                </span>
              </div>
              <p className="text-xs text-indigo-200 mt-0.5 font-mono tabular-nums">
                Seçili Dönem: <strong className="text-white">{formatMonthYearTR(workspace.settings.year, workspace.settings.month, true)}</strong> ({daysInMonth} Gün) · Hedef: <strong className="text-amber-300">{workspace.settings.requiredHours} Saat</strong> · {aabtCount} AABT{att4ModulCount > 0 ? ` / ${att4ModulCount} ATT (4M)` : ''} / {attCount} ATT{workspace.settings.workerDriverEnabled ? (workspace.settings.workerDriverMode === 'DUAL_12H_MON_TUE_THU_FRI' ? ' · İşçi Sürücü: 2×12s (Sal/Çar/Cum/Cmt)' : workspace.settings.workerDriverCompleteTo24 === false ? ' · İşçi Sürücü: Aktif (16s)' : ' · İşçi Sürücü: Aktif (24s Tamamlama)') : ''}
              </p>
            </div>
          </div>

          {/* Prominent High-Visibility Action Buttons */}
          <div className="flex flex-wrap items-center gap-2.5">
            {/* License Code Switch Button */}
            {LICENSE_GATE_ENABLED && (
              <button
                type="button"
                onClick={onChangeLicenseCode}
                className="inline-flex items-center gap-2 px-3.5 py-2.5 text-xs sm:text-sm font-bold text-slate-100 bg-slate-800/90 hover:bg-slate-700 rounded-xl shadow-md border border-slate-500/50 transition-all cursor-pointer whitespace-nowrap"
                title="Lisans kodunu değiştir"
              >
                <KeyRound className="w-4 h-4 text-amber-300" />
                <span>Kodu Değiştir</span>
              </button>
            )}

            {/* Backup & Restore System Trigger */}
            <button
              type="button"
              onClick={() => setIsBackupModalOpen(true)}
              className="inline-flex items-center gap-2 px-3.5 py-2.5 text-xs sm:text-sm font-bold text-white bg-gradient-to-r from-indigo-700 via-indigo-600 to-blue-700 hover:from-indigo-600 hover:to-blue-600 rounded-xl shadow-md border border-indigo-400/40 transition-all cursor-pointer whitespace-nowrap"
              title="Tüm ayarları, personelleri ve nöbet listesini tek bir JSON dosyası olarak yedekleyin veya geri yükleyin"
            >
              <Archive className="w-4 h-4 text-indigo-200" />
              <span>Yedekleme & Geri Yükleme</span>
            </button>

            <button
              type="button"
              onClick={handleRunRuleCheck}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-bold text-slate-950 bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-300 hover:to-amber-400 rounded-xl shadow-md shadow-amber-500/20 transition-all cursor-pointer whitespace-nowrap"
            >
              <ShieldCheck className="w-4 h-4 text-slate-950" />
              1. Kuralları Kontrol Et
            </button>

            <button
              type="button"
              onClick={handleGenerateSchedule}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs sm:text-sm font-bold text-white bg-gradient-to-r from-emerald-500 to-green-600 hover:from-emerald-400 hover:to-green-500 rounded-xl shadow-md shadow-emerald-600/30 border border-emerald-400/30 transition-all cursor-pointer whitespace-nowrap"
            >
              <Play className="w-4 h-4 fill-current" />
              2. Nöbet Listesini Oluştur
            </button>

            {scheduleResult?.success && (
              <>
                <button
                  type="button"
                  onClick={() => handleBalanceOvertime(0)}
                  className="inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-extrabold text-white bg-gradient-to-r from-slate-700 to-indigo-900 hover:from-slate-600 hover:to-indigo-800 rounded-xl shadow-md border border-indigo-400/30 transition-all cursor-pointer whitespace-nowrap"
                  title="Hiçbir nöbeti 12+12 bölmeden fazla mesaiyi eşit dağıtır (0 bölme)"
                >
                  <Scale className="w-3.5 h-3.5" />
                  Eşit Dağıt — Bölmeden
                </button>
                <button
                  type="button"
                  onClick={() => handleBalanceOvertime(1)}
                  className="inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-extrabold text-white bg-gradient-to-r from-violet-600 to-purple-700 hover:from-violet-500 hover:to-purple-600 rounded-xl shadow-md border border-purple-400/30 transition-all cursor-pointer whitespace-nowrap"
                  title="Gerekliyse en fazla 1 adet nöbeti 12+12 bölerek fazla mesaiyi eşit dağıtır"
                >
                  <Scale className="w-3.5 h-3.5" />
                  Eşit Dağıt — 1× 12+12
                </button>
                <button
                  type="button"
                  onClick={() => handleBalanceOvertime(2)}
                  className="inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-extrabold text-white bg-gradient-to-r from-fuchsia-600 to-purple-700 hover:from-fuchsia-500 hover:to-purple-600 rounded-xl shadow-md border border-fuchsia-400/30 transition-all cursor-pointer whitespace-nowrap"
                  title="Gerekliyse en fazla 2 adet nöbeti 12+12 bölerek fazla mesaiyi eşit dağıtır"
                >
                  <Scale className="w-3.5 h-3.5" />
                  Eşit Dağıt — 2× 12+12
                </button>
                <button
                  type="button"
                  onClick={handleBalanceWeekends}
                  className="inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-extrabold text-white bg-gradient-to-r from-amber-600 to-orange-600 hover:from-amber-500 hover:to-orange-500 rounded-xl shadow-md border border-amber-400/30 transition-all cursor-pointer whitespace-nowrap"
                  title="Kural ihlali olmadan Cumartesi ve Pazar nöbetlerini personellere eşit dağıtır"
                >
                  <CalendarRange className="w-3.5 h-3.5" />
                  Haftasonunu Eşit Dağıt
                </button>
                <button
                  type="button"
                  disabled={undoStack.length === 0}
                  onClick={handleUndoSchedule}
                  className="inline-flex items-center gap-1 px-2.5 py-2.5 text-xs font-bold text-slate-100 bg-slate-800/90 hover:bg-slate-700 rounded-xl shadow-md border border-slate-500/50 transition-all cursor-pointer whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed"
                  title={
                    undoStack.length > 0
                      ? `Geri Al: ${undoStack[undoStack.length - 1].label} (${undoStack.length})`
                      : 'Geri alınacak değişiklik yok'
                  }
                >
                  <Undo2 className="w-3.5 h-3.5" />
                  Geri Al{undoStack.length > 0 ? ` (${undoStack.length})` : ''}
                </button>
                <button
                  type="button"
                  disabled={redoStack.length === 0}
                  onClick={handleRedoSchedule}
                  className="inline-flex items-center gap-1 px-2.5 py-2.5 text-xs font-bold text-slate-100 bg-slate-800/90 hover:bg-slate-700 rounded-xl shadow-md border border-slate-500/50 transition-all cursor-pointer whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed"
                  title={
                    redoStack.length > 0
                      ? `İleri Al: ${redoStack[redoStack.length - 1].label} (${redoStack.length})`
                      : 'İleri alınacak değişiklik yok'
                  }
                >
                  <Redo2 className="w-3.5 h-3.5" />
                  İleri Al{redoStack.length > 0 ? ` (${redoStack.length})` : ''}
                </button>
                <button
                  type="button"
                  disabled={quickExporting !== 'NONE'}
                  onClick={handleQuickPdfExport}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-bold text-white bg-gradient-to-r from-sky-600 to-blue-700 hover:from-sky-500 hover:to-blue-600 rounded-xl shadow-md border border-sky-400/30 transition-all cursor-pointer whitespace-nowrap"
                >
                  <FileText className="w-4 h-4" />
                  {quickExporting === 'PDF' ? 'PDF İndiriliyor...' : 'PDF İndir (A4 Tek Sayfa)'}
                </button>
                <button
                  type="button"
                  disabled={quickExporting !== 'NONE'}
                  onClick={handleQuickExcelExport}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-bold text-white bg-gradient-to-r from-teal-600 to-emerald-700 hover:from-teal-500 hover:to-emerald-600 rounded-xl shadow-md border border-teal-400/30 transition-all cursor-pointer whitespace-nowrap"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  {quickExporting === 'EXCEL' ? 'Excel İndiriliyor...' : 'Excel İndir'}
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Single Unified Colorful Navigation Bar (No Redundant Stacked Boxes) */}
      <div className="bg-white border-b border-slate-200 px-6 py-3 shadow-sm">
        <div className="max-w-[1440px] mx-auto">
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
            {steps.map((st) => {
              const isActive = currentStep === st.index;
              const IconComp = st.icon;
              return (
                <button
                  key={st.index}
                  type="button"
                  onClick={() => setCurrentStep(st.index)}
                  className={`flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl border transition-all cursor-pointer ${
                    isActive ? st.activeClass : st.inactiveClass
                  }`}
                >
                  <IconComp
                    className={`w-4 h-4 shrink-0 ${
                      isActive ? 'text-white' : st.iconColor
                    }`}
                  />
                  <div className="text-left min-w-0">
                    <div className="text-xs font-bold leading-tight truncate">
                      {st.label}
                    </div>
                    <div
                      className={`text-[10px] font-mono tabular-nums leading-tight mt-0.5 truncate ${
                        isActive ? 'text-white/90' : 'text-slate-500'
                      }`}
                    >
                      {st.sub}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Main Content Container */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-6 py-6">
        {currentStep === 0 && (
          <StepMonthSettings
            settings={workspace.settings}
            onUpdateSettings={handleUpdateSettings}
            onResetEmptyMonth={handleResetEmptyMonth}
            onLoadDefaultSample={handleLoadDefaultSample}
            onNextStep={() => setCurrentStep(1)}
            onQuickGenerate={handleGenerateSchedule}
            onJumpToStep={(idx) => setCurrentStep(idx)}
            onOpenBackupModal={() => setIsBackupModalOpen(true)}
          />
        )}

        {currentStep === 1 && (
          <StepPersonnel
            settings={workspace.settings}
            personnel={workspace.personnel}
            onUpdatePersonnel={handleUpdatePersonnel}
            onPrevStep={() => setCurrentStep(0)}
            onNextStep={() => setCurrentStep(2)}
          />
        )}

        {currentStep === 2 && (
          <StepPreviousAndFixed
            settings={workspace.settings}
            personnel={workspace.personnel}
            previousDuties={workspace.previousDuties}
            fixedSRC={workspace.fixedSRC}
            onUpdatePreviousDuties={handleUpdatePreviousDuties}
            onUpdateFixedSRC={handleUpdateFixedSRC}
            onPrevStep={() => setCurrentStep(1)}
            onNextStep={() => setCurrentStep(3)}
          />
        )}

        {currentStep === 3 && (
          <StepLeavesAndTrainings
            settings={workspace.settings}
            personnel={workspace.personnel}
            leaves={workspace.leaves}
            trainings={workspace.trainings}
            onUpdateLeaves={handleUpdateLeaves}
            onUpdateTrainings={handleUpdateTrainings}
            onPrevStep={() => setCurrentStep(2)}
            onNextStep={() => setCurrentStep(4)}
          />
        )}

        {currentStep === 4 && (
          <StepPreferencesAndModels
            settings={workspace.settings}
            personnel={workspace.personnel}
            preferences={workspace.preferences}
            workModels={workspace.workModels}
            conflictPairs={workspace.conflictPairs}
            onUpdatePreferences={handleUpdatePreferences}
            onUpdateWorkModels={handleUpdateWorkModels}
            onUpdateConflictPairs={handleUpdateConflictPairs}
            onPrevStep={() => setCurrentStep(3)}
            onNextStep={() => {
              handleRunRuleCheck();
            }}
          />
        )}

        {currentStep === 5 && (
          <StepValidationAndGenerate
            data={workspace}
            hasCheckedRules={hasCheckedRules}
            validationIssues={validationIssues}
            generationFailedIssues={generationFailedIssues}
            onRunRuleCheck={handleRunRuleCheck}
            onGenerateSchedule={handleGenerateSchedule}
            onPrevStep={() => setCurrentStep(4)}
            onJumpToStep={(idx) => setCurrentStep(idx)}
          />
        )}

        {currentStep === 6 && (
          <StepScheduleResult
            data={workspace}
            result={scheduleResult}
            alternatives={scheduleAlternatives}
            activeAlternativeIndex={activeAlternativeIndex}
            isGeneratingMoreAlternatives={isGeneratingMoreAlts}
            alternativeStatusMessage={alternativeStatusMsg}
            onSelectAlternative={handleSelectAlternative}
            onGenerateMoreAlternatives={handleGenerateMoreAlternatives}
            overtimeBalanceFeedback={overtimeBalanceFeedback}
            weekendBalanceFeedback={weekendBalanceFeedback}
            onBalanceOvertime={handleBalanceOvertime}
            onBalanceWeekends={handleBalanceWeekends}
            onUpdateOvertimeBalanceScope={handleUpdateOvertimeBalanceScope}
            onManualUpdateAssignments={handleManualUpdateAssignments}
            canUndoSchedule={undoStack.length > 0}
            canRedoSchedule={redoStack.length > 0}
            undoCount={undoStack.length}
            redoCount={redoStack.length}
            lastUndoLabel={undoStack[undoStack.length - 1]?.label}
            lastRedoLabel={redoStack[redoStack.length - 1]?.label}
            onUndoSchedule={handleUndoSchedule}
            onRedoSchedule={handleRedoSchedule}
            onRegenerate={handleGenerateSchedule}
            onBackToValidation={() => setCurrentStep(5)}
          />
        )}

        {currentStep === 7 && <StepFeedback />}
      </main>

      {/* Footer */}
      <footer className="bg-slate-900 text-slate-400 border-t border-slate-800 px-6 py-4 mt-12">
        <div className="max-w-[1440px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2.5">
            <img
              src={appLogo}
              alt="112 Nöbet"
              className="w-7 h-7 object-contain rounded-md select-none shrink-0"
              draggable={false}
            />
            <span className="font-semibold text-slate-200">
              Bursa 112 ASHİ Nöbet — Ulus Nokta Katkılarıyla...
            </span>
          </div>
          <span>
            112 Acil Sağlık Hizmetleri Kısıt Tabanlı Aylık Çizelgeleme ve Doğrulama Sistemi
          </span>
        </div>
      </footer>

      {/* Dismissible Updates Modal (shown only on initial load / page refresh when unread) */}
      <UpdatesModal
        isOpen={isUpdatesModalOpen}
        onClose={() => setIsUpdatesModalOpen(false)}
        onMarkAsRead={handleMarkUpdatesRead}
      />

      {/* Comprehensive Backup & Restore Modal */}
      <BackupRestoreModal
        isOpen={isBackupModalOpen}
        onClose={() => setIsBackupModalOpen(false)}
        workspace={workspace}
        scheduleResult={scheduleResult}
        baseScheduleResult={baseScheduleResult}
        overtimeBalanceFeedback={overtimeBalanceFeedback}
        currentStep={currentStep}
        onRestoreData={handleRestoreData}
      />
    </div>
  );
}

type AppLicenseState = LicenseGateMode | 'OPEN';

export default function App() {
  const [licenseCode, setLicenseCode] = useState<string>(() => getStoredLicenseCode());
  const [licenseState, setLicenseState] = useState<AppLicenseState>(() => {
    if (!LICENSE_GATE_ENABLED) return 'OPEN';
    return getStoredLicenseCode() ? 'CHECKING' : 'ENTER_CODE';
  });
  const abortRef = useRef<AbortController | null>(null);

  const runLicenseCheck = useCallback(async (rawCode: string) => {
    if (!LICENSE_GATE_ENABLED) {
      setLicenseState('OPEN');
      return;
    }
    const trimmed = rawCode.trim();
    if (!trimmed) {
      setLicenseState('ENTER_CODE');
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLicenseState('CHECKING');
    try {
      const result = await verifyLicenseCode(trimmed, controller.signal);
      if (controller.signal.aborted) return;
      setLicenseState(result);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      setLicenseState('LOCKED');
    }
  }, []);

  // Always validate the stored license code whenever the app opens (when enabled)
  useEffect(() => {
    if (!LICENSE_GATE_ENABLED) {
      setLicenseState('OPEN');
      return;
    }
    const saved = getStoredLicenseCode();
    if (saved) {
      setLicenseCode(saved);
      void runLicenseCheck(saved);
    } else {
      setLicenseState('ENTER_CODE');
    }
    return () => {
      abortRef.current?.abort();
    };
  }, [runLicenseCheck]);

  const handleSubmitLicenseCode = (newCode: string) => {
    const trimmed = newCode.trim();
    if (!trimmed) return;
    saveStoredLicenseCode(trimmed);
    setLicenseCode(trimmed);
    void runLicenseCheck(trimmed);
  };

  const handleRetryLicenseCheck = () => {
    const codeToCheck = licenseCode || getStoredLicenseCode();
    if (!codeToCheck) {
      setLicenseState('ENTER_CODE');
      return;
    }
    void runLicenseCheck(codeToCheck);
  };

  const handleChangeLicenseCode = () => {
    abortRef.current?.abort();
    setLicenseState('ENTER_CODE');
  };

  if (LICENSE_GATE_ENABLED && licenseState !== 'OPEN') {
    return (
      <LicenseGate
        mode={licenseState}
        currentCode={licenseCode}
        onSubmitCode={handleSubmitLicenseCode}
        onRetry={handleRetryLicenseCheck}
        onRequestChangeCode={handleChangeLicenseCode}
      />
    );
  }

  return <SchedulerApp onChangeLicenseCode={handleChangeLicenseCode} />;
}
