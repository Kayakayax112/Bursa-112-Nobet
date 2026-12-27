import React, { useState } from 'react';
import {
  FIXED_SHIFT_SPECS,
  FixedShiftCode,
  FixedSRC,
  formatDateTR,
  formatFixedShiftLabel,
  getDayOfWeekTR,
  getDaysInMonth,
  getPreviousMonthInfo,
  makeDateStr,
  MonthlySettings,
  Person,
  PreviousDuty,
  TURKISH_MONTHS,
} from '../types/models';
import { Plus, Trash2, CheckSquare, Pin, History } from 'lucide-react';

interface StepPreviousAndFixedProps {
  settings: MonthlySettings;
  personnel: Person[];
  previousDuties: PreviousDuty[];
  fixedSRC: FixedSRC[];
  onUpdatePreviousDuties: (next: PreviousDuty[]) => void;
  onUpdateFixedSRC: (next: FixedSRC[]) => void;
  onPrevStep: () => void;
  onNextStep: () => void;
}

export const StepPreviousAndFixed: React.FC<StepPreviousAndFixedProps> = ({
  settings,
  personnel,
  previousDuties,
  fixedSRC,
  onUpdatePreviousDuties,
  onUpdateFixedSRC,
  onPrevStep,
  onNextStep,
}) => {
  const { prevYear, prevMonth, daysInPrevMonth } = getPreviousMonthInfo(
    settings.year,
    settings.month
  );
  const prevMonthDates: string[] = [];
  for (let d = Math.max(1, daysInPrevMonth - 9); d <= daysInPrevMonth; d++) {
    prevMonthDates.push(makeDateStr(prevYear, prevMonth, d));
  }

  const [prevPersonId, setPrevPersonId] = useState<string>(personnel[0]?.id || '');
  const [prevDate, setPrevDate] = useState<string>(
    makeDateStr(prevYear, prevMonth, daysInPrevMonth)
  );
  const [prevHours, setPrevHours] = useState<24 | 16 | 12 | 8>(24);

  // Fixed SRC multi-day state
  const srcEligiblePersonnel = personnel.filter((p) => p.canSRC);
  const [selectedSrcPersonId, setSelectedSrcPersonId] = useState<string>(
    srcEligiblePersonnel[0]?.id || ''
  );
  const [selectedDays, setSelectedDays] = useState<number[]>([]);
  const [fixedShiftCode, setFixedShiftCode] = useState<FixedShiftCode>('FULL_24');

  const daysInCurrentMonth = getDaysInMonth(settings.year, settings.month);
  const currentMonthName = TURKISH_MONTHS[settings.month - 1];
  const personMap = new Map<string, Person>(personnel.map((p) => [p.id, p]));

  const handleAddPreviousDuty = (e: React.FormEvent) => {
    e.preventDefault();
    if (!prevPersonId || !prevDate) return;

    const filtered = previousDuties.filter(
      (pd) => !(pd.personId === prevPersonId && pd.date === prevDate)
    );
    const nextItem: PreviousDuty = {
      id: `prev-${Date.now()}`,
      personId: prevPersonId,
      date: prevDate,
      hours: prevHours,
      startTime: prevHours === 16 ? '17:00' : '09:00',
    };
    onUpdatePreviousDuties([...filtered, nextItem]);
  };

  const handleDeletePrevDuty = (id: string) => {
    onUpdatePreviousDuties(previousDuties.filter((p) => p.id !== id));
  };

  const toggleDaySelection = (dayNum: number) => {
    setSelectedDays((prev) =>
      prev.includes(dayNum)
        ? prev.filter((d) => d !== dayNum)
        : [...prev, dayNum].sort((a, b) => a - b)
    );
  };

  const handleAddBatchFixedSRC = () => {
    if (!selectedSrcPersonId || selectedDays.length === 0) return;

    const spec = FIXED_SHIFT_SPECS[fixedShiftCode];
    const newDates = selectedDays.map((d) =>
      makeDateStr(settings.year, settings.month, d)
    );

    // Keep non-overlapping entries on the same date (e.g. Gündüz 12 + Gece 12, or 8 + 16), replace overlapping ones
    const remaining = fixedSRC.filter((f) => {
      if (!newDates.includes(f.date)) return true;
      if (f.hours === 24 || spec.hours === 24) return false;
      if (f.personId === selectedSrcPersonId) return false;
      const fStart = f.startTime || (f.hours === 16 ? '17:00' : '09:00');
      if (spec.hours === 12) {
        return f.hours === 12 && fStart !== spec.startTime;
      }
      if (spec.hours === 8) {
        return f.hours === 16;
      }
      if (spec.hours === 16) {
        return f.hours === 8;
      }
      return false;
    });

    const added: FixedSRC[] = newDates.map((dStr, idx) => ({
      id: `fsrc-${Date.now()}-${idx}`,
      personId: selectedSrcPersonId,
      date: dStr,
      hours: spec.hours,
      startTime: spec.startTime,
      endTime: spec.endTime,
    }));

    const combined = [...remaining, ...added].sort((a, b) =>
      a.date !== b.date
        ? a.date.localeCompare(b.date)
        : (a.startTime || '09:00').localeCompare(b.startTime || '09:00')
    );
    onUpdateFixedSRC(combined);
    setSelectedDays([]);
  };

  const handleDeleteFixedSRC = (id: string) => {
    onUpdateFixedSRC(fixedSRC.filter((f) => f.id !== id));
  };

  return (
    <div className="space-y-6">
      {/* Section 12 & 29: Fixed SRC Assignments (Önemli Özellik Ön Planda) */}
      <section className="bg-white border-2 border-orange-200 rounded-2xl p-6 shadow-sm">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 pb-5 border-b border-slate-200">
          <div className="flex items-start gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-amber-500 to-orange-600 text-white flex items-center justify-center shadow-md shadow-orange-500/25 shrink-0">
              <Pin className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                1. Sabit SRC Görevleri ({currentMonthName} {settings.year})
              </h2>
              <p className="text-sm text-slate-600 mt-0.5">
                Personel seçip takvimden birden fazla günü tıklayarak tek seferde <span className="font-bold text-orange-700">Sabit SRC</span> olarak atayın (Örn: Abdullah İŞCEN → 1, 4, 7, 9 {currentMonthName}). Sabitlenen görevler algoritma tarafından değiştirilmez.
              </p>
            </div>
          </div>
          <div className="px-4 py-2 rounded-xl bg-orange-50 border border-orange-200 text-right font-mono tabular-nums shrink-0">
            <div className="text-[10px] font-bold text-orange-800 uppercase">SABİTLENEN SRC GÜNÜ</div>
            <div className="text-base font-extrabold text-orange-950">
              {fixedSRC.length} / {daysInCurrentMonth} Gün
            </div>
          </div>
        </div>

        <div className="mt-5 p-5 bg-gradient-to-r from-orange-50/80 via-amber-50/60 to-slate-50 border border-orange-200 rounded-xl space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
            <div className="md:col-span-5">
              <label className="block text-xs font-bold text-orange-950 mb-1">
                SRC Yetkinliği Olan Personel Seçin
              </label>
              <select
                value={selectedSrcPersonId}
                onChange={(e) => setSelectedSrcPersonId(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm font-bold bg-white border border-orange-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-orange-500"
              >
                {srcEligiblePersonnel.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.title} · {p.primaryPool === 'SRC' ? 'SRC Havuzu' : 'E.S./YSP Havuzu'})
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-3">
              <label className="block text-xs font-bold text-orange-950 mb-1">
                Görev Süresi / Saat Seçeneği
              </label>
              <select
                value={fixedShiftCode}
                onChange={(e) => setFixedShiftCode(e.target.value as FixedShiftCode)}
                className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums font-bold bg-white border border-orange-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-orange-500"
              >
                <option value="FULL_24">24 Saat (09:00–09:00)</option>
                <option value="DAY_12">Gündüz 12 Saat (09:00–21:00)</option>
                <option value="NIGHT_12">Gece 12 Saat (21:00–09:00)</option>
                <option value="DAY_8">8 Saat (09:00–17:00)</option>
                <option value="NIGHT_16">16 Saat (17:00–09:00)</option>
              </select>
            </div>

            <div className="md:col-span-4">
              <button
                type="button"
                disabled={!selectedSrcPersonId || selectedDays.length === 0}
                onClick={handleAddBatchFixedSRC}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-extrabold text-white bg-gradient-to-r from-orange-500 to-amber-600 hover:from-orange-400 hover:to-amber-500 rounded-xl shadow-md shadow-orange-500/20 disabled:opacity-40 transition-all cursor-pointer whitespace-nowrap"
              >
                <CheckSquare className="w-4 h-4" />
                Seçili {selectedDays.length > 0 ? `${selectedDays.length} Günü ` : 'Günleri '}SRC Olarak Sabitle
              </button>
            </div>
          </div>

          {/* Interactive Multi-Day Grid */}
          <div>
            <div className="flex items-center justify-between mb-2.5">
              <span className="text-xs font-extrabold text-orange-950 uppercase tracking-wide">
                Sabitlemek İstediğiniz Günlere Tıklayın (Çoklu Gün Seçimi):
              </span>
              {selectedDays.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedDays([])}
                  className="px-3 py-1 text-xs font-bold text-orange-900 bg-orange-200/80 hover:bg-orange-300 rounded-lg cursor-pointer"
                >
                  Seçimi Temizle ({selectedDays.join(', ')} {currentMonthName})
                </button>
              )}
            </div>
            <div className="grid grid-cols-7 sm:grid-cols-11 gap-2">
              {Array.from({ length: daysInCurrentMonth }, (_, i) => i + 1).map((dayNum) => {
                const dStr = makeDateStr(settings.year, settings.month, dayNum);
                const dayShort = getDayOfWeekTR(dStr, false);
                const isSelected = selectedDays.includes(dayNum);
                const existingList = fixedSRC.filter((f) => f.date === dStr);
                const existingFixed = existingList[0];

                return (
                  <button
                    key={dayNum}
                    type="button"
                    onClick={() => toggleDaySelection(dayNum)}
                    className={`p-2.5 rounded-xl border text-center transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-gradient-to-br from-orange-500 to-amber-600 text-white border-orange-700 shadow-md shadow-orange-500/30 scale-[1.03]'
                        : existingFixed
                        ? 'bg-amber-100 text-amber-950 border-2 border-amber-400 hover:bg-amber-200'
                        : 'bg-white text-slate-800 border-slate-200 hover:bg-orange-50 hover:border-orange-300'
                    }`}
                  >
                    <div className="text-xs font-mono tabular-nums font-extrabold">{dayNum}</div>
                    <div
                      className={`text-[10px] font-semibold ${
                        isSelected ? 'text-orange-100' : 'text-slate-500'
                      }`}
                    >
                      {dayShort}
                    </div>
                    {existingList.map((ef) => {
                      const pShort = personMap.get(ef.personId)?.name.split(' ')[0] || ef.personId;
                      const shiftBadge =
                        ef.hours === 24
                          ? '24s'
                          : ef.hours === 12 && ef.startTime === '21:00'
                          ? 'Gec12'
                          : ef.hours === 12
                          ? 'Gün12'
                          : `${ef.hours}s`;
                      return (
                        <div
                          key={ef.id}
                          className={`text-[9px] font-extrabold truncate mt-0.5 px-1 rounded ${
                            isSelected
                              ? 'bg-black/20 text-white'
                              : 'bg-amber-500/20 text-amber-950'
                          }`}
                        >
                          {pShort} ({shiftBadge})
                        </div>
                      );
                    })}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Fixed SRC List */}
        <div className="mt-5 overflow-x-auto border border-slate-200 rounded-xl">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-orange-950 text-white text-xs font-bold uppercase tracking-wider">
                <th className="py-3 px-4">Tarih</th>
                <th className="py-3 px-4">Sabitlenen SRC Personeli</th>
                <th className="py-3 px-4">Süre / Saat Seçeneği</th>
                <th className="py-3 px-4 text-right">Sil</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {fixedSRC.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-6 text-center text-slate-500 text-xs">
                    Sabitlenmiş SRC görevi bulunmuyor. Tüm SRC günleri sistem tarafından dağıtılacak.
                  </td>
                </tr>
              ) : (
                fixedSRC.map((f) => {
                  const p = personMap.get(f.personId);
                  return (
                    <tr key={f.id} className="hover:bg-orange-50/40">
                      <td className="py-2.5 px-4 font-mono tabular-nums font-bold text-slate-900">
                        {formatDateTR(f.date, true)}
                      </td>
                      <td className="py-2.5 px-4">
                        <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-orange-100 text-orange-950 font-bold text-xs border border-orange-300">
                          {p?.name || f.personId}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums font-bold text-slate-800">
                        <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-amber-50 text-amber-950 border border-amber-300 text-xs">
                          {formatFixedShiftLabel(f.hours, f.startTime, f.endTime)}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => handleDeleteFixedSRC(f.id)}
                          className="p-1.5 text-rose-600 bg-rose-50 hover:bg-rose-600 hover:text-white rounded-lg transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Section 28: Previous Month Last Duty */}
      <section className="bg-white border-2 border-indigo-100 rounded-2xl p-6 shadow-sm">
        <div className="flex items-start gap-3.5 pb-5 border-b border-slate-200">
          <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 text-white flex items-center justify-center shadow-md shadow-indigo-500/20 shrink-0">
            <History className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              2. Önceki Ay Son Nöbet Bilgileri ({TURKISH_MONTHS[prevMonth - 1]} {prevYear})
            </h2>
            <p className="text-sm text-slate-600 mt-0.5">
              Önceki ayın son günlerinde nöbet tutan personelleri girin. Bu bilgi sadece 1 {currentMonthName} dinlenme kuralı, günaşırı hesabı ve maksimum 9 boş gün kontrolünde kullanılır; PDF ve Excel çıktılarında gösterilmez.
            </p>
          </div>
        </div>

        <form
          onSubmit={handleAddPreviousDuty}
          className="mt-5 p-4 bg-indigo-50/60 border border-indigo-200 rounded-xl grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
        >
          <div className="md:col-span-4">
            <label className="block text-xs font-bold text-indigo-950 mb-1">
              Personel
            </label>
            <select
              value={prevPersonId}
              onChange={(e) => setPrevPersonId(e.target.value)}
              className="w-full px-3 py-2.5 text-sm font-semibold bg-white border border-indigo-300 rounded-xl"
            >
              {personnel.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.title})
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-4">
            <label className="block text-xs font-bold text-indigo-950 mb-1">
              Önceki Ay Son Nöbet Tarihi
            </label>
            <select
              value={prevDate}
              onChange={(e) => setPrevDate(e.target.value)}
              className="w-full px-3 py-2.5 text-sm font-mono tabular-nums font-semibold bg-white border border-indigo-300 rounded-xl"
            >
              {prevMonthDates.map((dStr) => (
                <option key={dStr} value={dStr}>
                  {formatDateTR(dStr, true)}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <label className="block text-xs font-bold text-indigo-950 mb-1">
              Çalışma Süresi
            </label>
            <select
              value={prevHours}
              onChange={(e) => setPrevHours(Number(e.target.value) as 24 | 16 | 12 | 8)}
              className="w-full px-3 py-2.5 text-sm font-mono tabular-nums font-semibold bg-white border border-indigo-300 rounded-xl"
            >
              <option value={24}>24 saat</option>
              <option value={16}>16 saat</option>
              <option value={12}>12 saat</option>
              <option value={8}>8 saat</option>
            </select>
          </div>

          <div className="md:col-span-2">
            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-extrabold text-white bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 rounded-xl shadow-md transition-all cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              Kaydet
            </button>
          </div>
        </form>

        <div className="mt-5 overflow-x-auto border border-slate-200 rounded-xl">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-900 text-white text-xs font-bold uppercase tracking-wider">
                <th className="py-3 px-4">Personel</th>
                <th className="py-3 px-4">Son Nöbet Tarihi</th>
                <th className="py-3 px-4">Çalışma Süresi</th>
                <th className="py-3 px-4">Algoritmik Etkisi</th>
                <th className="py-3 px-4 text-right">Sil</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {previousDuties.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-slate-500 text-xs">
                    Önceki ay son nöbet kaydı bulunmuyor.
                  </td>
                </tr>
              ) : (
                previousDuties.map((pd) => {
                  const p = personMap.get(pd.personId);
                  const isLastDayOfPrev =
                    pd.date === makeDateStr(prevYear, prevMonth, daysInPrevMonth);
                  return (
                    <tr key={pd.id} className="hover:bg-indigo-50/30">
                      <td className="py-2.5 px-4 font-bold text-slate-900">
                        {p?.name || pd.personId}
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums font-semibold text-indigo-900">
                        {formatDateTR(pd.date, true)}
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums font-bold text-slate-700">
                        {pd.hours} saat
                      </td>
                      <td className="py-2.5 px-4 text-xs font-medium text-slate-700">
                        {isLastDayOfPrev && pd.hours >= 16
                          ? `1 ${currentMonthName} kesin dinlenme · 2 ${currentMonthName} 24s nöbet yazılırsa 1. günaşırı sayılır`
                          : 'Maksimum 9 boş gün ve günaşırı hesabına dahil edilir'}
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => handleDeletePrevDuty(pd.id)}
                          className="p-1.5 text-rose-600 bg-rose-50 hover:bg-rose-600 hover:text-white rounded-lg transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={onPrevStep}
          className="px-5 py-3 text-sm font-bold text-slate-700 bg-white border-2 border-slate-300 rounded-xl hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
        >
          ← 2. Adım: Personel Havuzu
        </button>
        <button
          type="button"
          onClick={onNextStep}
          className="px-6 py-3 text-sm font-bold text-white bg-gradient-to-r from-teal-600 to-cyan-600 hover:from-teal-500 hover:to-cyan-500 rounded-xl shadow-md shadow-teal-500/20 transition-all cursor-pointer whitespace-nowrap"
        >
          4. Adım: Yıllık İzin ve Eğitimlere Geç →
        </button>
      </div>
    </div>
  );
};
