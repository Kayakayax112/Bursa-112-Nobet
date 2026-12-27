import React, { useMemo, useState } from 'react';
import {
  computePersonMonthlyLeaveDeduction,
  evaluateLeaveDayDeduction,
  formatDateTR,
  formatShortDateTR,
  getAllMonthDates,
  Leave,
  makeDateStr,
  MonthlySettings,
  parseDateStr,
  Person,
  Training,
  TURKISH_MONTHS,
} from '../types/models';
import { Plus, Trash2, Palmtree, GraduationCap, Calculator, CalendarCheck } from 'lucide-react';

interface StepLeavesAndTrainingsProps {
  settings: MonthlySettings;
  personnel: Person[];
  leaves: Leave[];
  trainings: Training[];
  onUpdateLeaves: (next: Leave[]) => void;
  onUpdateTrainings: (next: Training[]) => void;
  onPrevStep: () => void;
  onNextStep: () => void;
}

export const StepLeavesAndTrainings: React.FC<StepLeavesAndTrainingsProps> = ({
  settings,
  personnel,
  leaves,
  trainings,
  onUpdateLeaves,
  onUpdateTrainings,
  onPrevStep,
  onNextStep,
}) => {
  const monthDates = getAllMonthDates(settings.year, settings.month);
  const nextMonth = settings.month === 12 ? 1 : settings.month + 1;
  const nextYear = settings.month === 12 ? settings.year + 1 : settings.year;
  const nextMonthDates = Array.from({ length: 15 }, (_, i) =>
    makeDateStr(nextYear, nextMonth, i + 1)
  );
  const returnDateOptions = [...monthDates, ...nextMonthDates];

  const [leavePersonId, setLeavePersonId] = useState<string>(personnel[0]?.id || '');
  const [leaveStart, setLeaveStart] = useState<string>(monthDates[9] || monthDates[0]);
  const [leaveReturn, setLeaveReturn] = useState<string>(monthDates[14] || monthDates[1]);

  const [trPersonId, setTrPersonId] = useState<string>(personnel[0]?.id || '');
  const [trStart, setTrStart] = useState<string>(monthDates[14] || monthDates[0]);
  const [trEnd, setTrEnd] = useState<string>(monthDates[17] || monthDates[0]);
  const [trDesc, setTrDesc] = useState<string>('');

  React.useEffect(() => {
    if (personnel.length > 0 && !personnel.some((p) => p.id === leavePersonId)) {
      setLeavePersonId(personnel[0].id);
    }
    if (personnel.length > 0 && !personnel.some((p) => p.id === trPersonId)) {
      setTrPersonId(personnel[0].id);
    }
  }, [personnel, leavePersonId, trPersonId]);

  React.useEffect(() => {
    if (!monthDates.includes(leaveStart)) {
      const nextStart = monthDates[9] || monthDates[0];
      const nextRet = monthDates[14] || returnDateOptions[1] || nextStart;
      setLeaveStart(nextStart);
      setLeaveReturn(nextRet);
    } else if (!returnDateOptions.includes(leaveReturn) || leaveReturn <= leaveStart) {
      const idx = returnDateOptions.indexOf(leaveStart);
      setLeaveReturn(returnDateOptions[Math.min(returnDateOptions.length - 1, idx + 1)] || returnDateOptions[0]);
    }
    if (!monthDates.includes(trStart)) {
      const nextTrStart = monthDates[14] || monthDates[0];
      const nextTrEnd = monthDates[17] || nextTrStart;
      setTrStart(nextTrStart);
      setTrEnd(nextTrEnd);
    } else if (!monthDates.includes(trEnd) || trEnd < trStart) {
      setTrEnd(trStart);
    }
  }, [settings.year, settings.month]);

  const personMap = useMemo(
    () => new Map<string, Person>(personnel.map((p) => [p.id, p])),
    [personnel]
  );

  // Cumulative monthly leave deductions grouped per person (handles multiple leaves in the same month)
  const peopleWithLeaves = useMemo(() => {
    const personIdsWithLeaves = Array.from(new Set(leaves.map((l) => l.personId)));
    return personIdsWithLeaves.map((pid) => {
      const p = personMap.get(pid);
      const personLeaves = leaves.filter((l) => l.personId === pid);
      const deduction = computePersonMonthlyLeaveDeduction(
        pid,
        leaves,
        settings.year,
        settings.month,
        settings.requiredHours,
        p?.targetHours
      );
      return {
        personId: pid,
        personName: p?.name || pid,
        title: p?.title || 'AABT',
        leaves: personLeaves,
        ...deduction,
      };
    });
  }, [leaves, settings.year, settings.month, settings.requiredHours, personMap]);

  const computeLeaveDaysList = (startStr: string, returnStr: string): string[] => {
    return monthDates.filter((d) => d >= startStr && d < returnStr);
  };

  const computeTrainingDaysList = (startStr: string, endStr: string): string[] => {
    return monthDates.filter((d) => d >= startStr && d <= endStr);
  };

  const getPreviousDayLabel = (dateStr: string): string => {
    const { year, month, day } = parseDateStr(dateStr);
    if (day <= 1) return 'Önceki ayın son günü';
    return formatDateTR(makeDateStr(year, month, day - 1));
  };

  const getNextDayLabel = (dateStr: string): string => {
    const { year, month, day } = parseDateStr(dateStr);
    const maxD = monthDates.length;
    if (day >= maxD) return `1 ${TURKISH_MONTHS[nextMonth - 1]}`;
    return formatDateTR(makeDateStr(year, month, day + 1));
  };

  const handleAddLeave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!leavePersonId || !leaveStart || !leaveReturn || leaveReturn <= leaveStart) return;

    const newLeave: Leave = {
      id: `lv-${Date.now()}`,
      personId: leavePersonId,
      startDate: leaveStart,
      returnDate: leaveReturn,
    };
    onUpdateLeaves([...leaves, newLeave]);
  };

  const handleAddTraining = (e: React.FormEvent) => {
    e.preventDefault();
    if (!trPersonId || !trStart || !trEnd || trEnd < trStart) return;

    const newTr: Training = {
      id: `tr-${Date.now()}`,
      personId: trPersonId,
      startDate: trStart,
      endDate: trEnd,
      description: trDesc.trim() || 'Hizmet İçi Eğitim',
    };
    onUpdateTrainings([...trainings, newTr]);
    setTrDesc('');
  };

  return (
    <div className="space-y-6">
      {/* Section 10 & 31: Annual Leave */}
      <section className="bg-white border-2 border-teal-200 rounded-2xl p-6 shadow-sm">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 pb-5 border-b border-slate-200">
          <div className="flex items-start gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-teal-500 to-emerald-600 text-white flex items-center justify-center shadow-md shadow-teal-500/20 shrink-0">
              <Palmtree className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                1. Yıllık İzin Girişi (İzin Öncesi Maks. 3 Boş Gün, Gece Yasağı & Dönüş Nöbeti)
              </h2>
              <p className="text-sm text-slate-600 mt-0.5">
                Personel seçip izin başlangıç ve işe dönüş tarihini girin. <strong className="text-teal-800">İzinden önce maksimum 3 gün boşluk olabilir (izin öncesi 4 gün içinde en az 1 nöbet), izin başlangıcından bir önceki gün 00:00&apos;dan sonra çalışılamaz (gündüz 12/8s serbest) ve izin dönüş günü mutlaka nöbet yazılır</strong> (örn. 5–9 izin için: 1–4 arasında en az 1 nöbet, 4&apos;ünde gündüz 12/8 çalışabilir, gece 24/16/gece 12 alamaz; 9&apos;unda kesin nöbet).
              </p>
            </div>
          </div>
          <div className="px-4 py-2 rounded-xl bg-teal-50 border border-teal-200 text-right font-mono tabular-nums shrink-0">
            <div className="text-[10px] font-bold text-teal-800 uppercase">KAYITLI YILLIK İZİN</div>
            <div className="text-base font-extrabold text-teal-950">{leaves.length} Kayıt</div>
          </div>
        </div>

        <form
          onSubmit={handleAddLeave}
          className="mt-5 p-4 bg-gradient-to-r from-teal-50/80 via-emerald-50/50 to-slate-50 border border-teal-200 rounded-xl grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
        >
          <div className="md:col-span-4">
            <label className="block text-xs font-bold text-teal-950 mb-1">
              Personel
            </label>
            <select
              value={leavePersonId}
              onChange={(e) => setLeavePersonId(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm font-bold bg-white border border-teal-300 rounded-xl"
            >
              {personnel.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.title})
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3">
            <label className="block text-xs font-bold text-teal-950 mb-1">
              İzin Başlangıç Tarihi
            </label>
            <select
              value={leaveStart}
              onChange={(e) => {
                setLeaveStart(e.target.value);
                if (leaveReturn <= e.target.value) {
                  const idx = returnDateOptions.indexOf(e.target.value);
                  if (idx >= 0 && idx + 1 < returnDateOptions.length) {
                    setLeaveReturn(returnDateOptions[idx + 1]);
                  }
                }
              }}
              className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums font-bold bg-white border border-teal-300 rounded-xl"
            >
              {monthDates.map((dStr) => (
                <option key={dStr} value={dStr}>
                  {formatDateTR(dStr, true)}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3">
            <label className="block text-xs font-bold text-teal-950 mb-1">
              İşe Dönüş Tarihi (Çalışabilir)
            </label>
            <select
              value={leaveReturn}
              onChange={(e) => setLeaveReturn(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums font-bold bg-white border border-teal-300 rounded-xl"
            >
              {returnDateOptions
                .filter((d) => d > leaveStart)
                .map((dStr) => (
                  <option key={dStr} value={dStr}>
                    {formatDateTR(dStr, true)}
                  </option>
                ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-extrabold text-white bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-500 hover:to-emerald-500 rounded-xl shadow-md shadow-teal-500/20 transition-all cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              İzin Ekle
            </button>
          </div>

          {leaveStart && leaveReturn && leaveReturn > leaveStart && (() => {
            const previewDays = computeLeaveDaysList(leaveStart, leaveReturn).map((d) =>
              evaluateLeaveDayDeduction(d)
            );
            const weekdayCount = previewDays.filter((x) => x.deductible).length;
            const weekendCount = previewDays.filter((x) => x.isWeekend).length;
            const holidayCount = previewDays.filter((x) => !x.isWeekend && Boolean(x.holidayName)).length;
            const thisLeaveDeduct = weekdayCount * 8;

            // Check if person already has existing leaves
            const existingLeaves = leaves.filter((l) => l.personId === leavePersonId);
            const simulatedLeaves = [
              ...leaves,
              { id: 'preview-sim', personId: leavePersonId, startDate: leaveStart, returnDate: leaveReturn },
            ];
            const simTotal = computePersonMonthlyLeaveDeduction(
              leavePersonId,
              simulatedLeaves,
              settings.year,
              settings.month,
              settings.requiredHours
            );

            return (
              <div className="md:col-span-12 pt-2 border-t border-teal-200/70 space-y-2 text-xs text-teal-950">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <strong>Bu İzin Dönemi:</strong> Seçilen aralıkta{' '}
                    <strong>{previewDays.length} gün</strong> izin var ({weekdayCount} hafta içi iş günü × 8s ={' '}
                    <strong className="text-teal-900">-{thisLeaveDeduct} saat düşülür</strong>
                    {weekendCount > 0
                      ? ` · ${weekendCount} Cumartesi/Pazar iş günü değildir: 0 saat`
                      : ''}
                    {holidayCount > 0 ? ` · ${holidayCount} Resmi Tatil: 0 saat` : ''}).
                  </div>
                  <div className="font-mono font-bold bg-white px-2.5 py-1 rounded-lg border border-teal-300">
                    Bu İzin Sonrası Normal Saat: {settings.requiredHours}s - {thisLeaveDeduct}s ={' '}
                    {Math.max(0, settings.requiredHours - thisLeaveDeduct)} Saat
                  </div>
                </div>

                {existingLeaves.length > 0 && (
                  <div className="p-2.5 rounded-lg bg-emerald-100/80 border border-emerald-300 flex flex-wrap items-center justify-between gap-2 text-emerald-950">
                    <div className="flex items-center gap-1.5">
                      <CalendarCheck className="w-4 h-4 text-emerald-800 shrink-0" />
                      <span>
                        <strong>Aylık Çoklu İzin Birleştirme:</strong> Personelin bu aydaki{' '}
                        <strong>{existingLeaves.length + 1} farklı izin döneminin</strong> tamamından toplam{' '}
                        <strong>{simTotal.deductibleWeekdayCount} hafta içi iş günü</strong> oluşacak ve mesaisinden{' '}
                        <strong className="text-emerald-900 font-extrabold font-mono">
                          toplam -{simTotal.leaveDeductedHours} saat düşülecektir
                        </strong>
                        .
                      </span>
                    </div>
                    <div className="font-mono font-extrabold bg-white text-emerald-900 px-2.5 py-1 rounded-lg border border-emerald-400">
                      Aylık Net Hedef Mesai: {settings.requiredHours}s - {simTotal.leaveDeductedHours}s ={' '}
                      <strong>{simTotal.effectiveRequiredHours} Saat</strong>
                    </div>
                  </div>
                )}
              </div>
            );
          })()}
        </form>

        {/* Personel Bazında Aylık Toplam İzin ve Düşen Mesai Özeti */}
        {peopleWithLeaves.length > 0 && (
          <div className="mt-5 p-4 rounded-xl bg-gradient-to-br from-teal-50 via-emerald-50 to-cyan-50 border border-teal-300 shadow-xs space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-2 border-b border-teal-200">
              <div className="flex items-center gap-2">
                <Calculator className="w-4 h-4 text-teal-800" />
                <h3 className="text-xs font-extrabold text-teal-950 uppercase tracking-wide">
                  Personel Bazında Aylık Toplam İzin ve Düşen Mesai Özeti
                </h3>
              </div>
              <span className="text-[11px] text-teal-800 font-medium">
                Bir ay içinde farklı tarihlerde izin alan personellerin tüm iş günleri toplanarak mesailerinden düşülür
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {peopleWithLeaves.map((pSummary) => {
                const isMultiLeave = pSummary.leaves.length > 1;
                return (
                  <div
                    key={pSummary.personId}
                    className="p-3 bg-white rounded-xl border border-teal-200 shadow-xs flex flex-col justify-between space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-extrabold text-slate-900 text-sm">
                          {pSummary.personName}
                        </div>
                        <div className="text-[11px] text-slate-500 font-medium">
                          {pSummary.title} ·{' '}
                          {pSummary.leaves.length === 1
                            ? '1 İzin Dönemi'
                            : `${pSummary.leaves.length} Farklı İzin Dönemi`}
                        </div>
                      </div>
                      {isMultiLeave && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-100 text-emerald-900 border border-emerald-300 shrink-0">
                          Çoklu İzin Toplamı
                        </span>
                      )}
                    </div>

                    <div className="text-xs space-y-1 bg-slate-50 p-2.5 rounded-lg border border-slate-100">
                      <div className="flex justify-between text-slate-700">
                        <span>Aydaki Toplam İzin Günü:</span>
                        <strong className="font-mono">{pSummary.totalLeaveDaysInMonth} Gün</strong>
                      </div>
                      <div className="flex justify-between text-teal-950">
                        <span>Hafta İçi İş Günü (×8s):</span>
                        <strong className="font-mono text-teal-900 font-bold">
                          {pSummary.deductibleWeekdayCount} Gün (-{pSummary.leaveDeductedHours} saat)
                        </strong>
                      </div>
                      {(pSummary.weekendLeaveDayCount > 0 || pSummary.holidayLeaveDayCount > 0) && (
                        <div className="flex justify-between text-slate-500 text-[11px]">
                          <span>Hafta Sonu / Resmi Tatil:</span>
                          <span className="font-mono">
                            {pSummary.weekendLeaveDayCount + pSummary.holidayLeaveDayCount} Gün (0s)
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="pt-2 border-t border-teal-100 flex items-center justify-between">
                      <div className="text-[11px] text-slate-700">
                        Düşen Toplam Mesai:{' '}
                        <strong className="text-rose-700 font-mono font-bold">
                          -{pSummary.leaveDeductedHours} Saat
                        </strong>
                      </div>
                      <div className="text-xs font-extrabold text-teal-950 font-mono bg-teal-100 px-2 py-0.5 rounded border border-teal-300">
                        Net Hedef: {pSummary.effectiveRequiredHours} Saat
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div className="mt-5 overflow-x-auto border border-slate-200 rounded-xl">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-teal-950 text-white text-xs font-bold uppercase tracking-wider">
                <th className="py-3 px-4">Personel</th>
                <th className="py-3 px-4">İzin Başlangıç – İşe Dönüş</th>
                <th className="py-3 px-4">Hesaplanan İzin Günleri & Aylık Toplam Kurallar</th>
                <th className="py-3 px-4 text-right">Sil</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {leaves.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-6 text-center text-slate-500 text-xs">
                    Bu ay için tanımlı yıllık izin bulunmuyor.
                  </td>
                </tr>
              ) : (
                leaves.map((lv) => {
                  const p = personMap.get(lv.personId);
                  const pSummary = peopleWithLeaves.find((item) => item.personId === lv.personId);
                  const personLeaves = leaves.filter((item) => item.personId === lv.personId);
                  const isMulti = personLeaves.length > 1;

                  const lvDays = computeLeaveDaysList(lv.startDate, lv.returnDate);
                  const evalDays = lvDays.map((d) => evaluateLeaveDayDeduction(d));
                  const totalDeductedHours = evalDays.reduce((acc, x) => acc + x.hoursDeducted, 0);
                  const deductibleCount = evalDays.filter((x) => x.deductible).length;
                  const weekendCount = evalDays.filter((x) => x.isWeekend).length;

                  return (
                    <tr key={lv.id} className="hover:bg-teal-50/40">
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-900">{p?.name || lv.personId}</div>
                        {isMulti && (
                          <div className="text-[10px] text-emerald-800 font-extrabold uppercase mt-0.5">
                            ({personLeaves.length} Farklı İzin Dönemi)
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums font-bold text-teal-900">
                        {formatShortDateTR(lv.startDate)} – {formatShortDateTR(lv.returnDate)}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-700 space-y-1.5">
                        <div>
                          <span className="inline-block px-2 py-0.5 rounded bg-teal-100 text-teal-950 font-bold mr-1.5">
                            Bu Dönem: {lvDays.length} Gün İzin ({deductibleCount} İş Günü × 8s = -{totalDeductedHours} saat
                            {weekendCount > 0 ? ` · ${weekendCount} Cmt/Paz = 0s` : ''}):
                          </span>
                          <span className="font-mono text-[11px]">
                            {evalDays
                              .map(
                                (ev) =>
                                  `${formatShortDateTR(ev.date)} (${
                                    ev.isWeekend
                                      ? 'Cmt/Paz 0s'
                                      : ev.holidayName
                                      ? 'Resmi Tatil 0s'
                                      : '-8s'
                                  })`
                              )
                              .join(', ')}
                          </span>
                        </div>

                        {isMulti && pSummary ? (
                          <div className="p-2 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-950">
                            <strong>Aylık Toplam İzin Hesabı:</strong> Personelin bu aydaki{' '}
                            <strong>{personLeaves.length} farklı izin döneminden</strong> toplam{' '}
                            <strong>{pSummary.deductibleWeekdayCount} iş günü</strong> için mesaisinden{' '}
                            <strong className="text-emerald-900 font-mono font-extrabold">
                              toplam -{pSummary.leaveDeductedHours} saat düşülecektir
                            </strong>
                            .
                            <div className="mt-0.5 font-semibold text-emerald-900">
                              ✓ İşe dönüş (çalışabilir): {formatDateTR(lv.returnDate)} · Aylık Net Normal Çalışma Saati:{' '}
                              <strong>
                                {settings.requiredHours}s - {pSummary.leaveDeductedHours}s ={' '}
                                {pSummary.effectiveRequiredHours} saat
                              </strong>
                            </div>
                          </div>
                        ) : (
                          <div className="text-emerald-800 font-semibold">
                            ✓ İşe dönüş (çalışabilir): {formatDateTR(lv.returnDate)} · Normal Saat:{' '}
                            <strong>
                              {settings.requiredHours}s - {totalDeductedHours}s ={' '}
                              {Math.max(0, settings.requiredHours - totalDeductedHours)} saat
                            </strong>{' '}
                            (Cumartesi ve Pazar 0 saat düşer)
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateLeaves(leaves.filter((item) => item.id !== lv.id))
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

      {/* Section 11 & 32: Training */}
      <section className="bg-white border-2 border-purple-200 rounded-2xl p-6 shadow-sm">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 pb-5 border-b border-slate-200">
          <div className="flex items-start gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-purple-600 to-indigo-600 text-white flex items-center justify-center shadow-md shadow-purple-500/20 shrink-0">
              <GraduationCap className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                2. Eğitim Girişi (Uzun Süreli Eğitim Desteği & Eğitim Öncesi Gece Yasağı)
              </h2>
              <p className="text-sm text-slate-600 mt-0.5">
                Tek gün veya çok günlü (9 günden uzun / ay sonuna kadar devam eden eğitimler dahil) tarih aralığı ekleyebilirsiniz. Eğitim süresince personel nöbet listesinde yer almaz. <strong className="text-red-700">Eğitimden önceki gün 00:00&apos;dan sonra çalışılamaz</strong>; gündüz 12 veya 8 saatlik nöbet yazılabilir.
              </p>
            </div>
          </div>
          <div className="px-4 py-2 rounded-xl bg-purple-50 border border-purple-200 text-right font-mono tabular-nums shrink-0">
            <div className="text-[10px] font-bold text-purple-800 uppercase">KAYITLI EĞİTİM</div>
            <div className="text-base font-extrabold text-purple-950">{trainings.length} Kayıt</div>
          </div>
        </div>

        <form
          onSubmit={handleAddTraining}
          className="mt-5 p-4 bg-gradient-to-r from-purple-50/80 via-indigo-50/50 to-slate-50 border border-purple-200 rounded-xl grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
        >
          <div className="md:col-span-3">
            <label className="block text-xs font-bold text-purple-950 mb-1">
              Personel
            </label>
            <select
              value={trPersonId}
              onChange={(e) => setTrPersonId(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm font-bold bg-white border border-purple-300 rounded-xl"
            >
              {personnel.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.title})
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3">
            <label className="block text-xs font-bold text-purple-950 mb-1">
              Eğitim Başlangıç (Dahil)
            </label>
            <select
              value={trStart}
              onChange={(e) => {
                setTrStart(e.target.value);
                if (trEnd < e.target.value) {
                  setTrEnd(e.target.value);
                }
              }}
              className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums font-bold bg-white border border-purple-300 rounded-xl"
            >
              {monthDates.map((dStr) => (
                <option key={dStr} value={dStr}>
                  {formatDateTR(dStr, true)}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3">
            <label className="block text-xs font-bold text-purple-950 mb-1">
              Eğitim Bitiş (Dahil)
            </label>
            <select
              value={trEnd}
              onChange={(e) => setTrEnd(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums font-bold bg-white border border-purple-300 rounded-xl"
            >
              {monthDates
                .filter((d) => d >= trStart)
                .map((dStr) => (
                  <option key={dStr} value={dStr}>
                    {formatDateTR(dStr, true)}
                  </option>
                ))}
            </select>
          </div>

          <div className="md:col-span-3 flex gap-2">
            <div className="flex-1">
              <label className="block text-xs font-bold text-purple-950 mb-1">
                Açıklama
              </label>
              <input
                type="text"
                placeholder="Örn: İYD Eğitimi"
                value={trDesc}
                onChange={(e) => setTrDesc(e.target.value)}
                className="w-full px-3 py-2.5 text-sm font-semibold bg-white border border-purple-300 rounded-xl"
              />
            </div>
            <button
              type="submit"
              className="self-end inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-extrabold text-white bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 rounded-xl shadow-md shadow-purple-500/20 transition-all cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              Ekle
            </button>
          </div>
        </form>

        <div className="mt-5 overflow-x-auto border border-slate-200 rounded-xl">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-purple-950 text-white text-xs font-bold uppercase tracking-wider">
                <th className="py-3 px-4">Personel & Eğitim Adı</th>
                <th className="py-3 px-4">Kapsayıcı Eğitim Tarihleri</th>
                <th className="py-3 px-4">Kesin Kısıt Detayı</th>
                <th className="py-3 px-4 text-right">Sil</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {trainings.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-6 text-center text-slate-500 text-xs">
                    Bu ay için tanımlı eğitim kaydı bulunmuyor.
                  </td>
                </tr>
              ) : (
                trainings.map((tr) => {
                  const p = personMap.get(tr.personId);
                  const trDays = computeTrainingDaysList(tr.startDate, tr.endDate);
                  return (
                    <tr key={tr.id} className="hover:bg-purple-50/40">
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-900">{p?.name || tr.personId}</div>
                        <div className="text-xs font-semibold text-purple-700">{tr.description}</div>
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums font-bold text-purple-950">
                        {tr.startDate === tr.endDate
                          ? formatDateTR(tr.startDate, true)
                          : `${formatShortDateTR(tr.startDate)} – ${formatShortDateTR(tr.endDate)} (${trDays.length} gün)`}
                      </td>
                      <td className="py-3 px-4 text-xs">
                        <div>
                          <span className="inline-block px-2.5 py-0.5 rounded bg-amber-100 text-amber-950 border border-amber-300 font-bold">
                            ⚠️ {getPreviousDayLabel(tr.startDate)}: 00:00&apos;dan sonra çalışamaz (gündüz 12/8s serbest)
                          </span>
                        </div>
                        <div className="text-slate-600 font-medium mt-1">
                          Eğitim bitişi sonrası ilk uygun gün: <strong>{getNextDayLabel(tr.endDate)}</strong>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateTrainings(
                              trainings.filter((item) => item.id !== tr.id)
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

      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={onPrevStep}
          className="px-5 py-3 text-sm font-bold text-slate-700 bg-white border-2 border-slate-300 rounded-xl hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
        >
          ← 3. Adım: Sabit SRC & Önceki Ay
        </button>
        <button
          type="button"
          onClick={onNextStep}
          className="px-6 py-3 text-sm font-bold text-white bg-gradient-to-r from-rose-600 to-pink-600 hover:from-rose-500 hover:to-pink-500 rounded-xl shadow-md shadow-rose-500/20 transition-all cursor-pointer whitespace-nowrap"
        >
          5. Adım: Özel Nöbet İstekleri & Modeller →
        </button>
      </div>
    </div>
  );
};
