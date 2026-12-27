import React, { useState } from 'react';
import {
  canTitleBeES,
  ConflictPair,
  ConflictPairMaxCount,
  ConflictPairMode,
  FIXED_SHIFT_SPECS,
  FixedShiftCode,
  formatDateTR,
  formatFixedShiftLabel,
  formatPersonTitleLabel,
  getDayOfWeekTR,
  getDaysInMonth,
  makeDateStr,
  MonthlySettings,
  Person,
  Preference,
  PreferenceType,
  TURKISH_MONTHS,
  WorkModel,
} from '../types/models';
import {
  Plus,
  Trash2,
  CheckSquare,
  HeartHandshake,
  Pin,
  UserX,
  ThumbsUp,
  ThumbsDown,
  ArrowUp,
  ArrowDown,
  ShieldAlert,
} from 'lucide-react';

interface StepPreferencesAndModelsProps {
  settings: MonthlySettings;
  personnel: Person[];
  preferences: Preference[];
  workModels: WorkModel[];
  conflictPairs: ConflictPair[];
  onUpdatePreferences: (next: Preference[]) => void;
  onUpdateWorkModels: (next: WorkModel[]) => void;
  onUpdateConflictPairs: (next: ConflictPair[]) => void;
  onPrevStep: () => void;
  onNextStep: () => void;
}

export const StepPreferencesAndModels: React.FC<StepPreferencesAndModelsProps> = ({
  settings,
  personnel,
  preferences,
  workModels,
  conflictPairs,
  onUpdatePreferences,
  onUpdateWorkModels,
  onUpdateConflictPairs,
  onPrevStep,
  onNextStep,
}) => {
  const daysInMonth = getDaysInMonth(settings.year, settings.month);
  const currentMonthName = TURKISH_MONTHS[settings.month - 1];
  const personMap = new Map<string, Person>(personnel.map((p) => [p.id, p]));

  // Preferences state
  const [prefPersonId, setPrefPersonId] = useState<string>(personnel[0]?.id || '');
  const [prefType, setPrefType] = useState<PreferenceType>('WANT');
  const [prefShiftCode, setPrefShiftCode] = useState<FixedShiftCode>('FULL_24');
  const [selectedPrefDays, setSelectedPrefDays] = useState<number[]>([]);

  // Fixed E.S. / YSP state (replaces old Special Work Models)
  const [fixedRole, setFixedRole] = useState<'ES' | 'YSP'>('ES');
  const eligibleForRole = personnel.filter((p) =>
    fixedRole === 'ES' ? canTitleBeES(p.title) && p.canES : p.canYSP
  );
  const [fixedPersonId, setFixedPersonId] = useState<string>(
    eligibleForRole[0]?.id || personnel[0]?.id || ''
  );
  const [fixedShiftCode, setFixedShiftCode] = useState<FixedShiftCode>('DAY_12');
  const [selectedFixedDays, setSelectedFixedDays] = useState<number[]>([]);

  // ConflictPairs state
  const [cpPerson1, setCpPerson1] = useState<string>(personnel[0]?.id || '');
  const [cpPerson2, setCpPerson2] = useState<string>(personnel[1]?.id || '');
  const [cpMode, setCpMode] = useState<ConflictPairMode>('NEVER');
  const [cpMaxTogether, setCpMaxTogether] = useState<1 | 2 | 3>(1);

  const handleRoleChange = (nextRole: 'ES' | 'YSP') => {
    setFixedRole(nextRole);
    const nextEligible = personnel.filter((p) =>
      nextRole === 'ES' ? canTitleBeES(p.title) && p.canES : p.canYSP
    );
    if (!nextEligible.some((p) => p.id === fixedPersonId)) {
      setFixedPersonId(nextEligible[0]?.id || '');
    }
  };

  const togglePrefDay = (dayNum: number) => {
    setSelectedPrefDays((prev) =>
      prev.includes(dayNum)
        ? prev.filter((d) => d !== dayNum)
        : [...prev, dayNum].sort((a, b) => a - b)
    );
  };

  const toggleFixedDay = (dayNum: number) => {
    setSelectedFixedDays((prev) =>
      prev.includes(dayNum)
        ? prev.filter((d) => d !== dayNum)
        : [...prev, dayNum].sort((a, b) => a - b)
    );
  };

  const handleSavePreferences = () => {
    if (!prefPersonId || selectedPrefDays.length === 0) return;

    const spec = FIXED_SHIFT_SPECS[prefShiftCode];
    const targetDates = selectedPrefDays.map((d) =>
      makeDateStr(settings.year, settings.month, d)
    );

    const remaining = preferences.filter(
      (pr) => !(pr.personId === prefPersonId && targetDates.includes(pr.date))
    );

    const added: Preference[] = targetDates.map((dStr, idx) =>
      prefType === 'WANT'
        ? {
            id: `pref-${Date.now()}-${idx}`,
            personId: prefPersonId,
            date: dStr,
            type: 'WANT',
            hours: spec.hours,
            startTime: spec.startTime,
            endTime: spec.endTime,
          }
        : {
            id: `pref-${Date.now()}-${idx}`,
            personId: prefPersonId,
            date: dStr,
            type: 'DONT_WANT',
            hours: spec.hours,
            startTime: spec.startTime,
            endTime: spec.endTime,
          }
    );

    const combined = [...remaining, ...added].sort((a, b) => a.date.localeCompare(b.date));
    onUpdatePreferences(combined);
    setSelectedPrefDays([]);
  };

  const handleAddBatchFixedEsYsp = () => {
    if (!fixedPersonId || selectedFixedDays.length === 0) return;

    const spec = FIXED_SHIFT_SPECS[fixedShiftCode];
    const targetDates = selectedFixedDays.map((d) =>
      makeDateStr(settings.year, settings.month, d)
    );

    // Filter valid normalized workModels and replace overlapping entries on targetDates
    const validExisting = workModels.filter((wm) => Boolean(wm.date && wm.role && wm.hours));
    const remaining = validExisting.filter((wm) => {
      if (!targetDates.includes(wm.date)) return true;
      // Same person cannot have two fixed entries on the same date
      if (wm.personId === fixedPersonId) return false;
      // Different role on the same date is independent
      if (wm.role !== fixedRole) return true;
      // Same role on the same date: keep only if non-overlapping complementary split (e.g. Gündüz 12 + Gece 12, or 8 + 16)
      if (wm.hours === 24 || spec.hours === 24) return false;
      if (spec.hours === 12) {
        return wm.hours === 12 && wm.startTime !== spec.startTime;
      }
      if (spec.hours === 8) {
        return wm.hours === 16;
      }
      if (spec.hours === 16) {
        return wm.hours === 8;
      }
      return false;
    });

    const added: WorkModel[] = targetDates.map((dStr, idx) => ({
      id: `fesysp-${Date.now()}-${idx}`,
      personId: fixedPersonId,
      role: fixedRole,
      date: dStr,
      hours: spec.hours,
      startTime: spec.startTime,
      endTime: spec.endTime,
    }));

    const combined = [...remaining, ...added].sort((a, b) =>
      a.date !== b.date
        ? a.date.localeCompare(b.date)
        : a.role !== b.role
        ? a.role.localeCompare(b.role)
        : (a.startTime || '09:00').localeCompare(b.startTime || '09:00')
    );
    onUpdateWorkModels(combined);
    setSelectedFixedDays([]);
  };

  const sortedConflictPairs = [...conflictPairs]
    .map((cp, idx) => {
      const isNever = cp.mode === 'NEVER' || cp.maxTogether === 0;
      const mode: ConflictPairMode = isNever ? 'NEVER' : 'LIMITED';
      const maxTogether: ConflictPairMaxCount = isNever
        ? 0
        : cp.maxTogether === 1 || cp.maxTogether === 2 || cp.maxTogether === 3
        ? cp.maxTogether
        : 1;
      const priority = typeof cp.priority === 'number' && cp.priority >= 1 ? cp.priority : idx + 1;
      return { ...cp, mode, maxTogether, priority };
    })
    .sort((a, b) => a.priority - b.priority);

  const handleAddConflictPair = (e: React.FormEvent) => {
    e.preventDefault();
    if (!cpPerson1 || !cpPerson2 || cpPerson1 === cpPerson2) return;

    const effectiveMax: ConflictPairMaxCount = cpMode === 'NEVER' ? 0 : cpMaxTogether;

    const existingIdx = sortedConflictPairs.findIndex(
      (cp) =>
        (cp.person1 === cpPerson1 && cp.person2 === cpPerson2) ||
        (cp.person1 === cpPerson2 && cp.person2 === cpPerson1)
    );

    if (existingIdx !== -1) {
      const updated = sortedConflictPairs.map((cp, idx) =>
        idx === existingIdx
          ? { ...cp, mode: cpMode, maxTogether: effectiveMax, priority: idx + 1 }
          : { ...cp, priority: idx + 1 }
      );
      onUpdateConflictPairs(updated);
      return;
    }

    const nextPair: ConflictPair = {
      id: `cp-${Date.now()}`,
      person1: cpPerson1,
      person2: cpPerson2,
      mode: cpMode,
      maxTogether: effectiveMax,
      priority: sortedConflictPairs.length + 1,
    };
    onUpdateConflictPairs([...sortedConflictPairs, nextPair]);
  };

  const handleMoveConflictPair = (index: number, direction: 'UP' | 'DOWN') => {
    const targetIdx = direction === 'UP' ? index - 1 : index + 1;
    if (targetIdx < 0 || targetIdx >= sortedConflictPairs.length) return;
    const next = [...sortedConflictPairs];
    const temp = next[index];
    next[index] = next[targetIdx];
    next[targetIdx] = temp;
    const reindexed = next.map((cp, idx) => ({ ...cp, priority: idx + 1 }));
    onUpdateConflictPairs(reindexed);
  };

  const handleUpdateConflictPairRule = (
    id: string,
    mode: ConflictPairMode,
    maxTogether: ConflictPairMaxCount
  ) => {
    const updated = sortedConflictPairs.map((cp, idx) =>
      cp.id === id
        ? {
            ...cp,
            mode,
            maxTogether: mode === 'NEVER' ? (0 as ConflictPairMaxCount) : maxTogether,
            priority: idx + 1,
          }
        : { ...cp, priority: idx + 1 }
    );
    onUpdateConflictPairs(updated);
  };

  const handleDeleteConflictPair = (id: string) => {
    const remaining = sortedConflictPairs
      .filter((cp) => cp.id !== id)
      .map((cp, idx) => ({ ...cp, priority: idx + 1 }));
    onUpdateConflictPairs(remaining);
  };

  const validFixedEsYsp = workModels.filter((wm) => Boolean(wm.date && wm.role && wm.hours));
  const wantCount = preferences.filter((p) => p.type === 'WANT').length;
  const dontWantCount = preferences.filter((p) => p.type === 'DONT_WANT').length;

  return (
    <div className="space-y-6">
      {/* Section 13 & 30: Special Shift Requests */}
      <section className="bg-white border-2 border-rose-200 rounded-2xl p-6 shadow-sm">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 pb-5 border-b border-slate-200">
          <div className="flex items-start gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-rose-500 to-pink-600 text-white flex items-center justify-center shadow-md shadow-rose-500/20 shrink-0">
              <HeartHandshake className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                1. Özel Nöbet İstekleri (Nöbet İstiyor / Nöbet İstemiyor)
              </h2>
              <p className="text-sm text-slate-600 mt-0.5">
                Personel bazında <span className="font-bold text-emerald-700">Nöbet İstiyor</span> veya <span className="font-bold text-red-700">Nöbet İstemiyor</span> tarihlerini ve saat aralığını çoklu seçimle kaydedin. Nöbet İstemiyor için belirli bir saat aralığı (örn. 09:00–17:00) seçilirse normal şartlarda o gün hiç nöbet yazılmaz; ancak liste dönmediğinde ve başka uygun personel olmadığında kalan saatlere (örn. 17:00–09:00 16 saat) görev yazılabilir.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 font-mono tabular-nums shrink-0">
            <div className="px-3.5 py-2 rounded-xl bg-emerald-50 border border-emerald-300 text-center">
              <div className="text-[10px] font-bold text-emerald-800 uppercase">NÖBET İSTİYOR</div>
              <div className="text-sm font-extrabold text-emerald-950">{wantCount} Gün</div>
            </div>
            <div className="px-3.5 py-2 rounded-xl bg-red-50 border border-red-300 text-center">
              <div className="text-[10px] font-bold text-red-800 uppercase">NÖBET İSTEMİYOR</div>
              <div className="text-sm font-extrabold text-red-950">{dontWantCount} Gün</div>
            </div>
          </div>
        </div>

        <div className="mt-5 p-5 bg-gradient-to-r from-rose-50/70 via-slate-50 to-emerald-50/60 border border-rose-200 rounded-xl space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
            <div className="md:col-span-3">
              <label className="block text-xs font-bold text-slate-800 mb-1">
                Personel Seçin
              </label>
              <select
                value={prefPersonId}
                onChange={(e) => setPrefPersonId(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm font-bold bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-rose-500"
              >
                {personnel.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({formatPersonTitleLabel(p.title)})
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-3">
              <label className="block text-xs font-bold text-slate-800 mb-1">
                İstek Türü Seçin
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setPrefType('WANT')}
                  className={`inline-flex items-center justify-center gap-1 py-2.5 px-2 text-xs font-extrabold rounded-xl border transition-all cursor-pointer whitespace-nowrap ${
                    prefType === 'WANT'
                      ? 'bg-gradient-to-r from-emerald-600 to-green-600 text-white border-emerald-700 shadow-md shadow-emerald-500/25'
                      : 'bg-white text-emerald-800 border-emerald-300 hover:bg-emerald-50'
                  }`}
                >
                  <ThumbsUp className="w-3.5 h-3.5 shrink-0" />
                  Nöbet İstiyor
                </button>
                <button
                  type="button"
                  onClick={() => setPrefType('DONT_WANT')}
                  className={`inline-flex items-center justify-center gap-1 py-2.5 px-2 text-xs font-extrabold rounded-xl border transition-all cursor-pointer whitespace-nowrap ${
                    prefType === 'DONT_WANT'
                      ? 'bg-gradient-to-r from-red-600 to-rose-600 text-white border-red-700 shadow-md shadow-red-500/25'
                      : 'bg-white text-red-800 border-red-300 hover:bg-red-50'
                  }`}
                >
                  <ThumbsDown className="w-3.5 h-3.5 shrink-0" />
                  Nöbet İstemiyor
                </button>
              </div>
            </div>

            <div className="md:col-span-3">
              <label className="block text-xs font-bold text-slate-800 mb-1">
                {prefType === 'WANT'
                  ? 'Nöbet Süresi / Saat Seçeneği'
                  : 'İstemiyor Saat Aralığı / Süre'}
              </label>
              <select
                value={prefShiftCode}
                onChange={(e) => setPrefShiftCode(e.target.value as FixedShiftCode)}
                className={`w-full px-3 py-2.5 text-sm font-mono tabular-nums font-bold bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 ${
                  prefType === 'WANT' ? 'focus:ring-emerald-500' : 'focus:ring-red-500'
                }`}
              >
                <option value="FULL_24">
                  {prefType === 'DONT_WANT'
                    ? 'Tüm Gün — 24 Saat (09:00–09:00)'
                    : '24 Saat (09:00–09:00)'}
                </option>
                <option value="DAY_8">8 Saat (09:00–17:00)</option>
                <option value="NIGHT_16">16 Saat (17:00–09:00)</option>
                <option value="DAY_12">Gündüz 12 Saat (09:00–21:00)</option>
                <option value="NIGHT_12">Gece 12 Saat (21:00–09:00)</option>
              </select>
            </div>

            <div className="md:col-span-3">
              <button
                type="button"
                disabled={!prefPersonId || selectedPrefDays.length === 0}
                onClick={handleSavePreferences}
                className={`w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-extrabold text-white rounded-xl shadow-md disabled:opacity-40 transition-all cursor-pointer whitespace-nowrap ${
                  prefType === 'WANT'
                    ? 'bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 shadow-emerald-500/20'
                    : 'bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-500 hover:to-rose-500 shadow-red-500/20'
                }`}
              >
                <CheckSquare className="w-4 h-4 shrink-0" />
                Seçili {selectedPrefDays.length > 0 ? `${selectedPrefDays.length} Günü ` : 'Günleri '}
                {prefType === 'WANT' ? 'İstiyor Kaydet' : 'İstemiyor Kaydet'}
              </button>
            </div>
          </div>

          {/* Multi-date selector for selected person */}
          <div>
            <div className="flex items-center justify-between mb-2.5">
              <span className="text-xs font-extrabold text-slate-900 uppercase tracking-wide">
                {personMap.get(prefPersonId)?.name || 'Personel'} İçin Günleri Tıklayın:
              </span>
              {selectedPrefDays.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedPrefDays([])}
                  className="px-3 py-1 text-xs font-bold text-slate-700 bg-slate-200 hover:bg-slate-300 rounded-lg cursor-pointer"
                >
                  Seçimi Temizle ({selectedPrefDays.join(', ')} {currentMonthName})
                </button>
              )}
            </div>
            <div className="grid grid-cols-7 sm:grid-cols-11 gap-2">
              {Array.from({ length: daysInMonth }, (_, i) => i + 1).map((dayNum) => {
                const dStr = makeDateStr(settings.year, settings.month, dayNum);
                const dayShort = getDayOfWeekTR(dStr, false);
                const isSelected = selectedPrefDays.includes(dayNum);
                const personExistingPref = preferences.find(
                  (pr) => pr.personId === prefPersonId && pr.date === dStr
                );

                return (
                  <button
                    key={dayNum}
                    type="button"
                    onClick={() => togglePrefDay(dayNum)}
                    className={`p-2.5 rounded-xl border text-center transition-all cursor-pointer ${
                      isSelected
                        ? prefType === 'WANT'
                          ? 'bg-gradient-to-br from-emerald-500 to-green-600 text-white border-emerald-700 shadow-md scale-[1.03]'
                          : 'bg-gradient-to-br from-red-500 to-rose-600 text-white border-red-700 shadow-md scale-[1.03]'
                        : personExistingPref?.type === 'WANT'
                        ? 'bg-emerald-100 text-emerald-950 border-2 border-emerald-500'
                        : personExistingPref?.type === 'DONT_WANT'
                        ? 'bg-red-100 text-red-950 border-2 border-red-500'
                        : 'bg-white text-slate-800 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <div className="text-xs font-mono tabular-nums font-extrabold">{dayNum}</div>
                    <div
                      className={`text-[10px] font-semibold ${
                        isSelected ? 'text-white/90' : 'text-slate-500'
                      }`}
                    >
                      {dayShort}
                    </div>
                    {personExistingPref && !isSelected && (
                      <div
                        className={`text-[9px] font-extrabold mt-0.5 rounded px-1 ${
                          personExistingPref.type === 'WANT'
                            ? 'bg-emerald-600 text-white'
                            : 'bg-red-600 text-white'
                        }`}
                      >
                        {(() => {
                          const shortSlot =
                            !personExistingPref.hours || personExistingPref.hours === 24
                              ? '24s'
                              : personExistingPref.hours === 12 &&
                                personExistingPref.startTime === '21:00'
                              ? 'Gec12'
                              : personExistingPref.hours === 12
                              ? 'Gün12'
                              : personExistingPref.hours === 8
                              ? '09-17'
                              : '17-09';
                          return personExistingPref.type === 'WANT'
                            ? `İSTİYOR (${shortSlot})`
                            : !personExistingPref.hours || personExistingPref.hours === 24
                            ? 'İSTEMİYOR'
                            : `İST.YOK (${shortSlot})`;
                        })()}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Saved Preferences Table */}
        <div className="mt-5 overflow-x-auto border border-slate-200 rounded-xl">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-900 text-white text-xs font-bold uppercase tracking-wider">
                <th className="py-3 px-4">Personel</th>
                <th className="py-3 px-4">Tarih</th>
                <th className="py-3 px-4">İstek Türü & Süre Seçeneği</th>
                <th className="py-3 px-4 text-right">Sil</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {preferences.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-6 text-center text-slate-500 text-xs">
                    Tanımlı özel nöbet isteği bulunmuyor.
                  </td>
                </tr>
              ) : (
                preferences.map((pr) => {
                  const p = personMap.get(pr.personId);
                  return (
                    <tr key={pr.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-bold text-slate-900">
                        {p?.name || pr.personId}
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums font-semibold text-slate-700">
                        {formatDateTR(pr.date, true)}
                      </td>
                      <td className="py-2.5 px-4">
                        <span
                          className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-extrabold border ${
                            pr.type === 'WANT'
                              ? 'bg-emerald-100 text-emerald-900 border-emerald-400'
                              : 'bg-red-100 text-red-900 border-red-400'
                          }`}
                        >
                          {pr.type === 'WANT'
                            ? `✓ Nöbet İstiyor · ${formatFixedShiftLabel(
                                pr.hours || 24,
                                pr.startTime,
                                pr.endTime
                              )}`
                            : `✕ Nöbet İstemiyor · ${
                                !pr.hours || pr.hours === 24
                                  ? 'Tüm Gün — 24 Saat (09:00–09:00)'
                                  : `${formatFixedShiftLabel(
                                      pr.hours,
                                      pr.startTime,
                                      pr.endTime
                                    )} (Zorunluysa kalan saatlerde çalışabilir)`
                              }`}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            onUpdatePreferences(
                              preferences.filter((item) => item.id !== pr.id)
                            )
                          }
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

      {/* Section 2: Fixed E.S. / YSP Assignments (Çalıştığı Gün ve Saatler Belli Olan Personeller) */}
      <section className="bg-white border-2 border-blue-200 rounded-2xl p-6 shadow-sm">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 pb-5 border-b border-slate-200">
          <div className="flex items-start gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 text-white flex items-center justify-center shadow-md shadow-blue-500/20 shrink-0">
              <Pin className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                2. Sabit E.S. / YSP Görevleri ({currentMonthName} {settings.year})
              </h2>
              <p className="text-sm text-slate-600 mt-0.5">
                Sabit sürücü listesinde olduğu gibi, <span className="font-bold text-blue-700">E.S.</span> veya <span className="font-bold text-indigo-700">YSP</span> listesinde çalıştığı gün ve saatler belli olan personelleri çoklu gün seçimiyle sabitleyin.
              </p>
            </div>
          </div>

          <div className="px-4 py-2 rounded-xl bg-blue-50 border border-blue-200 text-right font-mono tabular-nums shrink-0">
            <div className="text-[10px] font-bold text-blue-800 uppercase">SABİTLENEN E.S. / YSP</div>
            <div className="text-base font-extrabold text-blue-950">
              {validFixedEsYsp.length} Görev
            </div>
          </div>
        </div>

        <div className="mt-5 p-5 bg-gradient-to-r from-blue-50/80 via-indigo-50/60 to-slate-50 border border-blue-200 rounded-xl space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
            <div className="md:col-span-2">
              <label className="block text-xs font-bold text-blue-950 mb-1">
                Görev Listesi
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => handleRoleChange('ES')}
                  className={`py-2.5 px-2.5 text-xs font-extrabold rounded-xl border transition-all cursor-pointer ${
                    fixedRole === 'ES'
                      ? 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white border-blue-700 shadow-md shadow-blue-500/25'
                      : 'bg-white text-blue-900 border-blue-300 hover:bg-blue-50'
                  }`}
                >
                  E.S.
                </button>
                <button
                  type="button"
                  onClick={() => handleRoleChange('YSP')}
                  className={`py-2.5 px-2.5 text-xs font-extrabold rounded-xl border transition-all cursor-pointer ${
                    fixedRole === 'YSP'
                      ? 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white border-indigo-700 shadow-md shadow-indigo-500/25'
                      : 'bg-white text-indigo-900 border-indigo-300 hover:bg-indigo-50'
                  }`}
                >
                  YSP
                </button>
              </div>
            </div>

            <div className="md:col-span-4">
              <label className="block text-xs font-bold text-blue-950 mb-1">
                {fixedRole === 'ES' ? 'E.S. Yetkinliği Olan Personel' : 'YSP Yetkinliği Olan Personel'}
              </label>
              <select
                value={fixedPersonId}
                onChange={(e) => setFixedPersonId(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm font-bold bg-white border border-blue-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                {eligibleForRole.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({formatPersonTitleLabel(p.title)} · {p.primaryPool === 'ES_YSP' ? 'E.S./YSP Havuzu' : 'SRC Havuzu'})
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-3">
              <label className="block text-xs font-bold text-blue-950 mb-1">
                Çalışacağı Saat Seçeneği
              </label>
              <select
                value={fixedShiftCode}
                onChange={(e) => setFixedShiftCode(e.target.value as FixedShiftCode)}
                className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums font-bold bg-white border border-blue-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="FULL_24">24 Saat (09:00–09:00)</option>
                <option value="DAY_12">Gündüz 12 Saat (09:00–21:00)</option>
                <option value="NIGHT_12">Gece 12 Saat (21:00–09:00)</option>
                <option value="DAY_8">8 Saat (09:00–17:00)</option>
                <option value="NIGHT_16">16 Saat (17:00–09:00)</option>
              </select>
            </div>

            <div className="md:col-span-3">
              <button
                type="button"
                disabled={!fixedPersonId || selectedFixedDays.length === 0}
                onClick={handleAddBatchFixedEsYsp}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-extrabold text-white bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 rounded-xl shadow-md shadow-blue-500/20 disabled:opacity-40 transition-all cursor-pointer whitespace-nowrap"
              >
                <CheckSquare className="w-4 h-4" />
                Seçili {selectedFixedDays.length > 0 ? `${selectedFixedDays.length} Günü ` : 'Günleri '}
                {fixedRole === 'ES' ? 'E.S.' : 'YSP'} Olarak Sabitle
              </button>
            </div>
          </div>

          {/* Interactive Multi-Day Grid for Fixed E.S. / YSP */}
          <div>
            <div className="flex items-center justify-between mb-2.5">
              <span className="text-xs font-extrabold text-blue-950 uppercase tracking-wide">
                {fixedRole === 'ES' ? 'E.S.' : 'YSP'} Olarak Sabitlemek İstediğiniz Günlere Tıklayın (Çoklu Gün Seçimi):
              </span>
              {selectedFixedDays.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedFixedDays([])}
                  className="px-3 py-1 text-xs font-bold text-blue-900 bg-blue-200/80 hover:bg-blue-300 rounded-lg cursor-pointer"
                >
                  Seçimi Temizle ({selectedFixedDays.join(', ')} {currentMonthName})
                </button>
              )}
            </div>
            <div className="grid grid-cols-7 sm:grid-cols-11 gap-2">
              {Array.from({ length: daysInMonth }, (_, i) => i + 1).map((dayNum) => {
                const dStr = makeDateStr(settings.year, settings.month, dayNum);
                const dayShort = getDayOfWeekTR(dStr, false);
                const isSelected = selectedFixedDays.includes(dayNum);
                const existingOnDay = validFixedEsYsp.filter((wm) => wm.date === dStr);

                return (
                  <button
                    key={dayNum}
                    type="button"
                    onClick={() => toggleFixedDay(dayNum)}
                    className={`p-2.5 rounded-xl border text-center transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-gradient-to-br from-blue-600 to-indigo-600 text-white border-blue-700 shadow-md shadow-blue-500/30 scale-[1.03]'
                        : existingOnDay.length > 0
                        ? 'bg-blue-100 text-blue-950 border-2 border-blue-400 hover:bg-blue-200'
                        : 'bg-white text-slate-800 border-slate-200 hover:bg-blue-50 hover:border-blue-300'
                    }`}
                  >
                    <div className="text-xs font-mono tabular-nums font-extrabold">{dayNum}</div>
                    <div
                      className={`text-[10px] font-semibold ${
                        isSelected ? 'text-blue-100' : 'text-slate-500'
                      }`}
                    >
                      {dayShort}
                    </div>
                    {existingOnDay.map((ewm) => {
                      const pShort = personMap.get(ewm.personId)?.name.split(' ')[0] || ewm.personId;
                      const shiftBadge =
                        ewm.hours === 24
                          ? '24s'
                          : ewm.hours === 12 && ewm.startTime === '21:00'
                          ? 'Gec12'
                          : ewm.hours === 12
                          ? 'Gün12'
                          : `${ewm.hours}s`;
                      return (
                        <div
                          key={ewm.id}
                          className={`text-[9px] font-extrabold truncate mt-0.5 px-1 rounded ${
                            isSelected
                              ? 'bg-black/20 text-white'
                              : ewm.role === 'ES'
                              ? 'bg-blue-600 text-white'
                              : 'bg-indigo-600 text-white'
                          }`}
                        >
                          {ewm.role}:{pShort} ({shiftBadge})
                        </div>
                      );
                    })}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Fixed E.S. / YSP Table */}
        <div className="mt-5 overflow-x-auto border border-slate-200 rounded-xl">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-blue-950 text-white text-xs font-bold uppercase tracking-wider">
                <th className="py-3 px-4">Tarih</th>
                <th className="py-3 px-4">Görev Rolü</th>
                <th className="py-3 px-4">Sabitlenen Personel</th>
                <th className="py-3 px-4">Süre / Saat Seçeneği</th>
                <th className="py-3 px-4 text-right">Sil</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {validFixedEsYsp.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-slate-500 text-xs">
                    Sabitlenmiş E.S. veya YSP görevi bulunmuyor. Tüm E.S. ve YSP nöbetleri sistem tarafından dağıtılacak.
                  </td>
                </tr>
              ) : (
                validFixedEsYsp.map((wm) => {
                  const p = personMap.get(wm.personId);
                  return (
                    <tr key={wm.id} className="hover:bg-blue-50/40">
                      <td className="py-2.5 px-4 font-mono tabular-nums font-bold text-slate-900">
                        {formatDateTR(wm.date, true)}
                      </td>
                      <td className="py-2.5 px-4">
                        <span
                          className={`inline-flex items-center px-2.5 py-1 rounded-lg font-extrabold text-xs border ${
                            wm.role === 'ES'
                              ? 'bg-blue-100 text-blue-950 border-blue-300'
                              : 'bg-indigo-100 text-indigo-950 border-indigo-300'
                          }`}
                        >
                          {wm.role === 'ES' ? 'E.S.' : 'YSP'}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 font-bold text-slate-900">
                        {p?.name || wm.personId}
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums font-bold text-slate-800">
                        <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-blue-50 text-blue-950 border border-blue-300 text-xs">
                          {formatFixedShiftLabel(wm.hours, wm.startTime, wm.endTime)}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateWorkModels(
                              validFixedEsYsp.filter((item) => item.id !== wm.id)
                            )
                          }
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

      {/* Section 19: Conflict Pairs (Anlaşamayan Personeller — Önceliklendirme ve Birlikte Nöbet Sınırı) */}
      <section className="bg-white border-2 border-amber-200 rounded-2xl p-6 shadow-sm">
        <div className="flex items-start gap-3.5 pb-5 border-b border-slate-200">
          <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-amber-500 to-orange-600 text-white flex items-center justify-center shadow-md shadow-amber-500/20 shrink-0">
            <UserX className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              3. Anlaşamayan Personel Çiftleri (Önceliklendirme ve Birlikte Nöbet Sınırı)
            </h2>
            <p className="text-sm text-slate-600 mt-0.5">
              Her çift için <span className="font-bold text-rose-700">Birlikte Nöbet Hiç Olmasın (Kesin 0 Nöbet)</span> veya{' '}
              <span className="font-bold text-amber-800">Birlikte Nöbet Az Olsun (En Fazla 1, 2 veya 3 Nöbet)</span> kuralı seçebilir, çiftler arasında <span className="font-bold text-slate-900">Öncelik Sıralaması</span> belirleyebilirsiniz.
            </p>
          </div>
        </div>

        <form
          onSubmit={handleAddConflictPair}
          className="mt-5 p-4 bg-amber-50/60 border border-amber-200 rounded-xl space-y-4"
        >
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            <div className="md:col-span-5">
              <label className="block text-xs font-bold text-amber-950 mb-1">
                1. Personel
              </label>
              <select
                value={cpPerson1}
                onChange={(e) => setCpPerson1(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm font-bold bg-white border border-amber-300 rounded-xl"
              >
                {personnel.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({formatPersonTitleLabel(p.title)})
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-5">
              <label className="block text-xs font-bold text-amber-950 mb-1">
                2. Personel
              </label>
              <select
                value={cpPerson2}
                onChange={(e) => setCpPerson2(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm font-bold bg-white border border-amber-300 rounded-xl"
              >
                {personnel.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({formatPersonTitleLabel(p.title)})
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2">
              <button
                type="submit"
                disabled={!cpPerson1 || !cpPerson2 || cpPerson1 === cpPerson2}
                className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-extrabold text-white bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-400 hover:to-orange-500 rounded-xl shadow-md disabled:opacity-40 transition-all cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                Çift Ekle
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-2 border-t border-amber-200/70 items-center">
            <div className="md:col-span-7">
              <label className="block text-xs font-bold text-amber-950 mb-1.5">
                Birlikte Nöbet Tercihi / Kural Seviyesi
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setCpMode('NEVER')}
                  className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl text-xs font-extrabold border-2 transition-all cursor-pointer ${
                    cpMode === 'NEVER'
                      ? 'bg-rose-600 text-white border-rose-600 shadow-sm'
                      : 'bg-white text-slate-700 border-slate-200 hover:border-rose-300'
                  }`}
                >
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  <span>Birlikte Nöbet Hiç Olmasın (Kesin 0)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCpMode('LIMITED')}
                  className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl text-xs font-extrabold border-2 transition-all cursor-pointer ${
                    cpMode === 'LIMITED'
                      ? 'bg-amber-600 text-white border-amber-600 shadow-sm'
                      : 'bg-white text-slate-700 border-slate-200 hover:border-amber-300'
                  }`}
                >
                  <UserX className="w-4 h-4 shrink-0" />
                  <span>Birlikte Nöbet Az Olsun (1-2-3 Seçimli)</span>
                </button>
              </div>
            </div>

            <div className="md:col-span-5">
              {cpMode === 'LIMITED' ? (
                <div>
                  <label className="block text-xs font-bold text-amber-950 mb-1.5">
                    En Fazla Birlikte Yazılabilecek Nöbet Sayısı
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {([1, 2, 3] as const).map((cnt) => (
                      <button
                        key={cnt}
                        type="button"
                        onClick={() => setCpMaxTogether(cnt)}
                        className={`py-2 px-3 rounded-xl text-xs font-extrabold border-2 transition-all cursor-pointer ${
                          cpMaxTogether === cnt
                            ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                            : 'bg-white text-slate-700 border-amber-300 hover:bg-amber-100/60'
                        }`}
                      >
                        En Fazla {cnt} Nöbet
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl text-xs font-semibold text-rose-800">
                  <span className="font-extrabold">Kesin Kural Aktif:</span> Bu iki personel aynı günde çakışan saatlerde <span className="underline">kesinlikle birlikte yazılmaz</span> (0 birlikte nöbet).
                </div>
              )}
            </div>
          </div>
        </form>

        <div className="mt-5 overflow-x-auto border border-slate-200 rounded-xl">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-amber-950 text-white text-xs font-bold uppercase tracking-wider">
                <th className="py-3 px-3 w-32">Öncelik Sırası</th>
                <th className="py-3 px-4">1. Personel</th>
                <th className="py-3 px-4">2. Personel</th>
                <th className="py-3 px-4">Birlikte Nöbet Kuralı ve Sınırı</th>
                <th className="py-3 px-3 text-right w-20">Sil</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {sortedConflictPairs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-slate-500 text-xs">
                    Tanımlı anlaşamayan personel çifti bulunmuyor.
                  </td>
                </tr>
              ) : (
                sortedConflictPairs.map((cp, index) => (
                  <tr key={cp.id} className="hover:bg-amber-50/40">
                    <td className="py-2.5 px-3">
                      <div className="flex items-center gap-1.5">
                        <span className="inline-flex items-center justify-center px-2 py-1 rounded-lg bg-amber-100 text-amber-950 font-extrabold text-xs whitespace-nowrap">
                          #{index + 1} Öncelik
                        </span>
                        <div className="flex flex-col gap-0.5">
                          <button
                            type="button"
                            disabled={index === 0}
                            onClick={() => handleMoveConflictPair(index, 'UP')}
                            title="Önceliği Artır (Yukarı Taşı)"
                            className="p-0.5 rounded bg-slate-100 hover:bg-amber-200 text-slate-700 disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={index === sortedConflictPairs.length - 1}
                            onClick={() => handleMoveConflictPair(index, 'DOWN')}
                            title="Önceliği Azalt (Aşağı Taşı)"
                            className="p-0.5 rounded bg-slate-100 hover:bg-amber-200 text-slate-700 disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </td>
                    <td className="py-2.5 px-4 font-bold text-slate-900 whitespace-nowrap">
                      {personMap.get(cp.person1)?.name || cp.person1}
                    </td>
                    <td className="py-2.5 px-4 font-bold text-slate-900 whitespace-nowrap">
                      {personMap.get(cp.person2)?.name || cp.person2}
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleUpdateConflictPairRule(cp.id, 'NEVER', 0)}
                          className={`px-2.5 py-1 rounded-lg text-xs font-extrabold border transition-all cursor-pointer whitespace-nowrap ${
                            cp.mode === 'NEVER'
                              ? 'bg-rose-600 text-white border-rose-600 shadow-sm'
                              : 'bg-white text-slate-600 border-slate-300 hover:border-rose-400'
                          }`}
                        >
                          Hiç Olmasın (Kesin 0)
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleUpdateConflictPairRule(
                              cp.id,
                              'LIMITED',
                              cp.maxTogether >= 1 && cp.maxTogether <= 3 ? cp.maxTogether : 1
                            )
                          }
                          className={`px-2.5 py-1 rounded-lg text-xs font-extrabold border transition-all cursor-pointer whitespace-nowrap ${
                            cp.mode === 'LIMITED'
                              ? 'bg-amber-600 text-white border-amber-600 shadow-sm'
                              : 'bg-white text-slate-600 border-slate-300 hover:border-amber-400'
                          }`}
                        >
                          Az Olsun
                        </button>

                        {cp.mode === 'LIMITED' && (
                          <div className="inline-flex items-center gap-1 bg-amber-50 border border-amber-200 rounded-lg p-0.5">
                            {([1, 2, 3] as const).map((cnt) => (
                              <button
                                key={cnt}
                                type="button"
                                onClick={() => handleUpdateConflictPairRule(cp.id, 'LIMITED', cnt)}
                                className={`px-2 py-0.5 rounded-md text-xs font-extrabold transition-all cursor-pointer whitespace-nowrap ${
                                  cp.maxTogether === cnt
                                    ? 'bg-slate-900 text-white shadow-sm'
                                    : 'text-amber-900 hover:bg-amber-200/70'
                                }`}
                              >
                                Maks. {cnt} Nöbet
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => handleDeleteConflictPair(cp.id)}
                        className="p-1.5 text-rose-600 bg-rose-50 hover:bg-rose-600 hover:text-white rounded-lg transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))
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
          ← 4. Adım: Yıllık İzin ve Eğitimler
        </button>
        <button
          type="button"
          onClick={onNextStep}
          className="px-6 py-3 text-sm font-extrabold text-white bg-gradient-to-r from-emerald-600 to-green-600 hover:from-emerald-500 hover:to-green-500 rounded-xl shadow-lg shadow-emerald-500/25 transition-all cursor-pointer whitespace-nowrap"
        >
          6. Adım: Kuralları Kontrol Et ve Liste Oluştur →
        </button>
      </div>
    </div>
  );
};
