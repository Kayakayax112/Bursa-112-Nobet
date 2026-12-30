import React, { useState } from 'react';
import {
  formatDateTR,
  formatMonthYearTR,
  formatRequiredHoursBreakdown,
  getDaysInMonth,
  getDualWorkerDriverMonthStats,
  getPreviousMonthInfo,
  getTurkishOfficialHolidaysInMonth,
  getWorkerDriver2DisplayName,
  getWorkerDriverDisplayName,
  getWorkerDriverMode,
  getWorkerDriverMonthStats,
  isWorkerDriverAllowedOnHoliday,
  makeDateStr,
  MonthlySettings,
  OvertimeBalanceScope,
  TURKISH_MONTHS,
} from '../types/models';
import {
  Calendar,
  Clock,
  RotateCcw,
  Database,
  Play,
  Users,
  Pin,
  Palmtree,
  HeartHandshake,
  ShieldCheck,
  Sparkles,
  Archive,
  Scale,
  CheckCircle2,
  Truck,
  CalendarOff,
} from 'lucide-react';

interface StepMonthSettingsProps {
  settings: MonthlySettings;
  onUpdateSettings: (next: MonthlySettings) => void;
  onResetEmptyMonth: () => void;
  onLoadDefaultSample: () => void;
  onNextStep: () => void;
  onQuickGenerate: () => void;
  onJumpToStep: (stepIndex: number) => void;
  onOpenBackupModal?: () => void;
}

export const StepMonthSettings: React.FC<StepMonthSettingsProps> = ({
  settings,
  onUpdateSettings,
  onResetEmptyMonth,
  onLoadDefaultSample,
  onNextStep,
  onQuickGenerate,
  onJumpToStep,
  onOpenBackupModal,
}) => {
  const [confirmAction, setConfirmAction] = useState<'NONE' | 'EMPTY' | 'SAMPLE'>('NONE');

  const daysCount = getDaysInMonth(settings.year, settings.month);
  const firstDayStr = makeDateStr(settings.year, settings.month, 1);
  const lastDayStr = makeDateStr(settings.year, settings.month, daysCount);
  const { prevYear, prevMonth, daysInPrevMonth } = getPreviousMonthInfo(
    settings.year,
    settings.month
  );
  const prevLastDayStr = makeDateStr(prevYear, prevMonth, daysInPrevMonth);
  const workerDriverStats = getWorkerDriverMonthStats(settings.year, settings.month, settings);
  const dualWorkerDriverStats = getDualWorkerDriverMonthStats(settings.year, settings.month, settings);
  const workerDriverEnabled = Boolean(settings.workerDriverEnabled);
  const workerDriverMode = getWorkerDriverMode(settings);
  const isDualWorkerMode = workerDriverMode === 'DUAL_12H_MON_TUE_THU_FRI';
  const workerDriverCompleteTo24 = settings.workerDriverCompleteTo24 !== false;
  const workerDriverFirstDayShift: 1 | 2 = settings.workerDriverFirstDayShift === 2 ? 2 : 1;
  const allowedHolidays = Array.isArray(settings.workerDriverAllowedHolidays)
    ? settings.workerDriverAllowedHolidays
    : [];
  const monthHolidays = getTurkishOfficialHolidaysInMonth(settings.year, settings.month);
  const relevantHolidays = monthHolidays.filter((h) =>
    isDualWorkerMode ? h.isDualWorkerScheduleDay : !h.isSunday
  );
  const otherHolidays = monthHolidays.filter((h) =>
    isDualWorkerMode ? !h.isDualWorkerScheduleDay : h.isSunday
  );

  const setHolidayAllowed = (dateStr: string, allowed: boolean) => {
    const nextSet = new Set(allowedHolidays);
    if (allowed) nextSet.add(dateStr);
    else nextSet.delete(dateStr);
    onUpdateSettings({
      ...settings,
      workerDriverAllowedHolidays: Array.from(nextSet).sort(),
    });
  };

  const setAllRelevantHolidaysAllowed = (allowed: boolean) => {
    const nextSet = new Set(allowedHolidays);
    for (const h of relevantHolidays) {
      if (allowed) nextSet.add(h.date);
      else nextSet.delete(h.date);
    }
    onUpdateSettings({
      ...settings,
      workerDriverAllowedHolidays: Array.from(nextSet).sort(),
    });
  };

  const formatHolidayShortName = (name: string, shortDateLabel: string): string => {
    if (name.startsWith(shortDateLabel)) {
      const stripped = name.slice(shortDateLabel.length).trim();
      if (stripped) return stripped;
    }
    return name;
  };

  const years = [2025, 2026, 2027, 2028, 2029, 2030];
  const commonHourPresets = [160, 168, 176, 184, 192];

  const handleYearChange = (newYear: number) => {
    onUpdateSettings({ ...settings, year: newYear });
  };

  const handleMonthChange = (newMonth: number) => {
    onUpdateSettings({ ...settings, month: newMonth });
  };

  const handleHoursChange = (newHours: number) => {
    const valid = Math.max(24, Math.min(360, newHours || 0));
    onUpdateSettings({ ...settings, requiredHours: valid });
  };

  return (
    <div className="space-y-6">
      {/* Section 1: Month & Year Selection */}
      <section className="bg-white border-2 border-indigo-100 rounded-2xl p-6 shadow-sm">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 pb-5 border-b border-slate-200">
          <div className="flex items-start gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 text-white flex items-center justify-center shadow-md shadow-indigo-500/20 shrink-0">
              <Calendar className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                1. Tek Aylık Nöbet Dönemi Seçimi
              </h2>
              <p className="text-sm text-slate-600 mt-0.5">
                Nöbet listesi oluşturulacak yıl ve ayı seçin. Sistem seçilen ayın gün sayısını (28, 29, 30 veya 31 gün) otomatik hesaplar.
              </p>
            </div>
          </div>
          <div className="px-4 py-2.5 rounded-xl bg-indigo-50 border border-indigo-200 text-right font-mono tabular-nums">
            <div className="text-[11px] font-bold text-indigo-700 uppercase">SEÇİLEN DÖNEM</div>
            <div className="text-base font-extrabold text-indigo-950">
              {formatMonthYearTR(settings.year, settings.month, true)} · {daysCount} GÜN
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mt-6">
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-indigo-900 mb-2.5">
              Yıl Seçimi
            </label>
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
              {years.map((y) => {
                const isSelected = settings.year === y;
                return (
                  <button
                    key={y}
                    type="button"
                    onClick={() => handleYearChange(y)}
                    className={`py-3 px-3 text-sm font-mono tabular-nums font-bold rounded-xl border transition-all cursor-pointer whitespace-nowrap ${
                      isSelected
                        ? 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white border-indigo-700 shadow-md shadow-indigo-500/25'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-indigo-50 hover:border-indigo-300 hover:text-indigo-900'
                    }`}
                  >
                    {y}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-indigo-900 mb-2.5">
              Ay Seçimi
            </label>
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
              {TURKISH_MONTHS.map((mName, idx) => {
                const mNum = idx + 1;
                const dCount = getDaysInMonth(settings.year, mNum);
                const isSelected = settings.month === mNum;
                return (
                  <button
                    key={mNum}
                    type="button"
                    onClick={() => handleMonthChange(mNum)}
                    className={`py-2.5 px-3 text-left rounded-xl border transition-all cursor-pointer whitespace-nowrap ${
                      isSelected
                        ? 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white border-indigo-700 shadow-md shadow-indigo-500/25'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-indigo-50 hover:border-indigo-300'
                    }`}
                  >
                    <div className="text-xs font-bold">{mName}</div>
                    <div
                      className={`text-[11px] font-mono tabular-nums font-semibold ${
                        isSelected ? 'text-indigo-100' : 'text-slate-500'
                      }`}
                    >
                      {dCount} gün
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="mt-6 pt-5 border-t border-slate-100 grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
          <div className="p-4 bg-blue-50/70 rounded-xl border border-blue-200">
            <div className="text-xs font-bold text-blue-800 uppercase">Çıktı Tarih Aralığı</div>
            <div className="font-mono tabular-nums font-extrabold text-blue-950 mt-1">
              {formatDateTR(firstDayStr)} – {formatDateTR(lastDayStr)}
            </div>
            <div className="text-xs text-blue-800/80 mt-1">
              PDF ve Excel çıktılarında yalnızca seçilen bu ay gösterilir.
            </div>
          </div>

          <div className="p-4 bg-amber-50/70 rounded-xl border border-amber-200">
            <div className="text-xs font-bold text-amber-800 uppercase">Önceki Ay Referans Günü</div>
            <div className="font-mono tabular-nums font-extrabold text-amber-950 mt-1">
              {formatDateTR(prevLastDayStr)}
            </div>
            <div className="text-xs text-amber-800/80 mt-1">
              Dinlenme ve günaşırı hesabına dahil edilir, çıktıda yer almaz.
            </div>
          </div>

          <div className="p-4 bg-emerald-50/70 rounded-xl border border-emerald-200">
            <div className="text-xs font-bold text-emerald-800 uppercase">Günlük Ekip İhtiyacı</div>
            <div className="font-mono tabular-nums font-extrabold text-emerald-950 mt-1">
              1 E.S. · 1 YSP · 1 SRC (24 Saat)
            </div>
            <div className="text-xs text-emerald-800/80 mt-1">
              Toplam {daysCount * 3 * 24} personel-saat/ay görev hacmi.
            </div>
          </div>
        </div>

        {workerDriverEnabled && relevantHolidays.length > 0 && (
          <div className="mt-4 p-3.5 bg-amber-50 border-2 border-amber-300 rounded-xl flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
            <div className="flex items-start sm:items-center gap-2.5 text-xs font-semibold text-amber-950">
              <CalendarOff className="w-4 h-4 text-amber-600 shrink-0 mt-0.5 sm:mt-0" />
              <span>
                Bu ayda <strong>{relevantHolidays.length} resmi tatil/bayram</strong> bulunuyor (
                {relevantHolidays.map((h) => h.shortDateLabel).join(', ')}). Varsayılan olarak işçi sürücü bu günlerde çalışmaz; dilerseniz aşağıdan tek tek değiştirebilirsiniz.
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                document
                  .getElementById('worker-driver-holiday-options')
                  ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
              }}
              className="px-3 py-1.5 text-xs font-extrabold text-amber-950 bg-amber-200/80 hover:bg-amber-300 border border-amber-400 rounded-lg transition-colors cursor-pointer whitespace-nowrap self-start sm:self-center"
            >
              Tatil Seçimine Git ↓
            </button>
          </div>
        )}
      </section>

      {/* Section 16: Monthly Required Hours */}
      <section className="bg-white border-2 border-emerald-100 rounded-2xl p-6 shadow-sm">
        <div className="flex items-start gap-3.5 pb-5 border-b border-slate-200">
          <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white flex items-center justify-center shadow-md shadow-emerald-500/20 shrink-0">
            <Clock className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              2. Aylık Çalışma Saati Hedefi ve Fazla Mesai Hesabı
            </h2>
            <p className="text-sm text-slate-600 mt-0.5">
              Seçilen ay için personelin tamamlaması gereken standart aylık çalışma saatini girin veya hazır butonlardan seçin.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mt-6 items-center">
          <div>
            <label
              htmlFor="required-hours-input"
              className="block text-xs font-bold uppercase tracking-wider text-emerald-900 mb-2.5"
            >
              Aylık Çalışılması Gereken Süre (Saat)
            </label>
            <div className="flex flex-wrap items-center gap-3">
              <input
                id="required-hours-input"
                type="number"
                min={24}
                max={360}
                step={8}
                value={settings.requiredHours}
                onChange={(e) => handleHoursChange(parseInt(e.target.value, 10))}
                className="w-32 px-4 py-2.5 text-lg font-mono tabular-nums font-extrabold text-emerald-950 bg-emerald-50/50 border-2 border-emerald-400 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
              <div className="flex flex-wrap gap-2">
                {commonHourPresets.map((preset) => {
                  const isActive = settings.requiredHours === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => handleHoursChange(preset)}
                      className={`px-3.5 py-2.5 text-xs font-mono tabular-nums font-bold rounded-xl border transition-all cursor-pointer whitespace-nowrap ${
                        isActive
                          ? 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white border-emerald-700 shadow-md shadow-emerald-500/20'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-emerald-50 hover:border-emerald-300 hover:text-emerald-900'
                      }`}
                    >
                      {preset} Saat
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="p-4 bg-gradient-to-r from-emerald-50 to-teal-50 border border-emerald-200 rounded-xl">
            <div className="text-xs font-bold text-emerald-800 uppercase">
              NÖBET KARŞILIĞI HESAPLAMASI
            </div>
            <div className="text-lg font-mono tabular-nums font-extrabold text-emerald-950 mt-1">
              {settings.requiredHours} saat = {formatRequiredHoursBreakdown(settings.requiredHours)}
            </div>
            <p className="text-xs text-emerald-900/80 mt-1.5">
              Bu sürenin üzerindeki çalışmalar personel özetinde otomatik olarak{' '}
              <span className="font-bold text-emerald-950">Fazla Mesai (+Saat)</span> olarak hesaplanır.
            </p>
          </div>
        </div>

        {/* Overtime Balance Scope Selector */}
        <div className="mt-6 pt-5 border-t border-slate-200">
          <div className="flex items-center gap-2 mb-3">
            <Scale className="w-4 h-4 text-emerald-700" />
            <label className="text-xs font-extrabold uppercase tracking-wider text-emerald-950">
              Fazla Mesai Eşitleme Kapsamı (Sürücü / Sağlıkçı Dağılım Modu)
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {(
              [
                {
                  value: 'WITHIN_POOL' as OvertimeBalanceScope,
                  title: 'Sürücü ve Sağlıkçılar Kendi Aralarında Eşit Dağıt',
                  badge: 'Havuz İçi Eşitlik',
                  desc: 'Sağlıkçıların (E.S./YSP) fazla mesaileri kendi aralarında, sürücülerin (SRC) fazla mesaileri kendi aralarında eşitlenir. Destek nöbeti yalnızca özel istekler veya kurallar nöbetin oluşmasını imkansız kıldığında alınır.',
                },
                {
                  value: 'ALL_STATION' as OvertimeBalanceScope,
                  title: 'Tüm Listede Fazla Mesaileri Eşit Dağıt',
                  badge: 'İstasyon Geneli + Çapraz Destek',
                  desc: 'Tüm sağlıkçı ve sürücülerin fazla mesaileri liste genelinde eşitlenir. Mesaiyi eşitlemek için destek isteyen/öncelikli personellere çapraz destek ve 2 adımlı aktarım (ör. sağlıkçı→sağlıkçı + sürücü→destek) uygulanabilir.',
                },
              ] as const
            ).map((opt) => {
              const activeScope: OvertimeBalanceScope =
                settings.overtimeBalanceScope === 'ALL_STATION' ? 'ALL_STATION' : 'WITHIN_POOL';
              const isSelected = activeScope === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() =>
                    onUpdateSettings({ ...settings, overtimeBalanceScope: opt.value })
                  }
                  className={`text-left p-4 rounded-xl border-2 transition-all cursor-pointer ${
                    isSelected
                      ? 'bg-emerald-50/90 border-emerald-600 shadow-sm ring-2 ring-emerald-500/20'
                      : 'bg-slate-50/70 border-slate-200 hover:border-emerald-300 hover:bg-emerald-50/40'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <CheckCircle2
                        className={`w-4 h-4 shrink-0 ${
                          isSelected ? 'text-emerald-600' : 'text-slate-300'
                        }`}
                      />
                      <span className="text-sm font-extrabold text-slate-900">
                        {opt.title}
                      </span>
                    </div>
                    <span
                      className={`px-2 py-0.5 text-[10px] font-extrabold rounded-md whitespace-nowrap ${
                        isSelected
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-200 text-slate-700'
                      }`}
                    >
                      {opt.badge}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 mt-2 leading-relaxed">{opt.desc}</p>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Section 3: İşçi Sürücü Mode (Aktif / Pasif) */}
      <section className="bg-white border-2 border-amber-200 rounded-2xl p-6 shadow-sm">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 pb-5 border-b border-slate-200">
          <div className="flex items-start gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-amber-500 to-orange-600 text-white flex items-center justify-center shadow-md shadow-amber-500/20 shrink-0">
              <Truck className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                3. İşçi Sürücü Özelliği ({isDualWorkerMode ? '2 İşçi · 12s + 12s · Sal/Çar/Cum/Cmt' : '1 İşçi · 09:00–17:00 · 8 Saat'})
              </h2>
              <p className="text-sm text-slate-600 mt-0.5">
                {isDualWorkerMode
                  ? 'Aktif edildiğinde 2 İşçi Sürücü Salı, Çarşamba, Cuma ve Cumartesi günleri 12 saat gündüz + 12 saat gece çalışarak 24 saati tamamlar. Perşembe, Pazar, Pazartesi ve varsayılan olarak resmi tatillerde kadrolu sürücüler 24 saat çalışır.'
                  : 'Aktif edildiğinde listeye 1 İşçi Sürücü eklenir. Pazar günleri ve varsayılan olarak resmi tatiller hariç her gün 8 saat (09:00–17:00) çalışır; sürücülerin kalan 16 saatlik nöbetleri sağlıkçılardan eşit 8’er saat kesilerek 24 saate tamamlanır veya sürücü destek isteyenlere dengeli aktarılır.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() =>
                onUpdateSettings({ ...settings, workerDriverEnabled: false })
              }
              className={`px-4 py-2.5 text-xs font-extrabold rounded-xl border-2 transition-all cursor-pointer whitespace-nowrap ${
                !workerDriverEnabled
                  ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                  : 'bg-slate-50 text-slate-600 border-slate-200 hover:border-slate-400'
              }`}
            >
              Pasif (Kapalı)
            </button>
            <button
              type="button"
              onClick={() =>
                onUpdateSettings({ ...settings, workerDriverEnabled: true })
              }
              className={`px-4 py-2.5 text-xs font-extrabold rounded-xl border-2 transition-all cursor-pointer whitespace-nowrap ${
                workerDriverEnabled
                  ? 'bg-gradient-to-r from-amber-500 to-orange-600 text-white border-orange-700 shadow-md shadow-amber-500/25'
                  : 'bg-amber-50 text-amber-900 border-amber-200 hover:border-amber-400'
              }`}
            >
              Aktif (İşçi Sürücü Var)
            </button>
          </div>
        </div>

        {workerDriverEnabled ? (
          <div className="mt-5 space-y-4">
            {/* Mode Selector: Classic 8h vs Dual 12h */}
            <div className="p-4 bg-slate-50 border-2 border-amber-200 rounded-xl flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <div className="text-xs font-extrabold uppercase tracking-wider text-amber-950">
                  İşçi Sürücü Çalışma Sistemi
                </div>
                <p className="text-xs text-slate-600 mt-0.5">
                  Aya göre eski tek işçi (8s) veya yeni ikili işçi (Sal/Çar/Cum/Cmt 12s+12s) sistemini seçebilirsiniz.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSettings({ ...settings, workerDriverMode: 'CLASSIC_8H' })
                  }
                  className={`px-3.5 py-2 text-xs font-extrabold rounded-xl border-2 transition-all cursor-pointer whitespace-nowrap ${
                    !isDualWorkerMode
                      ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                      : 'bg-white text-slate-700 border-slate-200 hover:border-slate-400'
                  }`}
                >
                  Eski Sistem: 1 İşçi · 09:00–17:00 (8s)
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSettings({
                      ...settings,
                      workerDriverMode: 'DUAL_12H_MON_TUE_THU_FRI',
                      workerDriverFirstDayShift: settings.workerDriverFirstDayShift === 2 ? 2 : 1,
                    })
                  }
                  className={`px-3.5 py-2 text-xs font-extrabold rounded-xl border-2 transition-all cursor-pointer whitespace-nowrap ${
                    isDualWorkerMode
                      ? 'bg-gradient-to-r from-amber-500 to-orange-600 text-white border-orange-700 shadow-sm'
                      : 'bg-amber-50 text-amber-900 border-amber-200 hover:border-amber-400'
                  }`}
                >
                  Yeni Sistem: 2 İşçi · Sal/Çar/Cum/Cmt (12s+12s)
                </button>
              </div>
            </div>

            {isDualWorkerMode ? (
              <>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="worker-driver-name"
                      className="block text-xs font-bold uppercase tracking-wider text-amber-950 mb-1.5"
                    >
                      1. İşçi Sürücü Adı Soyadı (Opsiyonel)
                    </label>
                    <input
                      id="worker-driver-name"
                      type="text"
                      placeholder="İşçi Sürücü 1"
                      value={settings.workerDriverName || ''}
                      onChange={(e) =>
                        onUpdateSettings({
                          ...settings,
                          workerDriverName: e.target.value,
                        })
                      }
                      className="w-full px-3.5 py-2.5 text-sm font-bold text-slate-900 bg-amber-50/40 border-2 border-amber-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-amber-500"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="worker-driver-name-2"
                      className="block text-xs font-bold uppercase tracking-wider text-amber-950 mb-1.5"
                    >
                      2. İşçi Sürücü Adı Soyadı (Opsiyonel)
                    </label>
                    <input
                      id="worker-driver-name-2"
                      type="text"
                      placeholder="İşçi Sürücü 2"
                      value={settings.workerDriverName2 || ''}
                      onChange={(e) =>
                        onUpdateSettings({
                          ...settings,
                          workerDriverName2: e.target.value,
                        })
                      }
                      className="w-full px-3.5 py-2.5 text-sm font-bold text-slate-900 bg-amber-50/40 border-2 border-amber-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-amber-500"
                    />
                  </div>
                </div>

                {/* First Day Shift Starter Toggle */}
                <div className="p-4 bg-white border-2 border-amber-200 rounded-xl flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-extrabold text-slate-900">
                      Salı &amp; Çarşamba Gündüz 12 (09:00–21:00) Kim Başlasın?
                    </div>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Seçilen işçi sürücü Sal/Çar <strong>Gündüz 12</strong>, Cum/Cmt <strong>Gece 12</strong> tutar; diğeri tam tersi düzende çalışır.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateSettings({ ...settings, workerDriverFirstDayShift: 1 })
                      }
                      className={`px-3.5 py-2 text-xs font-extrabold rounded-xl border-2 transition-all cursor-pointer whitespace-nowrap ${
                        workerDriverFirstDayShift === 1
                          ? 'bg-gradient-to-r from-indigo-600 to-blue-600 text-white border-indigo-700 shadow-sm'
                          : 'bg-indigo-50 text-indigo-900 border-indigo-200 hover:border-indigo-400'
                      }`}
                    >
                      {getWorkerDriverDisplayName(settings)} (Gündüz)
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateSettings({ ...settings, workerDriverFirstDayShift: 2 })
                      }
                      className={`px-3.5 py-2 text-xs font-extrabold rounded-xl border-2 transition-all cursor-pointer whitespace-nowrap ${
                        workerDriverFirstDayShift === 2
                          ? 'bg-gradient-to-r from-indigo-600 to-blue-600 text-white border-indigo-700 shadow-sm'
                          : 'bg-indigo-50 text-indigo-900 border-indigo-200 hover:border-indigo-400'
                      }`}
                    >
                      {getWorkerDriver2DisplayName(settings)} (Gündüz)
                    </button>
                  </div>
                </div>

                {/* Monthly Dual Worker Stats */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 font-mono tabular-nums">
                  <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl">
                    <div className="text-[10px] font-bold text-amber-800 uppercase">İŞÇİ SÜRÜCÜ GÜNÜ</div>
                    <div className="text-base font-extrabold text-amber-950 mt-0.5">
                      {dualWorkerDriverStats.workdayCount} Gün (Sal/Çar/Cum/Cmt)
                    </div>
                    {(dualWorkerDriverStats.holidayOffCount > 0 ||
                      dualWorkerDriverStats.holidayWorkCount > 0) && (
                      <div className="text-[10px] font-bold text-amber-700 mt-0.5">
                        {dualWorkerDriverStats.holidayOffCount > 0
                          ? `${dualWorkerDriverStats.holidayOffCount} tatilde kapalı`
                          : ''}
                        {dualWorkerDriverStats.holidayOffCount > 0 &&
                        dualWorkerDriverStats.holidayWorkCount > 0
                          ? ' · '
                          : ''}
                        {dualWorkerDriverStats.holidayWorkCount > 0
                          ? `${dualWorkerDriverStats.holidayWorkCount} tatilde açık`
                          : ''}
                      </div>
                    )}
                  </div>
                  <div className="p-3 bg-sky-50 border border-sky-200 rounded-xl">
                    <div className="text-[10px] font-bold text-sky-800 uppercase truncate">
                      {getWorkerDriverDisplayName(settings)}
                    </div>
                    <div className="text-sm font-extrabold text-sky-950 mt-0.5">
                      {dualWorkerDriverStats.worker1Day12Count}G + {dualWorkerDriverStats.worker1Night12Count}N · {dualWorkerDriverStats.worker1TotalHours}s
                    </div>
                  </div>
                  <div className="p-3 bg-indigo-50 border border-indigo-200 rounded-xl">
                    <div className="text-[10px] font-bold text-indigo-800 uppercase truncate">
                      {getWorkerDriver2DisplayName(settings)}
                    </div>
                    <div className="text-sm font-extrabold text-indigo-950 mt-0.5">
                      {dualWorkerDriverStats.worker2Day12Count}G + {dualWorkerDriverStats.worker2Night12Count}N · {dualWorkerDriverStats.worker2TotalHours}s
                    </div>
                  </div>
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
                    <div className="text-[10px] font-bold text-slate-600 uppercase">PER/PAZ/PZT (24S SRC)</div>
                    <div className="text-base font-extrabold text-slate-900 mt-0.5">
                      {dualWorkerDriverStats.regularSrcDayCount} Gün
                    </div>
                  </div>
                </div>

                <div className="p-4 bg-gradient-to-r from-amber-50 via-orange-50/60 to-slate-50 border border-amber-200 rounded-xl text-xs text-slate-700 space-y-1.5 leading-relaxed">
                  <div className="font-extrabold text-amber-950">
                    Aktif Planlama Kuralı (İkili 12 Saat Sistemi):
                  </div>
                  <p>
                    • <strong>Çalışma Günleri:</strong> <strong>{getWorkerDriverDisplayName(settings)}</strong> ve <strong>{getWorkerDriver2DisplayName(settings)}</strong> yalnızca <strong>Salı, Çarşamba, Cuma ve Cumartesi</strong> günleri 12&apos;şer saat (09:00–21:00 ve 21:00–09:00) çalışarak 24 saati birlikte tamamlar.
                  </p>
                  <p>
                    • <strong>Dönüşüm Kuralı (Kesintisiz 24s Yasak):</strong>{' '}
                    {workerDriverFirstDayShift === 1 ? (
                      <>
                        <strong>{getWorkerDriverDisplayName(settings)}</strong> Sal/Çar <strong>Gündüz 12</strong>, Cum/Cmt <strong>Gece 12</strong>;{' '}
                        <strong>{getWorkerDriver2DisplayName(settings)}</strong> Sal/Çar <strong>Gece 12</strong>, Cum/Cmt <strong>Gündüz 12</strong> tutar.
                      </>
                    ) : (
                      <>
                        <strong>{getWorkerDriver2DisplayName(settings)}</strong> Sal/Çar <strong>Gündüz 12</strong>, Cum/Cmt <strong>Gece 12</strong>;{' '}
                        <strong>{getWorkerDriverDisplayName(settings)}</strong> Sal/Çar <strong>Gece 12</strong>, Cum/Cmt <strong>Gündüz 12</strong> tutar.
                      </>
                    )}
                  </p>
                  <p>
                    • <strong>Diğer Günler &amp; Sağlık Ekibi:</strong> <strong>Perşembe, Pazar, Pazartesi</strong> ve izin verilmeyen resmi tatil günlerinde kadrolu sürücüler 24 saat çalışır. Sağlık personellerinden 8&apos;er saat kesinti yapılmaz; tamamı 24 saatlik normal düzeninde planlanır.
                  </p>
                </div>
              </>
            ) : (
              <>
                <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
                  <div className="md:col-span-5">
                    <label
                      htmlFor="worker-driver-name"
                      className="block text-xs font-bold uppercase tracking-wider text-amber-950 mb-1.5"
                    >
                      İşçi Sürücü Adı Soyadı (Opsiyonel)
                    </label>
                    <input
                      id="worker-driver-name"
                      type="text"
                      placeholder="İşçi Sürücü"
                      value={settings.workerDriverName || ''}
                      onChange={(e) =>
                        onUpdateSettings({
                          ...settings,
                          workerDriverName: e.target.value,
                        })
                      }
                      className="w-full px-3.5 py-2.5 text-sm font-bold text-slate-900 bg-amber-50/40 border-2 border-amber-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-amber-500"
                    />
                  </div>

                  <div className="md:col-span-7 grid grid-cols-1 sm:grid-cols-3 gap-3 font-mono tabular-nums">
                    <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl">
                      <div className="text-[10px] font-bold text-amber-800 uppercase">ÇALIŞMA GÜNÜ (8S)</div>
                      <div className="text-base font-extrabold text-amber-950 mt-0.5">
                        {workerDriverStats.workdayCount} Gün · {workerDriverStats.totalHours} Saat
                      </div>
                    </div>
                    <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
                      <div className="text-[10px] font-bold text-slate-600 uppercase">PAZAR (24S SRC)</div>
                      <div className="text-base font-extrabold text-slate-900 mt-0.5">
                        {workerDriverStats.sundayCount} Gün
                      </div>
                    </div>
                    <div className="p-3 bg-sky-50 border border-sky-200 rounded-xl">
                      <div className="text-[10px] font-bold text-sky-800 uppercase">RESMİ TATİL (24S SRC)</div>
                      <div className="text-base font-extrabold text-sky-950 mt-0.5">
                        {workerDriverStats.holidayOffCount} Gün
                      </div>
                      {workerDriverStats.holidayWorkCount > 0 && (
                        <div className="text-[10px] font-bold text-amber-700 mt-0.5">
                          +{workerDriverStats.holidayWorkCount} tatilde çalışır
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Sub-toggle: 8-hour health trim / 24h driver completion ON vs OFF */}
                <div className="p-4 bg-white border-2 border-amber-200 rounded-xl flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div>
                    <div className="text-sm font-extrabold text-slate-900">
                      Sağlıkçılardan 8&apos;er Saat Keserek Sürücüleri 24 Saate Tamamla
                    </div>
                    <p className="text-xs text-slate-600 mt-0.5">
                      {workerDriverCompleteTo24
                        ? 'Aktif: Sürücülerin 16 saatlik nöbetlerini 24 saate tamamlamak için sağlıkçılardan eşit 8’er saat kesilir.'
                        : 'Kapalı: Sağlıkçılardan 8 saat kesilmez, sağlıkçılar tam 24 saat çalışır; sürücüler İşçi Sürücü günlerinde 16 saat (17:00–09:00) çalışır.'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateSettings({ ...settings, workerDriverCompleteTo24: false })
                      }
                      className={`px-3.5 py-2 text-xs font-extrabold rounded-xl border-2 transition-all cursor-pointer whitespace-nowrap ${
                        !workerDriverCompleteTo24
                          ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                          : 'bg-slate-50 text-slate-600 border-slate-200 hover:border-slate-400'
                      }`}
                    >
                      Kapalı (Sürücüler 16s Çalışsın)
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateSettings({ ...settings, workerDriverCompleteTo24: true })
                      }
                      className={`px-3.5 py-2 text-xs font-extrabold rounded-xl border-2 transition-all cursor-pointer whitespace-nowrap ${
                        workerDriverCompleteTo24
                          ? 'bg-gradient-to-r from-indigo-600 to-blue-600 text-white border-indigo-700 shadow-sm'
                          : 'bg-indigo-50 text-indigo-900 border-indigo-200 hover:border-indigo-400'
                      }`}
                    >
                      Aktif (8s Kes · 24s Tamamla)
                    </button>
                  </div>
                </div>

                <div className="p-4 bg-gradient-to-r from-amber-50 via-orange-50/60 to-slate-50 border border-amber-200 rounded-xl text-xs text-slate-700 space-y-1.5 leading-relaxed">
                  <div className="font-extrabold text-amber-950">
                    Aktif Planlama Kuralı ({getWorkerDriverDisplayName(settings)}):
                  </div>
                  <p>
                    • <strong>09:00–17:00 (8 saat):</strong> {getWorkerDriverDisplayName(settings)} Pazar günleri ve resmi tatiller dışındaki tüm günlerde SRC olarak çalışır. Kalan <strong>17:00–09:00 (16 saat)</strong> sürücü havuzundan veya sürücü destek isteyen personelden karşılanır.
                  </p>
                  {workerDriverCompleteTo24 ? (
                    <>
                      <p>
                        • <strong>24 Saate Tamamlama &amp; Eşit Kesinti:</strong> Sürücülerin 16 saatlik nöbetlerini azaltmak için sağlıkçılardan eşit / birbirine en yakın sayıda <strong>8&apos;er saat</strong> kesilir (sağlıkçı 17:00–09:00 16s YSP, sürücü 09:00–17:00 8s YSP + 17:00–09:00 16s SRC = <strong>24s</strong> çalışır).
                      </p>
                      <p>
                        • <strong>Sürücü Destek Dengesi:</strong> 24 saate tamamlanan nöbetlerden doğan +8/+16 saatlik mesaiyi ve kalan 16 saatlik SRC nöbetlerini dengelemek için, <strong>Sürücü Destek İstiyor</strong> seçili personellere de 16 saatlik sürücü nöbeti yazılarak tüm ekibin mesai saatleri birbirine yakın tutulur.
                      </p>
                    </>
                  ) : (
                    <p>
                      • <strong>Kesintisiz 16 Saatlik Dağıtım:</strong> Sağlıkçılardan 8&apos;er saat kesinti yapılmaz; sağlık personelleri tam <strong>24 saat</strong> nöbet tutar. Sürücüler İşçi Sürücü&apos;nün çalıştığı günlerde <strong>17:00–09:00 (16 saat)</strong>, Pazar ve resmi tatillerde ise <strong>24 saat</strong> olarak dengeli biçimde dağıtılır.
                    </p>
                  )}
                </div>
              </>
            )}

            {/* Official Holidays / Bayram Work Permission Selector */}
            {monthHolidays.length > 0 && (
              <div
                id="worker-driver-holiday-options"
                className="p-4 bg-gradient-to-r from-amber-50 via-white to-rose-50/40 border-2 border-amber-300 rounded-xl space-y-3"
              >
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
                  <div className="flex items-start gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-amber-500 text-white flex items-center justify-center shrink-0 mt-0.5">
                      <CalendarOff className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="text-sm font-extrabold text-slate-900">
                        Resmi Tatil / Bayram Günlerinde İşçi Sürücü Çalışsın mı?
                      </div>
                      <p className="text-xs text-slate-600 mt-0.5">
                        Varsayılan olarak işçi sürücüler resmi tatil ve bayram günlerinde çalışmaz. İsterseniz her gün için ayrı ayrı çalışmasını seçebilirsiniz.
                      </p>
                    </div>
                  </div>
                  {relevantHolidays.length > 1 && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setAllRelevantHolidaysAllowed(false)}
                        className="px-2.5 py-1.5 text-[11px] font-bold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg cursor-pointer whitespace-nowrap"
                      >
                        Tümünde Çalışmasın
                      </button>
                      <button
                        type="button"
                        onClick={() => setAllRelevantHolidaysAllowed(true)}
                        className="px-2.5 py-1.5 text-[11px] font-bold text-amber-900 bg-amber-100 hover:bg-amber-200 border border-amber-300 rounded-lg cursor-pointer whitespace-nowrap"
                      >
                        Tümünde Çalışsın
                      </button>
                    </div>
                  )}
                </div>

                {relevantHolidays.length > 0 && (
                  <div className="space-y-2">
                    {relevantHolidays.map((h) => {
                      const allowed = isWorkerDriverAllowedOnHoliday(h.date, settings);
                      const shortName = formatHolidayShortName(h.name, h.shortDateLabel);
                      return (
                        <div
                          key={h.date}
                          className={`p-3 rounded-xl border-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 transition-all ${
                            allowed
                              ? 'bg-amber-50/90 border-amber-400'
                              : 'bg-white border-slate-200'
                          }`}
                        >
                          <div>
                            <div className="text-sm font-bold text-slate-900">
                              İşçi sürücü{' '}
                              <span className="text-indigo-900">{h.shortDateLabel}</span>{' '}
                              <span className="text-slate-500 font-semibold">
                                ({h.weekdayName} · {shortName})
                              </span>{' '}
                              günü çalışsın mı?
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              {allowed
                                ? isDualWorkerMode
                                  ? 'Evet seçildi: 2 işçi sürücü 12s+12s olarak normal düzeninde çalışır.'
                                  : 'Evet seçildi: İşçi sürücü 09:00–17:00 (8 saat) çalışır.'
                                : 'Hayır (varsayılan): İşçi sürücü tatilde çalışmaz, kadrolu sürücüler 24 saat çalışır.'}
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => setHolidayAllowed(h.date, false)}
                              className={`px-3 py-1.5 text-xs font-extrabold rounded-lg border-2 transition-all cursor-pointer whitespace-nowrap ${
                                !allowed
                                  ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                                  : 'bg-slate-50 text-slate-600 border-slate-200 hover:border-slate-400'
                              }`}
                            >
                              Hayır (Çalışmasın)
                            </button>
                            <button
                              type="button"
                              onClick={() => setHolidayAllowed(h.date, true)}
                              className={`px-3 py-1.5 text-xs font-extrabold rounded-lg border-2 transition-all cursor-pointer whitespace-nowrap ${
                                allowed
                                  ? 'bg-gradient-to-r from-amber-500 to-orange-600 text-white border-orange-700 shadow-xs'
                                  : 'bg-amber-50 text-amber-900 border-amber-200 hover:border-amber-400'
                              }`}
                            >
                              Evet (Çalışsın)
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {otherHolidays.length > 0 && (
                  <div className="text-[11px] text-slate-500 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
                    <span className="font-bold text-slate-700">Bilgi:</span>{' '}
                    {otherHolidays
                      .map((h) => `${h.shortDateLabel} (${h.weekdayName} · ${formatHolidayShortName(h.name, h.shortDateLabel)})`)
                      .join(', ')}{' '}
                    {isDualWorkerMode
                      ? 'Perşembe/Pazar/Pazartesi gününe denk geldiği için zaten kadrolu sürücüler (24s) tarafından tutulur.'
                      : 'Pazar gününe denk geldiği için işçi sürücü zaten çalışmaz.'}
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="mt-4 p-3.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-600">
            İşçi Sürücü özelliği şu anda <strong>pasif</strong>. Tüm günlerde standart 24 saatlik SRC nöbet planlaması uygulanır.
          </div>
        )}
      </section>

      {/* Workspace Management (Reset / Load Sample) */}
      <section className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Veri ve Çalışma Alanı Yönetimi
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              Tüm verileriniz tarayıcınızda otomatik saklanır. Yeni ay için kısıtları sıfırlayabilir veya varsayılan örnek istasyon verisini yükleyebilirsiniz.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => setConfirmAction('EMPTY')}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold text-amber-900 bg-amber-100 border border-amber-300 rounded-xl hover:bg-amber-200 transition-colors cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Yeni Ay İçin Kısıtları Temizle
            </button>
            <button
              type="button"
              onClick={() => setConfirmAction('SAMPLE')}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold text-indigo-900 bg-indigo-100 border border-indigo-300 rounded-xl hover:bg-indigo-200 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Database className="w-3.5 h-3.5" />
              Varsayılan Örnek Veriyi Yükle
            </button>
          </div>
        </div>

        {confirmAction !== 'NONE' && (
          <div className="mt-4 p-4 bg-amber-50 border-2 border-amber-400 rounded-xl flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="text-xs font-semibold text-amber-950">
              {confirmAction === 'EMPTY'
                ? 'Personel listesi korunarak önceki ay nöbetleri, sabit SRC, izin, eğitim ve özel istek kayıtları yeni ay için temizlenecek. Onaylıyor musunuz?'
                : 'Mevcut veriler Bursa 112 ASHİ Nöbet örnek Ekim 2026 verileriyle değiştirilecek. Onaylıyor musunuz?'}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  if (confirmAction === 'EMPTY') onResetEmptyMonth();
                  else onLoadDefaultSample();
                  setConfirmAction('NONE');
                }}
                className="px-4 py-2 text-xs font-bold text-white bg-red-600 rounded-lg hover:bg-red-700 cursor-pointer whitespace-nowrap"
              >
                Evet, Uygula
              </button>
              <button
                type="button"
                onClick={() => setConfirmAction('NONE')}
                className="px-4 py-2 text-xs font-bold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer whitespace-nowrap"
              >
                Vazgeç
              </button>
            </div>
          </div>
        )}

        {/* Backup & Restore Integration Banner */}
        {onOpenBackupModal && (
          <div className="mt-5 pt-5 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-gradient-to-r from-indigo-50/70 via-slate-50 to-emerald-50/70 p-4 rounded-xl border border-indigo-100">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-md shadow-indigo-600/20 shrink-0">
                <Archive className="w-5 h-5" />
              </div>
              <div>
                <h4 className="text-xs font-extrabold text-slate-900 uppercase tracking-wide">
                  Yedekleme ve Geri Yükleme
                </h4>
                <p className="text-[11px] text-slate-600 mt-0.5">
                  Tüm ayarları, personelleri ve nöbet listesini tek bir JSON dosyası olarak bilgisayarınıza yedekleyin veya eski bir yedeği geri yükleyin.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onOpenBackupModal}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-extrabold text-white bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-500 hover:to-blue-500 rounded-xl shadow-md shadow-indigo-600/20 transition-all cursor-pointer whitespace-nowrap"
              >
                <Archive className="w-3.5 h-3.5" />
                <span>Yedekleme & Geri Yükleme Menüsü</span>
              </button>
            </div>
          </div>
        )}
      </section>

      <div className="flex justify-end">
        <button
          type="button"
          onClick={onNextStep}
          className="px-6 py-3 text-sm font-bold text-white bg-gradient-to-r from-violet-600 to-purple-600 hover:from-violet-500 hover:to-purple-500 rounded-xl shadow-md shadow-purple-500/20 transition-all cursor-pointer whitespace-nowrap"
        >
          2. Adım: Personel Havuzuna Geç →
        </button>
      </div>
    </div>
  );
};
