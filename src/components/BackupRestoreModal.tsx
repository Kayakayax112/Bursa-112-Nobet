import React, { useState, useEffect } from 'react';
import appLogo from '../assets/logo.png';
import {
  Archive,
  Download,
  Upload,
  CheckCircle2,
  AlertTriangle,
  RotateCcw,
  Clock,
  ShieldCheck,
  FileText,
  Calendar,
  Users,
  X,
  HardDrive,
  Info,
  Check,
} from 'lucide-react';
import {
  StationWorkspaceData,
  ScheduleResult,
  OvertimeBalanceResult,
} from '../types/models';
import {
  createBackupPackage,
  exportBackupToFile,
  importBackupFromFile,
  validateBackupContent,
  createSafetyBackup,
  getLatestSafetyBackup,
  getLastBackupMeta,
  LastBackupInfo,
  ValidationResult,
  BackupPackage,
  SafetyBackupRecord,
} from '../services/backupService';

interface BackupRestoreModalProps {
  isOpen: boolean;
  onClose: () => void;
  workspace: StationWorkspaceData;
  scheduleResult: ScheduleResult | null;
  baseScheduleResult: ScheduleResult | null;
  overtimeBalanceFeedback: OvertimeBalanceResult | null;
  currentStep: number;
  onRestoreData: (pkg: BackupPackage) => void;
}

export const BackupRestoreModal: React.FC<BackupRestoreModalProps> = ({
  isOpen,
  onClose,
  workspace,
  scheduleResult,
  baseScheduleResult,
  overtimeBalanceFeedback,
  currentStep,
  onRestoreData,
}) => {
  const [lastBackup, setLastBackup] = useState<LastBackupInfo | null>(() => getLastBackupMeta());
  const [safetyBackup, setSafetyBackup] = useState<SafetyBackupRecord | null>(() =>
    getLatestSafetyBackup()
  );
  const [isExporting, setIsExporting] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [importValidation, setImportValidation] = useState<ValidationResult | null>(null);
  const [importedFileName, setImportedFileName] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'SUCCESS' | 'ERROR' | 'INFO';
    title: string;
    message: string;
  } | null>(null);

  useEffect(() => {
    if (isOpen) {
      setLastBackup(getLastBackupMeta());
      setSafetyBackup(getLatestSafetyBackup());
      setImportValidation(null);
      setImportedFileName(null);
      setFeedback(null);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleExportBackup = async () => {
    try {
      setIsExporting(true);
      setFeedback(null);
      const pkg = createBackupPackage(
        workspace,
        scheduleResult,
        baseScheduleResult,
        overtimeBalanceFeedback,
        currentStep
      );
      const res = await exportBackupToFile(pkg);

      if (res.canceled) {
        setIsExporting(false);
        return;
      }

      if (res.success) {
        setLastBackup(getLastBackupMeta());
        setFeedback({
          type: 'SUCCESS',
          title: 'Tam Yedekleme Başarılı!',
          message: `Uygulama verileri "${res.fileName || 'UlusNobet-Yedek.json'}" dosyasına UTF-8 formatında kaydedildi (${workspace.personnel.length} personel, ${workspace.leaves.length} yıllık izin, ${workspace.trainings.length} eğitim, ${workspace.fixedSRC.length} sabit SRC, ${workspace.preferences.length} özel istek).`,
        });
      } else {
        setFeedback({
          type: 'ERROR',
          title: 'Yedekleme Başarısız Oldu',
          message: res.error || 'Yedek dosyası kaydedilemedi.',
        });
      }
    } catch (err: any) {
      setFeedback({
        type: 'ERROR',
        title: 'Beklenmeyen Hata',
        message: err?.message || 'Yedek alınırken bir hata oluştu.',
      });
    } finally {
      setIsExporting(false);
    }
  };

  const handleSelectFileToRestore = async () => {
    try {
      setIsImporting(true);
      setFeedback(null);
      setImportValidation(null);
      setImportedFileName(null);

      const res = await importBackupFromFile();

      if (res.canceled) {
        setIsImporting(false);
        return;
      }

      if (!res.success || !res.content) {
        setFeedback({
          type: 'ERROR',
          title: 'Dosya Açılamadı',
          message: res.error || 'Yedek dosyası okunamadı.',
        });
        setIsImporting(false);
        return;
      }

      setImportedFileName(res.fileName || 'Secilen-Yedek.json');
      const validation = validateBackupContent(res.content);
      setImportValidation(validation);

      if (!validation.valid) {
        setFeedback({
          type: 'ERROR',
          title: 'Geçersiz veya Uyumsuz Yedek Dosyası',
          message:
            validation.errorMessage ||
            'Dosya içeriği Bursa 112 ASHİ Nöbet şemasıyla uyumlu değil. Mevcut verileriniz korunmuştur.',
        });
      }
    } catch (err: any) {
      setFeedback({
        type: 'ERROR',
        title: 'Dosya Okuma Hatası',
        message: err?.message || 'Yedek dosyası doğrulanırken bir hata oluştu.',
      });
    } finally {
      setIsImporting(false);
    }
  };

  const handleConfirmRestore = () => {
    if (!importValidation || !importValidation.valid || !importValidation.parsedPackage) {
      return;
    }

    try {
      // 1. Create an automatic safety backup of current workspace & schedule before overwriting
      const safetyRec = createSafetyBackup(
        workspace,
        scheduleResult,
        baseScheduleResult,
        overtimeBalanceFeedback,
        `Geri yükleme öncesi otomatik güvenlik yedeği (${importedFileName || 'yedek'})`
      );
      setSafetyBackup(safetyRec);

      // 2. Apply the restored data to the app
      onRestoreData(importValidation.parsedPackage);

      setFeedback({
        type: 'SUCCESS',
        title: 'Yedekten Geri Yükleme Başarılı!',
        message: `Tüm veriler, yıllık izinler (${importValidation.summary?.leavesCount || 0} izin), eğitimler (${importValidation.summary?.trainingsCount || 0} eğitim), sabit görevler, özel istekler ve nöbet listesi başarıyla geri yüklendi (${importValidation.summary?.monthName || 'Dönem'}, ${importValidation.summary?.personnelCount || 0} Personel).`,
      });

      // Clear the pending validation box
      setImportValidation(null);
      setImportedFileName(null);
    } catch (err: any) {
      setFeedback({
        type: 'ERROR',
        title: 'Geri Yükleme Sırasında Hata Oluştu',
        message: err?.message || 'Veriler geri yüklenemedi. Mevcut verileriniz korundu.',
      });
    }
  };

  const handleCancelRestore = () => {
    setImportValidation(null);
    setImportedFileName(null);
    setFeedback({
      type: 'INFO',
      title: 'İşlem İptal Edildi',
      message: 'Geri yükleme onaylanmadı. Mevcut verilerinizde hiçbir değişiklik yapılmadı.',
    });
  };

  const handleRevertSafetyBackup = () => {
    if (!safetyBackup || !safetyBackup.pkg) return;

    try {
      const revalidated = validateBackupContent(JSON.stringify(safetyBackup.pkg));
      onRestoreData(revalidated.valid && revalidated.parsedPackage ? revalidated.parsedPackage : safetyBackup.pkg);
      setFeedback({
        type: 'SUCCESS',
        title: 'Önceki Duruma Başarıyla Dönüldü!',
        message: `Otomatik güvenlik yedeği (${safetyBackup.formattedDate}) geri yüklendi.`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'ERROR',
        title: 'Geri Alma Başarısız',
        message: err?.message || 'Güvenlik yedeği uygulanamadı.',
      });
    }
  };

  const hasSchedule = Boolean(scheduleResult && scheduleResult.assignments && scheduleResult.assignments.length > 0);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in duration-150">
      <div className="bg-white rounded-2xl shadow-2xl border-2 border-indigo-400 max-w-3xl w-full max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="p-5 border-b border-slate-200 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span className="p-0.5 rounded-xl bg-white shadow-md flex items-center justify-center w-11 h-11 overflow-hidden shrink-0">
              <img
                src={appLogo}
                alt="112 Logo"
                className="w-full h-full object-contain"
              />
            </span>
            <div>
              <h2 className="text-base sm:text-lg font-extrabold tracking-tight">
                Yedekleme ve Geri Yükleme Sistemi
              </h2>
              <p className="text-xs text-indigo-200 mt-0.5">
                Bursa 112 ASHİ Nöbet · Ulus Nokta Katkılarıyla... · Taşınabilir Veri Yönetimi
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg bg-slate-800 text-slate-300 hover:text-white hover:bg-slate-700 transition-colors cursor-pointer"
            title="Kapat"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 overflow-y-auto space-y-6 max-h-[calc(92vh-140px)]">
          {/* Feedback Banner */}
          {feedback && (
            <div
              className={`p-4 rounded-xl border-2 flex items-start gap-3 transition-all ${
                feedback.type === 'SUCCESS'
                  ? 'bg-emerald-50 border-emerald-400 text-emerald-950'
                  : feedback.type === 'ERROR'
                  ? 'bg-rose-50 border-rose-400 text-rose-950'
                  : 'bg-indigo-50 border-indigo-300 text-indigo-950'
              }`}
            >
              {feedback.type === 'SUCCESS' ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
              ) : feedback.type === 'ERROR' ? (
                <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
              ) : (
                <Info className="w-5 h-5 text-indigo-600 shrink-0 mt-0.5" />
              )}
              <div className="flex-1 min-w-0">
                <div className="text-xs font-extrabold">{feedback.title}</div>
                <div className="text-xs mt-0.5 leading-relaxed">{feedback.message}</div>
              </div>
              <button
                type="button"
                onClick={() => setFeedback(null)}
                className="text-slate-400 hover:text-slate-600 p-0.5"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Pending Restore Confirmation Box */}
          {importValidation && importValidation.valid && importValidation.summary && (
            <div className="p-5 bg-gradient-to-br from-amber-50 to-orange-50 border-2 border-amber-400 rounded-2xl shadow-md space-y-4 animate-in fade-in zoom-in-95 duration-150">
              <div className="flex items-center gap-2.5 text-amber-950 font-extrabold text-sm border-b border-amber-200 pb-3">
                <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0" />
                <span>Yedek Dosyası Doğrulandı — Geri Yükleme Onayı</span>
              </div>

              <div className="text-xs text-amber-950/90 leading-relaxed">
                <strong className="text-amber-900 font-bold">&quot;{importedFileName}&quot;</strong> dosyası geçerli ve güvenli bir Bursa 112 ASHİ Nöbet yedeğidir. Dosya içindeki tüm kayıtların özeti aşağıdadır:
              </div>

              {/* Summary Stats Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                <div className="p-2.5 rounded-xl bg-white/90 border border-amber-200">
                  <div className="text-[10px] font-bold text-slate-500 uppercase">Dönem & Hedef</div>
                  <div className="text-xs font-extrabold text-slate-900 mt-0.5">
                    {importValidation.summary.monthName}
                  </div>
                  <div className="text-[10px] text-slate-500">{importValidation.summary.requiredHours} Saat Hedef</div>
                </div>

                <div className="p-2.5 rounded-xl bg-white/90 border border-amber-200">
                  <div className="text-[10px] font-bold text-slate-500 uppercase">Personel Havuzu</div>
                  <div className="text-xs font-extrabold text-slate-900 mt-0.5">
                    {importValidation.summary.personnelCount} Kişi
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {importValidation.summary.aabtCount} AABT · {importValidation.summary.attCount} ATT
                  </div>
                </div>

                <div className="p-2.5 rounded-xl bg-white/90 border border-amber-200">
                  <div className="text-[10px] font-bold text-slate-500 uppercase">Yıllık İzin & Eğitim</div>
                  <div className="text-xs font-extrabold text-teal-900 mt-0.5">
                    {importValidation.summary.leavesCount} Yıllık İzin
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {importValidation.summary.trainingsCount} Eğitim Kaydı
                  </div>
                </div>

                <div className="p-2.5 rounded-xl bg-white/90 border border-amber-200">
                  <div className="text-[10px] font-bold text-slate-500 uppercase">Sabit SRC & Önceki Ay</div>
                  <div className="text-xs font-extrabold text-slate-900 mt-0.5">
                    {importValidation.summary.fixedSrcCount} Sabit SRC
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {importValidation.summary.previousDutiesCount} Önceki Ay Nöbeti
                  </div>
                </div>

                <div className="p-2.5 rounded-xl bg-white/90 border border-amber-200">
                  <div className="text-[10px] font-bold text-slate-500 uppercase">Özel İstek & Sabit Görev</div>
                  <div className="text-xs font-extrabold text-slate-900 mt-0.5">
                    {importValidation.summary.preferencesCount} Özel İstek
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {importValidation.summary.workModelsCount} Sabit E.S./YSP · {importValidation.summary.conflictPairsCount} Çakışan Çift
                  </div>
                </div>

                <div className="p-2.5 rounded-xl bg-white/90 border border-amber-200">
                  <div className="text-[10px] font-bold text-slate-500 uppercase">Nöbet Listesi</div>
                  <div className="text-xs font-extrabold text-slate-900 mt-0.5">
                    {importValidation.summary.hasSchedule
                      ? `${importValidation.summary.assignmentCount} Gün Hazır`
                      : 'Taslak Yok'}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {importValidation.summary.hasSchedule ? 'Tam Dağıtılmış' : 'Kısıtlar Hazır'}
                  </div>
                </div>
              </div>

              {/* Warning note */}
              <div className="p-3 rounded-xl bg-amber-100/80 border border-amber-300 text-xs text-amber-950 font-medium flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <strong>ÖNEMLİ UYARI:</strong> Geri yüklemeyi onayladığınızda mevcut çalışma alanınız bu yedeğin verileriyle güncellenecektir. Güvenliğiniz için mevcut durumunuzun <strong>otomatik güvenlik yedeği</strong> alınacaktır.
                </div>
              </div>

              {/* Actions */}
              <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={handleCancelRestore}
                  className="px-4 py-2.5 text-xs font-bold text-slate-700 bg-white border border-slate-300 rounded-xl hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  Vazgeç / İptal Et
                </button>
                <button
                  type="button"
                  onClick={handleConfirmRestore}
                  className="px-5 py-2.5 text-xs font-extrabold text-white bg-gradient-to-r from-emerald-600 to-green-600 hover:from-emerald-500 hover:to-green-500 rounded-xl shadow-md transition-all cursor-pointer flex items-center gap-2"
                >
                  <Check className="w-4 h-4" />
                  <span>Evet, Yedeği Geri Yükle</span>
                </button>
              </div>
            </div>
          )}

          {/* Grid of Main Actions: Tam Yedek Al & Yedekten Geri Yükle */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {/* Action 1: Tam Yedek Al */}
            <div className="p-5 rounded-2xl border-2 border-indigo-200 bg-gradient-to-b from-indigo-50/60 to-white flex flex-col justify-between shadow-xs">
              <div>
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-md shadow-indigo-600/25">
                    <Download className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-900">
                      1. Tam Yedek Al (Dışa Aktar)
                    </h3>
                    <p className="text-[11px] text-slate-600">
                      Tüm personel, yıllık izinler, eğitimler, özel istekler ve hazır nöbet listesini tek JSON dosyasına aktarır.
                    </p>
                  </div>
                </div>

                <div className="mt-4 p-3 rounded-xl bg-white border border-indigo-100 text-xs space-y-1.5 font-mono tabular-nums">
                  <div className="flex items-center justify-between text-slate-700">
                    <span className="text-[11px] text-slate-500 font-sans">Seçili Dönem:</span>
                    <span className="font-bold">{workspace.settings.month}/{workspace.settings.year} ({workspace.settings.requiredHours}s)</span>
                  </div>
                  <div className="flex items-center justify-between text-slate-700">
                    <span className="text-[11px] text-slate-500 font-sans">Personel Havuzu:</span>
                    <span className="font-bold">{workspace.personnel.length} Personel</span>
                  </div>
                  <div className="flex items-center justify-between text-slate-700">
                    <span className="text-[11px] text-slate-500 font-sans">Yıllık İzin / Eğitim:</span>
                    <span className="font-bold text-teal-800">
                      {workspace.leaves.length} Yıllık İzin · {workspace.trainings.length} Eğitim
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-slate-700">
                    <span className="text-[11px] text-slate-500 font-sans">Sabit SRC / Önceki Ay:</span>
                    <span className="font-bold">
                      {workspace.fixedSRC.length} Sabit SRC · {workspace.previousDuties.length} Önceki Ay
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-slate-700">
                    <span className="text-[11px] text-slate-500 font-sans">Özel İstek / Sabit E.S.-YSP:</span>
                    <span className="font-bold">
                      {workspace.preferences.length} İstek · {workspace.workModels.length} Sabit · {workspace.conflictPairs.length} Çift
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-slate-700">
                    <span className="text-[11px] text-slate-500 font-sans">Nöbet Listesi:</span>
                    <span className={`font-bold ${hasSchedule ? 'text-emerald-700' : 'text-slate-500'}`}>
                      {hasSchedule ? `${scheduleResult?.assignments.length} Gün Hazır` : 'Oluşturulmadı'}
                    </span>
                  </div>
                </div>

                {lastBackup && (
                  <div className="mt-3 text-[11px] text-slate-600 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                    <span>
                      Son Yedekleme: <strong>{lastBackup.formattedDate}</strong>
                    </span>
                  </div>
                )}
              </div>

              <div className="mt-5">
                <button
                  type="button"
                  disabled={isExporting}
                  onClick={handleExportBackup}
                  className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-xs sm:text-sm font-extrabold text-white bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-500 hover:to-blue-500 rounded-xl shadow-md shadow-indigo-600/30 transition-all cursor-pointer whitespace-nowrap disabled:opacity-50"
                >
                  <Download className="w-4 h-4" />
                  <span>{isExporting ? 'Yedek Paketleniyor...' : 'Tam Yedek Dosyasını İndir (.json)'}</span>
                </button>
              </div>
            </div>

            {/* Action 2: Yedekten Geri Yükle */}
            <div className="p-5 rounded-2xl border-2 border-emerald-200 bg-gradient-to-b from-emerald-50/60 to-white flex flex-col justify-between shadow-xs">
              <div>
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shadow-md shadow-emerald-600/25">
                    <Upload className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-900">
                      2. Yedekten Geri Yükle (İçe Aktar)
                    </h3>
                    <p className="text-[11px] text-slate-600">
                      Bilgisayarınızdaki daha önce alınmış bir JSON yedek dosyasını seçip yükleyin.
                    </p>
                  </div>
                </div>

                <div className="mt-4 p-3 rounded-xl bg-white border border-emerald-100 text-xs text-slate-600 space-y-2">
                  <div className="flex items-start gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                    <span>Dosya içeriği ve şema sürümü otomatik doğrulanır.</span>
                  </div>
                  <div className="flex items-start gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                    <span>Geri yüklemeden önce mevcut verilerin otomatik güvenlik yedeği alınır.</span>
                  </div>
                  <div className="flex items-start gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                    <span>Hatalı dosyalarda mevcut çalışma alanınız kesinlikle bozulmaz.</span>
                  </div>
                </div>
              </div>

              <div className="mt-5">
                <button
                  type="button"
                  disabled={isImporting}
                  onClick={handleSelectFileToRestore}
                  className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-xs sm:text-sm font-extrabold text-white bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 rounded-xl shadow-md shadow-emerald-600/30 transition-all cursor-pointer whitespace-nowrap disabled:opacity-50"
                >
                  <Upload className="w-4 h-4" />
                  <span>{isImporting ? 'Dosya Okunuyor...' : 'Yedek Dosyası Seç (.json)'}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Section: Automatic Safety Backup & Undo Rollback */}
          {safetyBackup && (
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs">
              <div className="flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
                <div>
                  <div className="font-extrabold text-slate-900">
                    Otomatik Güvenlik Yedeği Mevcut
                  </div>
                  <div className="text-[11px] text-slate-600 mt-0.5">
                    Son işlem öncesi durum: <strong>{safetyBackup.formattedDate}</strong> ({safetyBackup.pkg.meta.monthName}, {safetyBackup.pkg.meta.personnelCount} Personel).
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={handleRevertSafetyBackup}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-indigo-900 bg-indigo-100 border border-indigo-300 rounded-xl hover:bg-indigo-200 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                title="Geri yükleme öncesindeki orijinal duruma geri dön"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Önceki Duruma Geri Dön</span>
              </button>
            </div>
          )}

          {/* Technical Info Box */}
          <div className="p-4 rounded-xl border border-slate-200 bg-white text-xs text-slate-500 space-y-1">
            <div className="font-bold text-slate-700 flex items-center gap-1.5">
              <HardDrive className="w-3.5 h-3.5 text-slate-500" />
              <span>Taşınabilir EXE ve Veri Güvenliği Hakkında Bilgi:</span>
            </div>
            <p className="text-[11px] leading-relaxed">
              Bu uygulama Windows üzerinde kurulum gerektirmeden çalışan bir <strong>Portable EXE</strong> olarak veya tarayıcıda çalışabilir. Başka bir bilgisayara geçtiğinizde sadece aldığınız <code>.json</code> yedek dosyasını yanınıza almanız yeterlidir; yedeği yüklediğinizde nöbetleriniz, personelleriniz ve tüm ayarlarınız eksiksiz geri gelir.
            </p>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="p-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between">
          <div className="text-[11px] text-slate-500 font-mono">
            Bursa 112 ASHİ Nöbet v1.0.0 · UTF-8 JSON Standardı
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2.5 rounded-xl text-xs font-extrabold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 transition-colors cursor-pointer"
          >
            Kapat
          </button>
        </div>
      </div>
    </div>
  );
};
